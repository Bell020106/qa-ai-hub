// ─────────────────────────────────────────────────────────────
// 브라우저 조작 공용 모듈: 요소 찾기 · 화면 요소 수집 · 결정적 액션 실행
// 요소 위치 표기 (data-testid가 없는 일반 사이트도 테스트할 수 있도록)
//   coupon-input            data-testid
//   label=이메일             라벨(또는 aria-label)이 붙은 입력란
//   placeholder=검색어       안내 문구로 찾은 입력란
//   role=button:저장         역할과 이름 (이름은 생략 가능: role=status)
//   text=저장되었습니다       화면에 보이는 글자 (일부만 맞아도 됨, 첫 번째 것)
//   css=#total              CSS 선택자
// 같은 것이 여러 개거나 안쪽 화면에 있으면 앞에 범위를 붙인다
//   row=제주 07:00 >> role=button:예약      그 글자가 있는 목록·표의 한 줄 안에서
//   group=배송은 어떠셨나요? >> label=만족   제목이 붙은 묶음(fieldset, 라디오 그룹) 안에서
//   near=성인 >> role=button:+            그 글자와 가장 가까이 있는 것 (제목 없는 묶음, 달력의 달)
//   frame=주소 검색 >> label=도로명          내부 프레임(iframe)의 title·name·id
// ─────────────────────────────────────────────────────────────
export const STEP_TIMEOUT = 5000;
const EXPECT_TIMEOUT = 3000;
/** "검색 중"처럼 화면이 아직 불러오는 중이면 이만큼까지 더 기다린다 */
const BUSY_TIMEOUT = 15000;

const ROW = ':is(li, tr, article, [role="row"], [role="listitem"], [role="option"])';
const inRow = (text) => `${ROW}:has-text(${JSON.stringify(text)}):not(:has(${ROW}:has-text(${JSON.stringify(text)})))`;
const inFrame = (name) => (name.startsWith("css:") ? name.slice(4) : ["title", "name", "id"].map((a) => `iframe[${a}=${JSON.stringify(name)}]`).join(", "));

/** 그 글자와 찾는 요소를 함께 담은 가장 작은 상자 */
function nearest(root, name, rest) {
  const page = root.owner ? root.owner().page() : root.page ? root.page() : root;
  return root.locator("*").filter({ has: page.getByText(name, { exact: true }) }).filter({ has: resolve(page, rest) }).last();
}

export function resolve(page, target) {
  const near = /^near=(.+?) >> ([\s\S]+)$/.exec(target ?? "");
  if (near) return resolve(nearest(page, near[1], near[2]), near[2]);
  const scoped = /^(row|group|frame)=(.+?) >> ([\s\S]+)$/.exec(target ?? "");
  if (scoped) return resolve(scoped[1] === "group" ? page.getByRole("group", { name: scoped[2], exact: true }).or(page.getByRole("radiogroup", { name: scoped[2], exact: true })) : scoped[1] === "row" ? page.locator(inRow(scoped[2])) : page.frameLocator(inFrame(scoped[2])), scoped[3]);
  const m = /^(testid|label|placeholder|role|text|css)=([\s\S]+)$/.exec(target ?? "");
  if (!m) return page.locator(`[data-testid=${JSON.stringify(String(target))}]`);
  const [, kind, v] = m;
  switch (kind) {
    case "testid": return page.locator(`[data-testid=${JSON.stringify(v)}]`);
    case "label": return page.getByLabel(v, { exact: true });
    case "placeholder": return page.getByPlaceholder(v, { exact: true });
    case "text": return page.getByText(v).first();
    case "css": return page.locator(v);
    default: {
      const i = v.indexOf(":");
      return i < 0 ? page.getByRole(v) : page.getByRole(v.slice(0, i), { name: v.slice(i + 1), exact: true });
    }
  }
}

