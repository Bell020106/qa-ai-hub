// ─────────────────────────────────────────────────────────────
// QA AI Hub 실행 워커
// - QA 개인 PC에서 돈다. 항상 워커 → 서버로만 접속(폴링)하므로 방화벽을 열 필요가 없다.
// - 잡을 받으면 TC를 N개 묶음으로 나눠 브라우저 컨텍스트별로 병렬 실행한다.
// - TC에 결정적 액션이 있으면 그대로 실행하고,
//   없으면 ANTHROPIC_API_KEY가 있을 때 Claude가 자연어 절차를 읽고 브라우저를 직접 조작한다(에이전트 모드).
// ─────────────────────────────────────────────────────────────
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const fileEnv = {};
loadEnv();
// AI 키는 .env 파일 값만 사용 (상속된 셸 환경 변수 무시)
const API_KEY = fileEnv.ANTHROPIC_API_KEY || "";
const HUB = (process.env.HUB_URL || "http://localhost:3000").replace(/\/$/, "");
const WORKER_ID = process.env.WORKER_ID || "local-worker-1";
const CONCURRENCY = Math.max(1, Number(process.env.WORKER_CONCURRENCY) || 3);
const HEADLESS = process.env.WORKER_HEADLESS !== "false";
const MODEL = fileEnv.CLAUDE_MODEL || "claude-opus-5-5";
const STEP_TIMEOUT = 5000;

const log = (...a) => console.log(`[${new Date().toLocaleTimeString("ko-KR")}]`, ...a);

