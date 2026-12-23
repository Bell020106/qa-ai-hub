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
import { AGENT_TOOLS, activePage, agentTool, checkTarget, collectElements, mask, netReason, open, prepareState, runActions, secretValues } from "./browser.mjs";

const fileEnv = {};
loadEnv();
// AI 키는 .env 파일 값만 사용 (상속된 셸 환경 변수 무시)
const API_KEY = fileEnv.ANTHROPIC_API_KEY || "";
const HUB = (process.env.HUB_URL || "http://localhost:3000").replace(/\/$/, "");
const WORKER_ID = process.env.WORKER_ID || "local-worker-1";
const CONCURRENCY = Math.max(1, Number(process.env.WORKER_CONCURRENCY) || 3);
const HEADLESS = process.env.WORKER_HEADLESS !== "false";
const MODEL = fileEnv.CLAUDE_MODEL || "claude-opus-5-5";
// 설치형 앱은 Windows 기본 브라우저(Edge)를 써서 Chromium을 따로 내려받지 않는다
const BROWSER_CHANNEL = process.env.WORKER_BROWSER_CHANNEL || "";

const log = (...a) => console.log(`[${new Date().toLocaleTimeString("ko-KR")}]`, ...a);

async function api(p, body) {
  const res = await fetch(HUB + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  if (!res.ok) throw Object.assign(new Error(`${p} → ${res.status} ${await res.text()}`), { status: res.status });
  return res.json();
}

/** 결과 보고는 허브가 잠깐 응답하지 않아도 잃지 않도록 다시 시도한다 */
async function report(p, body) {
  for (let n = 1; ; n++) {
    try {
      return await api(p, body);
    } catch (e) {
      if (n >= 4 || (e.status >= 400 && e.status < 500)) throw e;
      await new Promise((r) => setTimeout(r, n * 700));
    }
  }
}

/** 일하는 동안 2초마다 살아 있음을 알리고, 허브가 멈추라고 하면 stop을 부른다 */
function heartbeat(body, stop) {
  const t = setInterval(async () => {
    const r = await api("/api/worker/beat", body).catch(() => null);
    if (!r?.cancel) return;
    clearInterval(t);
    stop();
  }, 2000);
  return () => clearInterval(t);
}

const firstLine = (e) => String(e.message).split("\n")[0];

// ── 에이전트 모드: Claude가 자연어 TC를 읽고 브라우저를 조작 ─────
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

// ── 잡 실행 ─────────────────────────────────────────────────
async function runJob(job) {
  log(`▶ 실행 ${job.runId} — TC ${job.tcs.length}건, 병렬 ${CONCURRENCY}`);
  let browser;
  let canceled = false;
  const rest = heartbeat({ projectId: job.projectId, runId: job.runId }, () => { canceled = true; browser?.close().catch(() => {}); });
  const hasKey = Boolean(API_KEY);
  const options = { viewport: { width: 1280, height: 860 }, locale: "ko-KR" };
  try {
    // try 안에서 열어야 브라우저가 없을 때도 실행이 "진행 중"에 멈추지 않고 오류로 끝난다
    browser = await launchBrowser();
    if (job.tcs.some((t) => t.actions?.length) || hasKey) await checkTarget(browser, options, job.baseUrl);
    const hidden = new Set(secretValues(fileEnv));
    const storageState = await prepareState(browser, options, job.baseUrl, job.setup, fileEnv, hidden);
    const chunks = Array.from({ length: Math.min(CONCURRENCY, job.tcs.length) }, () => []);
    job.tcs.forEach((tc, i) => chunks[i % chunks.length].push(tc));

    await Promise.all(chunks.map(async (chunk, ci) => {
      for (const tc of chunk) {
        if (canceled) return;
        // TC마다 새 컨텍스트: 앞 TC가 남긴 쿠키·저장소가 다음 TC 결과에 섞이지 않는다
        const ctx = await browser.newContext({ ...options, storageState });
        const page = await ctx.newPage();
        const logs = [];
        const t0 = Date.now();
        let r, mode;
        try {
          if (tc.actions?.length) {
            mode = "actions";
            r = await runActions(page, job.baseUrl, tc, logs, fileEnv);
          } else if (hasKey) {
            mode = "agent";
            r = await runAgent(page, job.baseUrl, tc, logs);
          } else {
            mode = "none";
            r = { status: "BLOCKED", message: "실행 정의(액션)가 없고 ANTHROPIC_API_KEY도 없어 자동 실행할 수 없음 — TC에 실행 액션을 추가하거나 수동 실행으로 기록하세요" };
          }
        } catch (e) {
          mode ??= "actions";
          r = { status: "BLOCKED", message: `실행 오류: ${netReason(e.message) ?? firstLine(e)}` };
        }
        let screenshotBase64;
        if (mode !== "none") {
          try { screenshotBase64 = (await activePage(page).screenshot({ fullPage: true })).toString("base64"); } catch {}
        }
        await ctx.close().catch(() => {});
        if (canceled) return;
        const why = r.status === "BLOCKED" && /net::/.test(r.message) && netReason(r.message);
        if (why) r.message = `대상 서버에 접속할 수 없음 (${why})`;
        r.message = mask(r.message, hidden);
        const result = { tcId: tc.id, status: r.status, message: r.message, logs: logs.map((x) => mask(x, hidden)), durationMs: Date.now() - t0, mode };
        await report(`/api/worker/runs/${job.runId}/result`, { projectId: job.projectId, result, screenshotBase64 });
        log(`  [에이전트${ci + 1}] ${tc.id} ${r.status === "PASS" ? "✅" : r.status === "FAIL" ? "❌" : "⛔"} ${r.status} ${r.status === "PASS" ? "" : "— " + r.message}`);
      }
    }));
    if (canceled) return log(`■ 실행 ${job.runId} 중단됨`);
    await report(`/api/worker/runs/${job.runId}/complete`, { projectId: job.projectId, browser: browserName(browser) });
    log(`■ 실행 ${job.runId} 완료`);
  } catch (e) {
    if (canceled) return log(`■ 실행 ${job.runId} 중단됨`);
    log("실행 실패", e);
    await report(`/api/worker/runs/${job.runId}/complete`, { projectId: job.projectId, error: String(e.message) }).catch(() => {});
  } finally {
    rest();
    await browser?.close().catch(() => {});
  }
}

// ── 화면 요소 읽기 ──────────────────────────────────────────
async function runScan(scan) {
  log(`🔎 화면 요소 읽기 — ${scan.url}`);
  const body = { projectId: scan.projectId, url: scan.url };
  const rest = heartbeat({ projectId: scan.projectId }, () => {});
  let browser;
  try {
    browser = await launchBrowser();
    const options = { viewport: { width: 1280, height: 860 }, locale: "ko-KR" };
    const storageState = await prepareState(browser, options, scan.baseUrl, scan.setup, fileEnv, new Set(secretValues(fileEnv)));
    const page = await (await browser.newContext({ ...options, storageState })).newPage();
    await open(page, scan.url);
    body.items = await collectElements(page);
    log(`  요소 ${body.items.length}개`);
  } catch (e) {
    body.error = `화면을 열 수 없습니다: ${netReason(e.message) ?? firstLine(e)}`;
    log(`  ${body.error}`);
  } finally {
    rest();
    await browser?.close();
  }
  await report("/api/worker/scan", body);
}

let launched = "";
const browserName = (b) => `${{ msedge: "Edge", chrome: "Chrome" }[launched] ?? "Chromium"} ${b.version().split(".")[0]}`;

async function launchBrowser() {
  const channels = BROWSER_CHANNEL ? [BROWSER_CHANNEL, "chrome", ""] : [""];
  let lastErr;
  for (const channel of channels) {
    try {
      const b = await chromium.launch({ headless: HEADLESS, ...(channel ? { channel } : {}) });
      launched = channel;
      return b;
    } catch (e) {
      lastErr = e;
      log(`브라우저(${channel || "chromium"}) 실행 실패, 다음 후보 시도`);
    }
  }
  throw new Error(`테스트용 브라우저를 열 수 없습니다 (Edge/Chrome 설치 확인): ${String(lastErr?.message).split("\n")[0]}`);
}

async function main() {
  log(`워커 ${WORKER_ID} 시작 → ${HUB} (AI 에이전트 모드: ${API_KEY ? "켜짐" : "꺼짐"})`);
  let warned = false;
  for (;;) {
    let busy = false;
    try {
      const { job, scan } = await api("/api/worker/claim", { workerId: WORKER_ID });
      warned = false;
      busy = !!(scan || job);
      if (scan) await runScan(scan);
      if (job) await runJob(job);
    } catch (e) {
      if (!warned) log(`허브 연결 대기 중… (${String(e.message).slice(0, 80)})`);
      warned = true;
    }
    // 일을 마쳤으면 바로 다음 일을 묻고, 없으면 0.5초마다, 허브가 꺼져 있으면 2초마다 확인한다
    if (!busy) await new Promise((r) => setTimeout(r, warned ? 2000 : 500));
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