/** 채팅·광고처럼 통신이 끊이지 않는 사이트에서도 멈추지 않도록 networkidle은 잠깐만 기다린다 */
/** 접속 실패를 QA가 알아볼 수 있는 말로 바꾼다 */
const NET = [
  [/ERR_CONNECTION_REFUSED/, "서버가 꺼져 있거나 포트가 다름"],
  [/ERR_NAME_NOT_RESOLVED/, "주소를 찾을 수 없음"],
  [/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/, "인터넷 연결이 끊김"],
  [/ERR_CERT|ERR_SSL/, "보안 인증서 문제"],
  [/ERR_(CONNECTION_(RESET|CLOSED|TIMED_OUT)|TIMED_OUT|ADDRESS_UNREACHABLE|EMPTY_RESPONSE)/, "서버가 응답하지 않음"],
];
export const netReason = (message) => NET.find(([re]) => re.test(message))?.[1];

/** 대상 서버에 접속할 수 있는지 먼저 본다. 죽어 있으면 TC마다 같은 오류를 낼 뿐이다. 4xx·5xx 응답은 접속된 것으로 본다. */
export async function checkTarget(browser, contextOptions, baseUrl) {
  const ctx = await browser.newContext(contextOptions);
  try {
    await (await ctx.newPage()).goto(baseUrl, { waitUntil: "commit", timeout: 20000 });
  } catch (e) {
    const why = netReason(e.message) ?? (/Timeout/.test(e.message) ? "20초 안에 응답이 없음" : "");
    if (why) throw new Error(`대상 서버에 접속할 수 없습니다: ${baseUrl} (${why})`);
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function open(page, url) {
  await page.goto(url, { waitUntil: "load", timeout: 30000 });
  await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
}

/** 보이는 요소 중 조작·검증할 만한 것을 모으고, 각각을 하나로 특정하는 위치 표기를 붙인다 */
export async function collectElements(page, max = 80) {
  const items = await collectIn(page, page.mainFrame(), "", max);
  // 주소 검색·결제창처럼 화면 안에 들어 있는 프레임. 광고처럼 아주 작거나 숨은 것은 건너뛴다.
  for (const frame of page.mainFrame().childFrames().slice(0, 5)) {
    try {
      const el = await frame.frameElement();
      const box = await el.boundingBox();
      if (!box || box.width < 60 || box.height < 30) continue;
      const name = await el.evaluate((e) => e.title || e.name || e.id || (e.getAttribute("src") ? `css:iframe[src="${CSS.escape(e.getAttribute("src")).replace(/\\([^0-9a-f])/gi, "$1")}"]` : ""));
      if (name) items.push(...(await collectIn(page, frame, `frame=${name} >> `, 20)));
    } catch {} // 읽는 사이 사라진 프레임
  }
  return items;
}

async function collectIn(page, frame, prefix, max) {
  const raw = await frame.evaluate((limit) => {
    const clean = (s) => (s ?? "").replace(/\s+/g, " ").trim();
    const cssPath = (el) => {
      const parts = [];
      for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
        if (e.id) { parts.unshift(`#${CSS.escape(e.id)}`); break; }
        const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : [e];
        parts.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : ""));
      }
      return parts.join(" > ");
    };
    const ROLE = { BUTTON: "button", A: "link" };
    const SEL = "[data-testid], button, input:not([type=hidden]), select, textarea, a[href], [role=button], [role=tab], [role=menuitem], [role=checkbox], [role=radio], [role=combobox], [role=option], [contenteditable=true], [role=switch], [role=status], [role=alert], output, [id]";
    const out = [];
    for (const el of document.querySelectorAll(SEL)) {
      if (out.length >= limit) break;
      // 꾸민 라디오·체크박스는 진짜 입력란을 숨기고 라벨만 보여 준다
      const styled = ["radio", "checkbox"].includes(el.type) && el.labels?.[0]?.getClientRects().length;
      if (!el.getClientRects().length && el.getAttribute("role") !== "status" && !styled) continue;
      const field = ["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName) && !["submit", "button"].includes(el.type);
      const testid = el.getAttribute("data-testid");
      const role = el.getAttribute("role") || (["submit", "button"].includes(el.type) ? "button" : ROLE[el.tagName]);
      // id만 있는 요소는 글자를 담은 말단 요소일 때만 (레이아웃 상자 제외)
      if (!testid && !field && !role && el.tagName !== "OUTPUT" && (el.children.length || !clean(el.innerText))) continue;
      const label = clean(el.getAttribute("aria-label")) || (field && el.labels?.[0] ? clean(el.labels[0].innerText) : "");
      const ph = el.getAttribute("placeholder");
      const text = clean(field ? "" : el.innerText || el.value).slice(0, 60);
      const cands = [];
      if (testid) cands.push(testid);
      if (field && label) cands.push(`label=${label}`);
      if (field && ph) cands.push(`placeholder=${ph}`);
      if (!field && role && role !== "status" && role !== "alert" && (label || text)) cands.push(`role=${role}:${label || text}`);
      if (role === "status" || role === "alert") cands.push(`role=${role}`);
      // 목록·표의 한 줄 안에 있으면 그 줄을 알아볼 이름 (제목이 있으면 제목, 없으면 첫 글자들)
      const line = el.closest('li, tr, article, [role="row"], [role="listitem"]');
      const row = line && clean((line.querySelector("h1, h2, h3, h4, h5, th, strong, b") ?? line).innerText.split("\n")[0].split("\t")[0]).slice(0, 30).trim();
      const kind = field
        ? el.tagName === "SELECT" ? `선택 (${[...el.options].map((o) => clean(o.text)).filter(Boolean).slice(0, 6).join(" / ")})` : el.type === "radio" ? "라디오 (체크)" : el.type === "file" ? "파일 첨부" : el.type === "checkbox" ? "체크" : el.type === "range" ? `슬라이더 (${el.min || 0}~${el.max || 100})` : `입력란${el.type && el.type !== "text" ? ` (${el.type})` : ""}${el.readOnly ? " (직접 입력 불가, 클릭해서 고르기)" : ""}`
        : el.isContentEditable ? "입력란" : { combobox: "선택 상자 (클릭해서 열기)", option: "선택 항목 (클릭)", radio: "라디오 (체크)", checkbox: "체크", button: "버튼", link: "링크", status: "안내 문구 영역", alert: "경고 문구 영역" }[role] ?? "표시";
      const box = el.closest("fieldset, [role=group], [role=radiogroup]");
      const group = box && clean(box.querySelector(":scope > legend")?.innerText || box.getAttribute("aria-label") || document.getElementById(box.getAttribute("aria-labelledby"))?.innerText);
      // 줄이나 묶음으로 표시하지 않은 화면: 가까이 있는 제목이나 이름 ("성인 − 2 +", 달력의 "2027년 2월")
      const near = [];
      if (!field || !label) for (let up = el.parentElement, n = 0; up && up !== document.body && n < 5 && near.length < 4; up = up.parentElement, n++) {
        const before = [...up.querySelectorAll("*")].filter((x) => !x.children.length && x.getClientRects().length && el.compareDocumentPosition(x) & 2 && !x.closest("button, a, select, script, style") && /[가-힣A-Za-z]/.test(x.textContent));
        const title = before.filter((x) => x.closest("h1, h2, h3, h4, h5, h6, strong, dt, legend")).at(-1);
        for (const x of [title, before.at(-1)]) {
          const name = x && clean(x.textContent);
          if (name && name.length <= 30 && !near.includes(name)) near.push(name);
        }
      }
      out.push({ near, cands, group: group || undefined, row: row && row !== (label || text) ? row : undefined, css: `css=${cssPath(el)}`, desc: clean([label || ph || text, kind].filter(Boolean).join(" — ")).slice(0, 90), text, disabled: el.disabled || undefined });
    }
    return out;
  }, max);

  // 하나로 정해지지 않으면 "row=제주 07:00 >> role=button:예약"처럼 줄로 좁힌다
  for (const e of raw) if (e.group) e.cands.push(...e.cands.map((c) => `group=${e.group} >> ${c}`));
  for (const e of raw) if (e.row) e.cands.push(...e.cands.map((c) => `row=${e.row} >> ${c}`));

  const items = [];
  const seen = new Set();
  for (const e of raw) {
    let target = prefix + e.css;
    for (const c of e.cands.map((x) => prefix + x)) {
      if (/\s{2,}/.test(c)) continue;
      if ((await resolve(page, c).count().catch(() => 0)) === 1) { target = c; break; }
    }
    let around;
    if (target === prefix + e.css) {
      for (const name of e.near) {
        if ((await frame.getByText(name, { exact: true }).count().catch(() => 0)) !== 1) continue;
        around ??= name;
        for (const c of e.cands.filter((x) => !/^(row|group)=/.test(x)).map((x) => `${prefix}near=${name} >> ${x}`)) {
          // 하나로 정해져도 엉뚱한 것일 수 있으므로 같은 요소인지 본다
          const el = resolve(page, c);
          if (/\s{2,}/.test(c) || (await el.count().catch(() => 0)) !== 1 || !(await el.evaluate((x, css) => x === document.querySelector(css), e.css.slice(4)).catch(() => false))) continue;
          [target, around] = [c, name];
          break;
        }
        if (target !== prefix + e.css) break;
      }
    }
    if (seen.has(target)) continue;
    seen.add(target);
    items.push({ target, desc: e.group && target.includes("group=") ? `${e.desc} (${e.group})` : e.row && target.includes("row=") ? `${e.desc} (${e.row})` : around ? `${e.desc} (${around})` : e.desc, text: e.text || undefined, disabled: e.disabled });
  }
  return items;
}