async function api(p, body) {
  const res = await fetch(HUB + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  if (!res.ok) throw new Error(`${p} → ${res.status} ${await res.text()}`);
  return res.json();
}

// ── 결정적 액션 실행 ─────────────────────────────────────────
const byId = (page, id) => page.locator(`[data-testid="${id}"]`);

async function runActions(page, baseUrl, tc, logs) {
  for (const [i, a] of tc.actions.entries()) {
    const tag = `${i + 1}. ${a.type}${a.target ? ` ${a.target}` : ""}${a.value !== undefined ? ` "${a.value}"` : ""}`;
    logs.push(tag);
    try {
      switch (a.type) {
        case "goto":
          await page.goto(new URL(a.target, baseUrl).toString(), { waitUntil: "networkidle" });
          break;
        case "fill":
          await byId(page, a.target).fill(a.value ?? "", { timeout: STEP_TIMEOUT });
          break;
        case "click":
          await byId(page, a.target).click({ timeout: STEP_TIMEOUT });
          break;
        case "expectVisible":
          await byId(page, a.target).waitFor({ state: "visible", timeout: STEP_TIMEOUT });
          break;
        case "expectHidden":
          await byId(page, a.target).waitFor({ state: "hidden", timeout: STEP_TIMEOUT });
          break;
        case "expectDisabled": {
          const el = byId(page, a.target);
          await el.waitFor({ timeout: STEP_TIMEOUT });
          if (!(await el.isDisabled())) return fail(`'${a.target}'이(가) 비활성화되어 있지 않음`);
          break;
        }
        case "expectText":
        case "expectNotText": {
          const el = byId(page, a.target);
          await el.waitFor({ timeout: STEP_TIMEOUT });
          // 짧게 재시도: 클릭 직후 렌더링 지연 흡수
          let actual = "";
          for (let t = 0; t < 10; t++) {
            actual = (await el.innerText()).trim();
            if ((actual === a.value) === (a.type === "expectText")) break;
            await page.waitForTimeout(100);
          }
          const match = actual === a.value;
          if (a.type === "expectText" && !match) return fail(`'${a.target}' 기대 "${a.value}" / 실제 "${actual}"`);
          if (a.type === "expectNotText" && match) return fail(`'${a.target}'에 "${a.value}"가 표시되면 안 됨`);
          break;
        }
        default:
          return { status: "BLOCKED", message: `지원하지 않는 액션: ${a.type}` };
      }
    } catch (e) {
      // 요소를 찾지 못한 것은 결함이라기보다 실행 불가 → BLOCKED (QA가 재분류)
      return { status: "BLOCKED", message: `${tag} 실행 불가: ${String(e.message).split("\n")[0]}` };
    }
  }
  return { status: "PASS", message: `액션 ${tc.actions.length}개 모두 통과` };

  function fail(message) {
    logs.push(`  ✗ ${message}`);
    return { status: "FAIL", message };
  }
}

// ── 에이전트 모드: Claude가 자연어 TC를 읽고 브라우저를 조작 ─────
const AGENT_TOOLS = [
  { name: "read_page", description: "현재 페이지의 URL, 보이는 텍스트, 상호작용 가능한 요소(data-testid, 역할, 텍스트, 비활성 여부)를 읽는다.", input_schema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "goto", description: "대상 앱 안의 경로로 이동한다. 예: /cart", input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"], additionalProperties: false } },
  { name: "click", description: "요소를 클릭한다. testid가 있으면 testid를, 없으면 보이는 text를 쓴다.", input_schema: { type: "object", properties: { testid: { type: "string" }, text: { type: "string" } }, additionalProperties: false } },
  { name: "fill", description: "입력란에 값을 입력한다.", input_schema: { type: "object", properties: { testid: { type: "string" }, placeholder: { type: "string" }, value: { type: "string" } }, required: ["value"], additionalProperties: false } },
  { name: "finish", description: "판정을 확정하고 종료한다. PASS=기대 결과와 일치, FAIL=기대 결과와 다름(결함), BLOCKED=데이터·환경 문제로 확인 불가.", input_schema: { type: "object", properties: { status: { type: "string", enum: ["PASS", "FAIL", "BLOCKED"] }, reason: { type: "string" } }, required: ["status", "reason"], additionalProperties: false } },
];

async function runAgent(page, baseUrl, tc, logs) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic({ apiKey: API_KEY });
  const system = `당신은 웹 QA 테스터입니다. 주어진 TC의 사전 조건과 절차를 브라우저 도구로 그대로 수행하고, 기대 결과를 화면에서 직접 확인해 finish로 판정하세요.
- 추측으로 PASS를 주지 마세요. 확인하지 못했으면 BLOCKED입니다.
- 기대 결과의 수치·문구는 글자 그대로 비교합니다.
- 대상 앱 주소: ${baseUrl}`;
  const messages = [{
    role: "user",
    content: `TC ${tc.id} (${tc.depth1} > ${tc.depth2} > ${tc.depth3})\n사전 조건: ${tc.precondition}\n테스트 데이터: ${tc.testData}\n절차:\n${tc.steps}\n기대 결과: ${tc.expected}`,
  }];

  for (let turn = 0; turn < 20; turn++) {
    const res = await client.messages.create({ model: MODEL, max_tokens: 8000, system, tools: AGENT_TOOLS, messages, output_config: { effort: "low" } });
    messages.push({ role: "assistant", content: res.content });
    if (res.stop_reason === "refusal") return { status: "BLOCKED", message: "AI가 실행을 거절함" };
    const uses = res.content.filter((b) => b.type === "tool_use");
    if (!uses.length) return { status: "BLOCKED", message: "AI가 판정 없이 종료함" };
    const results = [];
    for (const u of uses) {
      logs.push(`🤖 ${u.name} ${JSON.stringify(u.input)}`);
      if (u.name === "finish") return { status: u.input.status, message: `[AI 판정] ${u.input.reason}` };
      let out;
      try {
        out = await agentTool(page, baseUrl, u.name, u.input);
      } catch (e) {
        out = `오류: ${String(e.message).split("\n")[0]}`;
        results.push({ type: "tool_result", tool_use_id: u.id, content: out, is_error: true });
        continue;
      }
      results.push({ type: "tool_result", tool_use_id: u.id, content: out });
    }
    messages.push({ role: "user", content: results });
  }
  return { status: "BLOCKED", message: "AI가 20턴 안에 판정하지 못함" };
}

async function agentTool(page, baseUrl, name, input) {
  const loc = (i) =>
    i.testid ? page.locator(`[data-testid="${i.testid}"]`) : i.placeholder ? page.getByPlaceholder(i.placeholder) : page.getByText(i.text, { exact: false }).first();
  if (name === "goto") {
    await page.goto(new URL(input.path, baseUrl).toString(), { waitUntil: "networkidle" });
    return `이동 완료: ${page.url()}`;
  }
  if (name === "click") {
    await loc(input).click({ timeout: STEP_TIMEOUT });
    await page.waitForTimeout(200);
    return "클릭 완료";
  }
  if (name === "fill") {
    await loc(input).fill(input.value, { timeout: STEP_TIMEOUT });
    return "입력 완료";
  }
  if (name === "read_page") {
    const info = await page.evaluate(() => {
      const els = [...document.querySelectorAll("[data-testid], button, input, select, textarea, a")]
        .filter((e) => e.getClientRects().length)
        .slice(0, 80)
        .map((e) => ({
          testid: e.getAttribute("data-testid") || undefined,
          tag: e.tagName.toLowerCase(),
          text: (e.innerText || e.value || e.getAttribute("placeholder") || "").trim().slice(0, 80),
          disabled: e.disabled || undefined,
        }));
      return { url: location.href, text: document.body.innerText.slice(0, 3000), elements: els };
    });
    return JSON.stringify(info);
  }
  throw new Error(`알 수 없는 도구 ${name}`);
}

// ── 잡 실행 ─────────────────────────────────────────────────
async function runJob(job) {
  log(`▶ 실행 ${job.runId} — TC ${job.tcs.length}건, 병렬 ${CONCURRENCY}`);
  const browser = await chromium.launch({ headless: HEADLESS });
  const hasKey = Boolean(API_KEY);
  try {
    const chunks = Array.from({ length: Math.min(CONCURRENCY, job.tcs.length) }, () => []);
    job.tcs.forEach((tc, i) => chunks[i % chunks.length].push(tc));

    await Promise.all(chunks.map(async (chunk, ci) => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "ko-KR" });
      for (const tc of chunk) {
        const page = await ctx.newPage();
        const logs = [];
        const t0 = Date.now();
        let r, mode;
        try {
          if (tc.actions?.length) {
            mode = "actions";
            r = await runActions(page, job.baseUrl, tc, logs);
          } else if (hasKey) {
            mode = "agent";
            r = await runAgent(page, job.baseUrl, tc, logs);
          } else {
            mode = "none";
            r = { status: "BLOCKED", message: "실행 정의(액션)가 없고 ANTHROPIC_API_KEY도 없어 자연어 TC를 실행할 수 없음" };
          }
        } catch (e) {
          mode ??= "actions";
          r = { status: "BLOCKED", message: `실행 오류: ${String(e.message).split("\n")[0]}` };
        }
        let screenshotBase64;
        if (mode !== "none") {
          try { screenshotBase64 = (await page.screenshot({ fullPage: true })).toString("base64"); } catch {}
        }
        await page.close();
        const result = { tcId: tc.id, status: r.status, message: r.message, logs, durationMs: Date.now() - t0, mode };
        await api(`/api/worker/runs/${job.runId}/result`, { projectId: job.projectId, result, screenshotBase64 });
        log(`  [에이전트${ci + 1}] ${tc.id} ${r.status === "PASS" ? "✅" : r.status === "FAIL" ? "❌" : "⛔"} ${r.status} ${r.status === "PASS" ? "" : "— " + r.message}`);
      }
      await ctx.close();
    }));
    await api(`/api/worker/runs/${job.runId}/complete`, { projectId: job.projectId });
    log(`■ 실행 ${job.runId} 완료`);
  } catch (e) {
    log("실행 실패", e);
    await api(`/api/worker/runs/${job.runId}/complete`, { projectId: job.projectId, error: String(e.message) }).catch(() => {});
  } finally {
    await browser.close();
  }
}

async function main() {
  log(`워커 ${WORKER_ID} 시작 → ${HUB} (AI 에이전트 모드: ${API_KEY ? "켜짐" : "꺼짐"})`);
  let warned = false;
  for (;;) {
    try {
      const { job } = await api("/api/worker/claim", { workerId: WORKER_ID });
      warned = false;
      if (job) await runJob(job);
    } catch (e) {
      if (!warned) log(`허브 연결 대기 중… (${String(e.message).slice(0, 80)})`);
      warned = true;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

function loadEnv() {
  for (const f of [".env.local", ".env"]) {
    const p = path.join(process.cwd(), f);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m || m[2] === "") continue;
      const v = m[2].replace(/^["']|["']$/g, "");
      if (!(m[1] in fileEnv)) fileEnv[m[1]] = v;
      if (!process.env[m[1]]) process.env[m[1]] = v;
    }
  }
}

main();