/** 준비 동작(로그인)을 한 번 실행하고 로그인 상태를 돌려준다. 모든 TC가 이 상태로 시작한다. */
export async function prepareState(browser, contextOptions, baseUrl, setup, secrets, hidden = new Set()) {
  if (!setup?.length) return undefined;
  const ctx = await browser.newContext(contextOptions);
  try {
    const page = await ctx.newPage();
    const r = await runActions(page, baseUrl, { actions: setup }, [], secrets, hidden);
    // 준비 동작에는 검증이 없어도 되지만, 있으면 통과해야 한다
    if (r.status === "FAIL" || (r.status === "BLOCKED" && r.step)) throw new Error(`준비 동작 실패 — ${mask(r.message, hidden)}`);
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    return await ctx.storageState();
  } finally {
    await ctx.close();
  }
}

/** 화면이나 오류 문구가 되풀이한 비밀번호를 가린다. 결과는 서버에 남고 리포트로 나간다 */
export function mask(text, hidden = new Set()) {
  // 짧은 값은 가리면 다른 숫자나 글자까지 지워진다
  return [...hidden].filter((x) => x?.length >= 4).sort((a, b) => b.length - a.length).reduce((s, x) => s.replaceAll(x, "••••"), text ?? "");
}

/** .env의 값 가운데 아이디처럼 보여도 되는 것을 뺀 나머지 */
export const secretValues = (env) => Object.entries(env).filter(([k, v]) => k.startsWith("TEST_") && v && !/ID|USER|EMAIL|NAME|PHONE|URL/.test(k)).map(([, v]) => v);

/** {{TEST_…}} 자리에 .env 값을 넣는다. TEST_로 시작하는 이름만 허용해 다른 비밀 값이 화면에 입력되지 않게 한다. */
function fillSecrets(value, secrets = {}) {
  return value?.replace(/\{\{(\w+)\}\}/g, (_, name) => {
    if (!name.startsWith("TEST_")) throw new Error(`{{${name}}}은(는) 쓸 수 없음 — 이름이 TEST_로 시작해야 함`);
    if (!secrets[name]) throw new Error(`.env에 ${name} 값이 없음`);
    return secrets[name];
  });
}

/** 지금 보고 있는 탭. 링크가 새 탭을 열면 사용자처럼 그 탭으로 옮겨 간다. (TC마다 컨텍스트가 따로라 다른 TC와 섞이지 않는다) */
export const activePage = (page) => page.context().pages().at(-1) ?? page;

/** 숨긴 라디오·체크박스면 사용자가 누르는 라벨을 돌려준다 */
async function labelOf(el, opts) {
  await el.waitFor({ state: "attached", ...opts });
  if (await el.isVisible()) return undefined;
  return (await el.evaluateHandle((e) => (["radio", "checkbox"].includes(e.type) ? e.labels?.[0] : undefined))).asElement() ?? undefined;
}

async function setCheck(el, on, opts) {
  const label = await labelOf(el, opts);
  if (!label) return void (await el.setChecked(on, opts));
  if ((await el.isChecked()) === on) return;
  if (await el.isDisabled()) throw new Error("비활성화되어 있어 누를 수 없음");
  await label.click(opts);
  if ((await el.isChecked()) !== on) throw new Error("did not change its state");
}

/** 클릭하고, 새 탭이 열리면 다 읽힐 때까지 기다린다 */
async function clickAndFollow(page, el, opts) {
  const opened = page.context().waitForEvent("page", { timeout: STEP_TIMEOUT + 500 }).catch(() => null);
  await ((await labelOf(el, opts)) ?? el).click(opts);
  const next = await Promise.race([opened, new Promise((r) => setTimeout(r, 200, null))]);
  await next?.waitForLoadState("load", { timeout: 15000 }).catch(() => {});
}

// ── 알림·확인 창 ─────────────────────────────────────────────
// Playwright는 기본으로 [취소]하므로 "신청하시겠습니까?"가 있는 화면이 모두 실패한다. 사용자가 누르듯 [확인]한다.
const dialogs = new WeakMap();
function watchDialogs(page, logs) {
  const ctx = page.context(); // 새 탭에서 뜨는 창도 함께 본다
  let d = dialogs.get(ctx);
  if (!d) {
    d = { seen: [], dismissNext: false, logs };
    dialogs.set(ctx, d);
    ctx.on("dialog", async (x) => {
      const no = d.dismissNext && x.type() !== "alert";
      if (no) d.dismissNext = false;
      d.seen.push(x.message());
      d.logs?.push(`  💬 ${x.type() === "alert" ? "알림" : "확인"} 창 "${x.message()}" → ${no ? "취소" : "확인"}`);
      await (no ? x.dismiss() : x.accept(x.defaultValue())).catch(() => {});
    });
  }
  return d;
}

const MIME = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", txt: "text/plain", csv: "text/csv", zip: "application/zip" };

/** "영수증.pdf, 큰파일.jpg 11MB" → 메모리에서 만든 첨부 파일. PC의 실제 파일은 읽지 않는다. */
function sampleFiles(spec) {
  return spec.split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = /^(.+?)(?:\s+(\d+(?:\.\d+)?)\s*(B|KB|MB))?$/i.exec(s);
    const size = m[2] ? Math.round(Number(m[2]) * { B: 1, KB: 1024, MB: 1024 ** 2 }[m[3].toUpperCase()]) : 1024;
    if (size > 45 * 1024 ** 2) throw new Error("첨부 파일은 45MB까지 만들 수 있음");
    return { name: m[1], mimeType: MIME[m[1].split(".").pop().toLowerCase()] ?? "application/octet-stream", buffer: Buffer.alloc(size) };
  });
}

// ── 결정적 액션 실행 ─────────────────────────────────────────
/** hidden을 주면 비밀번호 칸에 넣은 값을 거기에 모은다 */
export async function runActions(page, baseUrl, tc, logs, secrets, hidden) {
  watchDialogs(page, logs);
  let tab = activePage(page);
  for (const [i, a] of tc.actions.entries()) {
    const tag = `${i + 1}. ${a.type}${a.target ? ` ${a.target}` : ""}${a.value !== undefined ? ` "${/pass|pw|비밀번호|암호/i.test(a.target ?? "") ? "••••" : a.value}"` : ""}`;
    logs.push(tag);
    let problem;
    try {
      problem = await runAction(activePage(page), baseUrl, { ...a, value: fillSecrets(a.value, secrets) }, hidden);
      if (activePage(page) !== tab) {
        tab = activePage(page);
        logs.push(`  ↗ 새 탭으로 이동: ${tab.url()}`);
      }
    } catch (e) {
      // 요소를 찾지 못한 것은 결함이라기보다 실행 불가 → BLOCKED (QA가 재분류)
      return { status: "BLOCKED", step: i + 1, message: `${tag} 실행 불가: ${explain(e)}${await similar(activePage(page), a.target)}` };
    }
    if (problem) {
      logs.push(`  ✗ ${problem}`);
      return { status: "FAIL", message: problem };
    }
  }
  if (!tc.actions.some((a) => a.type.startsWith("expect"))) {
    return { status: "BLOCKED", message: "검증 액션(expect…)이 없어 통과 여부를 판정할 수 없음" };
  }
  return { status: "PASS", message: `액션 ${tc.actions.length}개 모두 통과` };
}

/** 못 찾았을 때 이름이 비슷한 요소를 알려 준다 ("신청" → 신청하기, 신청 취소) */
async function similar(page, target = "") {
  const last = target.split(" >> ").pop();
  const name = last.replace(/^\w+=/, "").replace(/^(button|link|tab|checkbox|menuitem|switch):/, "").trim();
  if (name.length < 2 || last.startsWith("css=")) return "";
  const count = await resolve(page, target).count().catch(() => 0);
  if (count > 1) {
    const rows = (await collectElements(page).catch(() => [])).map((e) => e.target).filter((t) => t.endsWith(` >> ${target}`)).slice(0, 3);
    return rows.length ? ` 이렇게 지정하세요: ${rows.map((t) => `"${t}"`).join(", ")}` : "";
  }
  const hidden = page.getByText(name, { exact: true });
  if ((await hidden.count().catch(() => 0)) && !(await hidden.first().isVisible().catch(() => true))) return ` "${name}"은(는) 숨겨져 있습니다. 메뉴를 열거나 '마우스 올리기'를 먼저 넣어 보세요.`;
  if (count) return "";
  const near = (await collectElements(page).catch(() => [])).filter((e) => e.desc.includes(name) || (e.text && name.includes(e.text)))
    .sort((a, b) => Number(b.target.startsWith(target.split(":")[0])) - Number(a.target.startsWith(target.split(":")[0]))).slice(0, 3);
  return near.length ? ` 혹시 ${near.map((e) => `"${e.target}"`).join(", ")}인가요?` : "";
}

function explain(e) {
  const msg = String(e?.message ?? e);
  if (/Non-multiple file input/.test(msg)) return "파일을 하나만 첨부할 수 있는 입력란임";
  if (/did not change its state/.test(msg)) return "눌러도 선택 상태가 바뀌지 않음 (막혀야 하는 상황이면 '클릭' 다음에 '선택 안 됨'으로 확인하세요)";
  const many = msg.match(/resolved to (\d+) elements/);
  const cover = /<([a-z][\w-]*)([^>]*)>.*? intercepts pointer events/.exec(msg);
  if (cover) return `다른 요소가 위를 가리고 있어 누를 수 없음 (${/(?:id|class)="[^"]+"/.exec(cover[2])?.[0] ?? cover[1]}). 팝업이나 배너를 닫는 액션을 먼저 넣으세요`;
  if (/element is not enabled/.test(msg)) return "비활성화되어 있어 조작할 수 없음";
  if (/element is not editable/.test(msg)) return "직접 입력할 수 없는 칸임. 클릭한 다음 열리는 달력이나 목록에서 고르세요";
  if (/Malformed value/.test(msg)) return "이 입력란이 받을 수 없는 값임 (슬라이더는 최소~최대 범위와 간격에 맞는 숫자)";
  if (/Timeout .* exceeded/.test(msg)) return `${STEP_TIMEOUT / 1000}초 안에 요소를 찾지 못했거나 조작할 수 없음 (화면 요소 정의를 확인하세요)`;
  return many ? `같은 표기에 맞는 요소가 ${many[1]}개라 하나로 정할 수 없음` : msg.split("\n")[0];
}

/** 문제가 없으면 undefined, 기대와 다르면 설명을 돌려준다. 실행할 수 없으면 예외를 던진다. */
async function runAction(page, baseUrl, a, hidden) {
  const T = { timeout: STEP_TIMEOUT };
  const value = a.value ?? "";
  const until = (fn) => waitUntil(fn, page);
  if (a.type === "goto") return void (await open(page, new URL(a.target, baseUrl).toString()));
  if (a.type === "expectUrl") {
    const want = a.value || a.target || "";
    return (await until(() => page.url().includes(want))) ? undefined : `주소에 "${want}"가 없음 / 실제 "${page.url()}"`;
  }

  if (a.type === "dismissDialog") return void (watchDialogs(page).dismissNext = true);
  if (a.type === "expectDialog") {
    const { seen } = watchDialogs(page);
    if (await until(() => seen.some((m) => m.includes(value)))) return undefined;
    return seen.length ? `알림 창 문구 기대 "${value}" / 실제 "${seen.at(-1)}"` : `"${value}" 알림 창이 뜨지 않음`;
  }

  const el = resolve(page, a.target);
  // 결과를 불러오는 중이면 요소가 나올 때까지 더 기다린다
  if (a.type !== "expectHidden" && !(await el.count()) && (await busy(page))) await until(() => el.count());
  switch (a.type) {
    case "fill": {
      if (hidden && value && (await el.getAttribute("type", T)) === "password") hidden.add(value);
      // 날짜 입력란은 형식이 다르면 말없이 빈칸이 된다 → "2026.12.24"도 받아 주고, 그래도 비면 알린다
      const date = (await el.getAttribute("type", T)) === "date" && /^(\d{4})[.\/\s-]*(\d{1,2})[.\/\s-]*(\d{1,2})\.?$/.exec(value.trim());
      await el.fill(date ? `${date[1]}-${date[2].padStart(2, "0")}-${date[3].padStart(2, "0")}` : value, T);
      if (value && (await el.evaluate((e) => ["date", "time", "month", "week", "datetime-local"].includes(e.type) && !e.value))) throw new Error(`"${value}"은(는) 이 입력란에 맞지 않는 형식이라 비어 있음 (예: 2026-12-24, 09:30)`);
      return;
    }
    case "upload": return void (await el.setInputFiles(sampleFiles(value), T));
    case "select": return void (await el.selectOption(value, T));
    case "check": return void (await setCheck(el, true, T));
    case "uncheck": return void (await setCheck(el, false, T));
    case "click": return void (await clickAndFollow(page, el, T));
    case "hover": return void (await el.hover(T));
    case "press": return void (await el.press(value || "Enter", T));
    case "expectHidden":
      return (await until(async () => !(await el.first().isVisible()))) ? undefined : `'${a.target}'이(가) 사라지지 않고 보임`;
  }

  // 나와야 할 문구가 끝내 나오지 않은 것은 실행 불가가 아니라 기대와 다른 것이다
  const words = a.type === "expectVisible" && /^text=([\s\S]+)$/.exec(a.target)?.[1];
  if (words) return (await until(async () => (await el.count()) > 0 && (await el.isVisible()))) ? undefined : `"${words}" 문구가 화면에 나오지 않음`;

  // 이하 검증은 요소가 먼저 있어야 한다. 화면이 늦게 바뀌는 사이트를 위해 잠깐 다시 확인한다.
  await el.waitFor({ state: "attached", ...T });
  // 줄바꿈과 붙임 빈칸(&nbsp;)은 눈에 보이는 대로 한 칸으로 본다
  const flat = (s) => s.replace(/\s+/g, " ").trim();
  const want = flat(value);
  const text = async () => flat(await el.innerText());
  let actual = "";
  switch (a.type) {
    case "expectVisible":
      return (await until(() => el.isVisible())) ? undefined : `'${a.target}'이(가) 화면에 보이지 않음`;
    case "expectDisabled":
      return (await until(() => el.isDisabled())) ? undefined : `'${a.target}'이(가) 비활성화되어 있지 않음`;
    case "expectEnabled":
      return (await until(() => el.isEnabled())) ? undefined : `'${a.target}'이(가) 활성화되어 있지 않음`;
    case "expectChecked":
    case "expectUnchecked": {
      const on = a.type === "expectChecked";
      const state = () => el.evaluate((e) => (["radio", "checkbox"].includes(e.type) ? e.checked : ["aria-checked", "aria-selected", "aria-pressed"].map((k) => e.getAttribute(k)).filter(Boolean).map((v) => v === "true")[0]));
      if ((await state()) === undefined) throw new Error("선택 여부를 알 수 있는 요소가 아님 (라디오·체크박스·탭 등에만 쓸 수 있음)");
      return (await until(async () => (await state()) === on)) ? undefined : `'${a.target}'이(가) 선택되어 ${on ? "있지 않음" : "있음"}`;
    }
    case "expectText":
      return (await until(async () => (actual = await text()) === want)) ? undefined : `'${a.target}' 기대 "${value}" / 실제 "${actual}"`;
    case "expectNotText":
      return (await until(async () => (await text()) !== want)) ? undefined : `'${a.target}'에 "${value}"가 표시되면 안 됨`;
    case "expectContains":
      return (await until(async () => (actual = await text()).includes(want))) ? undefined : `'${a.target}'에 "${value}"가 없음 / 실제 "${actual}"`;
    case "expectValue":
      return (await until(async () => (actual = await el.inputValue()) === value)) ? undefined : `'${a.target}' 입력값 기대 "${value}" / 실제 "${actual}"`;
    default:
      throw new Error(`지원하지 않는 액션: ${a.type}`);
  }
}

/** 화면이 스스로 불러오는 중이라고 알리고 있는가 */
const busy = (page) => page.evaluate(() => [...document.querySelectorAll('[aria-busy="true"]')].some((e) => e.getClientRects().length) || /(불러오는|로딩|검색|조회|계산) ?중(?!인|에 |에는|에도|일)|loading\s*(\.|…|$)|잠시만 기다려/im.test(document.body?.innerText ?? "")).catch(() => false);

export async function waitUntil(fn, page) {
  const start = Date.now();
  const end = start + EXPECT_TIMEOUT;
  for (;;) {
    if (await fn()) return true;
    // 값을 읽은 뒤 불러오기가 끝났을 수 있으니, 그만두기 전에 한 번 더 확인한다
    if (Date.now() > end && (Date.now() > start + BUSY_TIMEOUT || !(await busy(page)))) return !!(await fn());
    await new Promise((r) => setTimeout(r, 100));
  }
}

// ── 에이전트 모드 도구 ───────────────────────────────────────
const TARGET = { type: "string", description: "read_page가 알려 준 요소의 target 값을 그대로 쓴다. 목록에 없으면 text=보이는글자" };
const tool = (name, description, properties = {}, required = []) => ({ name, description, input_schema: { type: "object", properties, required, additionalProperties: false } });

export const AGENT_TOOLS = [
  tool("read_page", "현재 페이지의 URL, 보이는 텍스트, 조작할 수 있는 요소 목록(target, 설명, 비활성 여부)을 읽는다."),
  tool("goto", "대상 앱 안의 경로로 이동한다. 예: /settings", { path: { type: "string" } }, ["path"]),
  tool("click", "요소를 클릭한다.", { target: TARGET }, ["target"]),
  tool("hover", "요소에 마우스를 올린다. 올려야 나타나는 메뉴를 열 때 쓴다.", { target: TARGET }, ["target"]),
  tool("fill", "입력란에 값을 입력한다.", { target: TARGET, value: { type: "string" } }, ["target", "value"]),
  tool("select", "선택 상자에서 항목을 고른다.", { target: TARGET, value: { type: "string", description: "보이는 항목 이름" } }, ["target", "value"]),
  tool("finish", "판정을 확정하고 종료한다. PASS=기대 결과와 일치, FAIL=기대 결과와 다름(결함), BLOCKED=데이터·환경 문제로 확인 불가.", { status: { type: "string", enum: ["PASS", "FAIL", "BLOCKED"] }, reason: { type: "string" } }, ["status", "reason"]),
];

export async function agentTool(first, baseUrl, name, input) {
  const page = activePage(first);
  const dialog = watchDialogs(page);
  switch (name) {
    case "read_page":
      return JSON.stringify({ url: page.url(), text: (await page.evaluate(() => document.body.innerText)).slice(0, 3000), elements: await collectElements(page) });
    case "goto": {
      const url = new URL(input.path, baseUrl);
      if (url.origin !== new URL(baseUrl).origin) throw new Error("테스트 대상 밖의 주소로는 이동할 수 없음");
      await open(page, url.toString());
      return `이동 완료: ${page.url()}`;
    }
    case "click":
    case "hover":
    case "fill":
    case "select":
      await runAction(page, baseUrl, { type: name, target: input.target, value: input.value });
      if (name !== "click" && name !== "hover") return "완료";
      await page.waitForTimeout(200);
      return dialog.seen.length ? `완료. 지금까지 뜬 알림·확인 창(자동으로 [확인]함): ${dialog.seen.map((m) => `"${m}"`).join(", ")}` : "완료";
    default:
      throw new Error(`알 수 없는 도구 ${name}`);
  }
}
