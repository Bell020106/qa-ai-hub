// 실행 중인 허브(서버 + 워커)를 API로 끝까지 돌려 보는 점검 스크립트
//   npm run dev  →  다른 터미널에서  npm run smoke
// 만든 과제는 끝나면 지운다.
import { AsyncLocalStorage } from "node:async_hooks";
import { copyFileSync, readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { chromium } from "playwright";
import http from "node:http";
import { writeXlsx } from "../src/lib/xlsx.ts";
import { extractBounds, boundPoints } from "../src/lib/engine/bounds.ts";

const HUB = process.env.HUB_URL || "http://localhost:3000";
// 묶음마다 만든 과제. 끝나는 대로 지워, 과제가 쌓여 허브가 느려지지 않게 한다
const made = new AsyncLocalStorage();
let failed = 0;

const api = async (p, body, method) => {
  const res = await fetch(HUB + p, { method: method ?? (body ? "POST" : "GET"), headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${json.error}`);
  return json;
};
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "✅" : "❌"} ${name}${detail ? ` — ${detail}` : ""}`);
};
const refused = async (fn) => fn().then(() => null, (e) => e.message);
const create = async (body) => {
  const { id } = await api("/api/projects", body);
  made.getStore().push(id);
  return { id, act: (type, rest) => api(`/api/projects/${id}`, { type, ...rest }), get: () => api(`/api/projects/${id}`) };
};
const wait = async (p, done) => {
  for (let i = 0; i < 720; i++) {
    const v = await p.get();
    if (done(v.project)) return v.project;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("시간 초과 (워커가 켜져 있나요?)");
};
const pipeline = async (p) => {
  await p.act("analyze");
  const d = (await p.act("design")).project.design;
  const v = (await p.act("generateTcs", { force: true })).project;
  const vague = v.tcGate.checks.find((c) => c.name.startsWith("추상적"));
  if (!vague.passed) blurry.push(`${v.name}: ${vague.detail}`);
  // "추억함으에"처럼 조사가 두 번 붙은 글
  const said = [...v.tcs.map((x) => `${x.depth3} | ${x.testData} | ${x.expected}`), ...v.analysis.questions.map((q) => q.question)];
  for (const t of said) if (/[가-힣]으(?:가|이|을|를|은|는|에|에서|의)(?![가-힣])/.test(t)) clumsy.push(`${v.name}: ${t.slice(0, 80)}`);
  return { design: d, project: v };
};
const blurry = [];
const clumsy = [];

// 구간끼리 서로 의존하지 않으므로 동시에 돌린다 (브라우저 실행은 워커가 차례로 처리)
async function samples() {
  // ── 1. 분야별 샘플: 심어 둔 결함만 정확히 찾는가 ──
  const EXPECT = { coupon: ["TC-009", "TC-016"], clinic: ["TC-005", "TC-016"], exam: ["TC-013", "TC-015"] };
  await Promise.all(Object.entries(EXPECT).map(async ([sample, bugs]) => {
    const p = await create({ sample });
    const { design, project } = await pipeline(p);
    check(`[${sample}] 설계·TC 게이트 100점`, design.gate.score === 100 && project.tcGate.score === 100, `TC ${project.tcs.length}건`);
    await p.act("startRun");
    const done = await wait(p, (x) => ["done", "error"].includes(x.runs[0].status));
    const by = (s) => done.runs[0].results.filter((r) => r.status === s).map((r) => r.tcId).sort();
    check(`[${sample}] 심은 결함만 FAIL`, by("FAIL").join() === bugs.join() && !by("BLOCKED").length, `PASS ${by("PASS").length} / FAIL ${by("FAIL")} / BLOCKED ${by("BLOCKED").length}${done.runs[0].error ? ` — ${done.runs[0].error}` : ""}`);
    for (const r of done.runs[0].results.filter((x) => x.status === "BLOCKED" || !bugs.includes(x.tcId) && x.status === "FAIL")) console.log("   ", r.tcId, r.status, r.message);
    check(`[${sample}] 결함 초안 ${bugs.length}건`, done.defects.length === bugs.length);
  }));
}

async function domains() {
  // ── 2. 분야 추천과 분야별 문의 ──
  const SPECS = {
    finance: "# 간편 송금\n1. 계좌로 1회 최대 200만원까지 송금할 수 있다.\n2. 잔액이 부족하면 \"잔액이 부족합니다.\" 문구를 노출한다.\n3. 이체 수수료는 500원이다.",
    game: "# 출석 보상\n1. 매일 접속하면 보상으로 골드 100개를 지급한다.\n2. 7일 연속이면 뽑기 아이템 1개를 지급한다.",
    iot: "# 온실 제어기\n1. 온도가 35도 이상이면 경보를 울린다.\n2. 센서 값은 10초마다 저장한다.\n3. 펌웨어를 원격으로 업데이트할 수 있다.",
    public: "# 청년 지원금 신청\n1. 만 34세 이하 시민은 지원금을 신청할 수 있다.\n2. 접수 마감일까지 증명서를 등록해야 한다.",
  };
  for (const [domain, spec] of Object.entries(SPECS)) {
    const p = await create({ spec });
    const v = (await p.act("analyze")).project;
    const own = v.analysis.questions.filter((q) => q.reason.includes("점검표)"));
    check(`[${domain}] 분야 자동 추천·점검표 문의`, v.domain === domain && own.length > 0, `추천 ${v.domain}, 문의 ${v.analysis.questions.length}건 중 점검표 ${own.length}건`);
  }
}

async function manual() {
  // ── 3. 목록에 없는 분야 + 앱·기기: 수동 실행으로 결함까지 ──
  const c = await create({ domain: "custom", domainName: "농업", riskWords: "농약, 살포", platforms: ["Android", "기기"], spec: "# 방제 드론 앱\n1. 농약 살포 구역을 지도에서 등록할 수 있다.\n2. 비행 화면에 기체 상태를 표시한다." });
  const cp = await pipeline(c);
  check("[직접 입력] 추가 핵심어가 R1", cp.design.requirements[0].risk === "R1" && cp.design.requirements[1].risk !== "R1", cp.design.requirements.map((r) => r.risk).join());
  check("[직접 입력] '등록'을 모호한 표현 '등'으로 오인하지 않음", !cp.project.analysis.questions.some((q) => q.category === "모호한 표현"));
  await c.act("updateSettings", { fields: { targetUrl: HUB } });
  check("[수동] Web TC가 없으면 자동 실행 거부", /수동 실행/.test((await refused(() => c.act("startRun"))) ?? ""));
  const run = (await c.act("startManualRun")).project.runs[0];
  check("[수동] FAIL은 실제 결과 필수", !!(await refused(() => c.act("recordManual", { runId: run.id, tcId: run.tcIds[0], status: "FAIL" }))));
  await c.act("recordManual", { runId: run.id, tcId: run.tcIds[0], status: "FAIL", message: "구역이 저장되지 않음" });
  await c.act("recordManual", { runId: run.id, tcId: run.tcIds[1], status: "FAIL", message: "오류" });
  await c.act("recordManual", { runId: run.id, tcId: run.tcIds[1], status: "PASS" });
  const fixed = (await c.act("finishManualRun", { runId: run.id })).project;
  check("[수동] FAIL → 결함 초안, PASS로 고치면 초안 제거", fixed.defects.length === 1 && fixed.defects[0].actual === "구역이 저장되지 않음", fixed.defects[0]?.environment);
  check("[수동] 마무리", fixed.runs[0].status === "done");
}

async function ordinarySite() {
  // ── 4. data-testid 없는 화면: 요소 읽기 → 액션 작성 → 자동 실행 ──
  const s = await create({ name: "화면 읽기", spec: "# 진료 예약\n1. 환자 이름과 진료과를 입력해 진료를 예약한다.\n2. 필수 값이 없으면 예약 불가", targetUrl: HUB });
  await s.act("scanScreen", { path: "/demo-clinic?today=2026-03-10" });
  const scanned = await wait(s, (x) => ["done", "error"].includes(x.scan.status));
  const want = ["label=환자 이름", "label=생년월일", "label=진료과", "role=button:예약 신청", "role=status"];
  check("[화면 읽기] 라벨·버튼·문구 영역을 찾음", want.every((w) => scanned.screenMap.includes(w)), scanned.scan.message);
  if (process.env.VERBOSE) console.log(scanned.screenMap);
  await s.act("scanScreen", { path: "/demo-clinic?today=2026-03-10" });
  const again = await wait(s, (x) => ["done", "error"].includes(x.scan.status));
  check("[화면 읽기] 다시 읽어도 중복되지 않음", again.screenMap === scanned.screenMap, again.scan.message);
  const sp = await pipeline(s);
  const [a, b, d] = sp.project.tcs;
  const setActions = (tc, actions) => s.act("updateTc", { tcId: tc.id, patch: { actions } });
  const go = { type: "goto", target: "/demo-clinic?today=2026-03-10" };
  await setActions(a, [go, { type: "fill", target: "placeholder=만 14세 미만은 필수", value: "010" }, { type: "expectValue", target: "label=보호자 연락처", value: "010" }, { type: "expectUrl", value: "demo-clinic" }, { type: "expectContains", target: "css=h1", value: "예약" }]);
  await setActions(b, [go, { type: "click", target: "label=없는 요소" }]);
  if (d) await setActions(d, [go, { type: "fill", target: "label=환자 이름", value: "홍길동" }]);
  check("[액션] 잘못된 액션 거부", !!(await refused(() => setActions(a, [{ type: "eval", target: "x" }]))));
  await s.act("startRun", { tcIds: [a, b, d].filter(Boolean).map((t) => t.id) });
  const r = (await wait(s, (x) => x.runs[0]?.status === "done")).runs[0].results.sort((x, y) => x.tcId.localeCompare(y.tcId));
  check("[액션] 직접 만든 액션 PASS", r[0].status === "PASS", r[0].message);
  check("[액션] 없는 요소는 FAIL이 아니라 BLOCKED", r[1].status === "BLOCKED", r[1].message);
  if (d) check("[액션] 검증이 없으면 PASS를 주지 않음", r[2].status === "BLOCKED", r[2].message);
}

async function regenerate() {
  // ── 수동 실행 중에 TC를 다시 만들면 옛 실행에 더 기록할 수 없어야 한다 ──
  const p = await create({ platforms: ["API"], spec: "# 알림\n1. 주문이 접수되면 알림을 보낸다.\n2. 알림을 끌 수 있다." });
  await pipeline(p);
  const run = (await p.act("startManualRun")).project.runs[0];
  await p.act("recordManual", { runId: run.id, tcId: run.tcIds[0], status: "FAIL", message: "알림이 오지 않음" });
  const after = (await p.act("generateTcs")).project;
  const late = await p.act("recordManual", { runId: run.id, tcId: run.tcIds[1], status: "PASS" }).then(() => "기록됨", (e) => e.message);
  check("[재생성] 진행 중이던 수동 실행을 마무리하고 결함은 보존", after.runs[0].status === "done" && after.defects.length === 1 && /마무리/.test(late), late);
}

async function answers() {
  // ── 갈림길 규칙, 금지 동작, PM 답변 반영, CSV ──
  const p = await create({ domain: "saas", spec: '# =경비 신청\n1. 50만원 이상은 본부장이 승인하고, 50만원 미만은 팀장이 승인한다.\n2. 본인이 신청한 건은 본인이 승인할 수 없다.\n3. 반려 사유는 10자 이상 입력해야 한다.\n4. 대기 문서 수를 적절히 표시한다.\n5. 영수증은 JPG, PNG만 첨부할 수 있다.' });
  const qs = (await p.act("analyze")).project.analysis.questions;
  check("[갈림길] 양쪽 규칙이 있으면 다시 묻지 않음", !qs.some((q) => q.category === "경계값" && q.reqRef === "REQ-001"));
  await p.act("answerQuestion", { qid: qs.find((q) => q.reqRef === "REQ-003" && q.category === "경계값").id, answer: "[반려] 버튼이 비활성화된다" });
  await p.act("answerQuestion", { qid: qs.find((q) => q.reqRef === "REQ-004").id, answer: "99건까지 숫자로 표시한다." });
  await p.act("answerQuestion", { qid: qs.find((q) => !q.reqRef && q.question.includes("동시에")).id, answer: "먼저 처리한 결과만 저장한다." });
  await p.act("design");
  const { tcs, tcGate, design } = (await p.act("generateTcs")).project;
  const of = (req, data) => tcs.find((t) => t.reqId === req && (!data || t.testData === data))?.expected ?? "";
  check("[갈림길] 값마다 맞는 규칙", of("REQ-001", "499,999원").includes("팀장이 승인") && of("REQ-001", "500,000원").includes("본부장이 승인"), `${of("REQ-001", "499,999원")} / ${of("REQ-001", "500,000원")}`);
  check("[금지] 시도해 보고 막히는지 확인", of("REQ-002").startsWith("동작이 막히고"));
  check("[답변] 기대 결과에 반영되고 게이트 통과", of("REQ-003", "9자").includes("버튼이 비활성화") && of("REQ-004") === "99건까지 숫자로 표시한다" && tcGate.score === 100, of("REQ-003", "9자"));
  check("[답변] 기획서에 없던 규칙은 요구사항으로 추가", design.requirements.at(-1).description === "먼저 처리한 결과만 저장한다");
  check("[읽기] 나열한 쉼표에서 제목을 자르지 않음", design.requirements[4].title.startsWith("영수증은 JPG, PNG만"));
  const csv = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=tc-csv`)).text();
  check("[CSV] 수식으로 실행될 글자를 막고 상태를 한글로", csv.includes(",'=경비 신청,") && csv.includes(",초안,"));
}

async function review() {
  // ── TC 검수: 대상 제한·선택 입력, 추가·검수·되돌리기 ──
  const p = await create({ domain: "medical", spec: "# 문진표\n1. 문진표는 의사만 볼 수 있다.\n2. 복용 약은 선택 입력이다." });
  const { project } = await pipeline(p);
  check("[제한] 대상이 아닌 사용자로도 확인", project.tcs.some((t) => t.reqId === "REQ-001" && t.depth3 === "대상이 아닌 사용자") && project.design.requirements[0].risk === "R1");
  check("[선택 입력] 비워도 되는지 확인", project.tcs.some((t) => t.reqId === "REQ-002" && t.expected.startsWith("비워 두어도")));
  const added = (await p.act("addTc")).project.tcs.at(-1);
  const blank = await p.act("setTcStatus", { tcId: added.id, patch: { status: "reviewed" } }).then(() => "통과", (e) => e.message);
  check("[검수] 빈 TC는 검수 완료 불가", /채운 뒤/.test(blank), blank);
  const first = project.tcs[0].id;
  let tcs = (await p.act("setTcStatus", { tcId: "*", tcIds: [first, added.id], patch: { status: "reviewed" } })).project.tcs;
  check("[검수] 고른 TC만 일괄 검수, 빈 TC 제외", tcs.filter((t) => t.status === "reviewed").map((t) => t.id).join() === first);
  tcs = (await p.act("setTcStatus", { tcId: first, patch: { status: "draft" } })).project.tcs;
  check("[검수] 초안으로 되돌리기", tcs[0].status === "draft");
}

const FORM = `<!doctype html><html lang="ko"><title>민원</title><h1>주민등록 등본 신청</h1>
<form id="f"><fieldset><legend>수령 방법</legend><label><input type="radio" name="w" value="online" checked> 온라인 발급</label><label><input type="radio" name="w" value="visit"> 방문 수령</label></fieldset>
<label for="nm">신청인 이름</label><input id="nm"><label for="d">희망일</label><input id="d" type="date"><label for="c">부수</label><input id="c" type="number" value="1">
<label for="r">신청 사유</label><textarea id="r"></textarea><label for="p">제출처</label><select id="p"><option value="">선택</option><option value="1">은행</option><option value="2">학교</option></select>
<label for="fl">위임장</label><input id="fl" type="file"><label><input type="checkbox" id="ag"> 개인정보 이용에 동의합니다</label>
<button type="submit">신청하기</button><button type="button" id="x">신청 취소</button></form><div id="out" role="status"></div><table><tr><th>접수 번호</th><td id="no">-</td></tr></table>
<script>const $=s=>document.querySelector(s);$('#f').onsubmit=e=>{e.preventDefault();if(!$('#ag').checked){alert('개인정보 이용에 동의해 주세요.');return}if(!confirm('신청하시겠습니까?'))return;$('#out').textContent='처리 중';setTimeout(()=>{$('#out').textContent=' 신청이  완료되었습니다. ('+$('#fl').files.length+'개 첨부)';$('#no').textContent='A-1001'},800)};$('#x').onclick=()=>{if(confirm('취소할까요?'))$('#out').textContent='취소되었습니다.'}</script></html>`;

async function realForm() {
  // ── 실제 신청 화면: 확인 창, 첨부, 날짜, 라디오, 늦게 뜨는 결과 ──
  const server = http.createServer((_, res) => { res.setHeader("Content-Type", "text/html; charset=utf-8"); res.end(FORM); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const p = await create({ domain: "public", targetUrl: `http://127.0.0.1:${server.address().port}`, spec: "# 신청\n1. 부수는 1부 이상 5부 이하로 신청한다." });
    const { project } = await pipeline(p);
    const CASES = [
      ["확인 창을 [확인]하고 완료까지", "PASS", [["check", "label=방문 수령"], ["fill", "label=희망일", "2026.12.24"], ["expectValue", "label=희망일", "2026-12-24"], ["upload", "label=위임장", "위임장.pdf 2MB"], ["check", "label=개인정보 이용에 동의합니다"], ["click", "role=button:신청하기"], ["expectDialog", "", "신청하시겠습니까"], ["expectContains", "role=status", "1개 첨부"], ["expectText", "css=#no", "A-1001"]]],
      ["확인 창을 취소", "PASS", [["dismissDialog"], ["click", "role=button:신청 취소"], ["expectDialog", "", "취소할까요"], ["expectText", "role=status", ""]]],
      ["알림 문구가 다르면 FAIL", "FAIL", [["click", "role=button:신청하기"], ["expectDialog", "", "없는 문구"]]],
      ["형식이 틀린 날짜는 BLOCKED", "BLOCKED", [["fill", "label=희망일", "내일"], ["expectVisible", "role=button:신청하기"]]],
      ["이름이 비슷한 요소 안내", "BLOCKED", [["click", "role=button:신청"], ["expectVisible", "css=h1"]]],
    ];
    const tcs = project.tcs.slice(0, CASES.length);
    for (const [i, t] of tcs.entries()) await p.act("updateTc", { tcId: t.id, patch: { actions: [["goto", "/"], ...CASES[i][2]].map(([type, target, value]) => ({ type, target, value })) } });
    await p.act("startRun", { tcIds: tcs.map((t) => t.id) });
    const { results } = (await wait(p, (x) => ["done", "error"].includes(x.runs[0].status))).runs[0];
    for (const [i, [name, want]] of CASES.entries()) {
      const r = results.find((x) => x.tcId === tcs[i].id);
      check(`[신청 화면] ${name}`, r?.status === want && (i !== 4 || r.message.includes("role=button:신청하기")), `${r?.status} ${r?.message}`);
    }
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

async function newTab() {
  // ── 배송 조회: 새 탭으로 열리는 화면, 구간 요금표, 판정 값 검사 ──
  const server = http.createServer((q, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(q.url.startsWith("/track") ? '<h1>배송 상태</h1><p id="st">배송 중</p>' : '<a href="/track" target="_blank">배송 조회</a><button onclick="window.open(\'/track\')">지도 보기</button>');
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const p = await create({ domain: "mobility", targetUrl: `http://127.0.0.1:${server.address().port}`, spec: "# 배송\n1. 배송비는 5kg 이하 3,500원, 5kg 초과 20kg 이하 5,000원, 20kg 초과는 접수할 수 없다." });
    const { project } = await pipeline(p);
    const table = project.tcs.map((t) => `${t.testData.match(/\d+kg/)?.[0]}=${/3,500/.test(t.expected) ? "3500" : /5,000/.test(t.expected) ? "5000" : /접수할 수 없/.test(t.expected) ? "불가" : "?"}`).join(" ");
    check("[구간표] 무게마다 맞는 요금", table === "4kg=3500 5kg=3500 6kg=5000 19kg=5000 20kg=5000 21kg=불가", table);
    const cases = [[["click", "role=link:배송 조회"], ["expectText", "css=#st", "배송 중"]], [["click", "role=button:지도 보기"], ["expectUrl", "", "/track"]], [["click", "role=link:배송 조회"], ["expectText", "css=#st", "배송 완료"]]];
    const tcs = project.tcs.slice(0, 3);
    for (const [i, t] of tcs.entries()) await p.act("updateTc", { tcId: t.id, patch: { actions: [["goto", "/"], ...cases[i]].map(([type, target, value]) => ({ type, target, value })) } });
    await p.act("startRun", { tcIds: tcs.map((t) => t.id) });
    const run = (await wait(p, (x) => ["done", "error"].includes(x.runs[0].status))).runs[0];
    const got = tcs.map((t) => run.results.find((r) => r.tcId === t.id)?.status).join();
    check("[새 탭] 열린 탭을 따라가 검증", got === "PASS,PASS,FAIL", `${got} ${run.results.filter((r) => r.status === "BLOCKED").map((r) => r.message).join(" / ")}`);
    const bad = await p.act("judge", { runId: run.id, tcId: tcs[2].id, verdict: "없는판정" }).then(() => "통과", (e) => e.message);
    check("[판정] 모르는 판정 값은 거절", /알 수 없는 판정/.test(bad), bad);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

async function revise() {
  // ── 기획서 변경: 바뀌지 않은 답변·검수·수정은 이어받고 바뀐 것만 새 초안 ──
  const spec = "# 적금\n1. 가입 금액은 1만원 이상 50만원 이하로 입력한다.\n2. 만 19세 이상만 가입할 수 있다.\n3. 가입 기간은 12개월 이상이다.";
  const p = await create({ domain: "finance", spec });
  let v = (await p.act("analyze")).project;
  for (const q of v.analysis.questions.filter((x) => x.reqRef === "REQ-001" || x.reqRef === "REQ-002")) await p.act("answerQuestion", { qid: q.id, answer: `답변 ${q.reqRef}` });
  await p.act("design");
  v = (await p.act("generateTcs")).project;
  const age = v.tcs.filter((t) => t.reqId === "REQ-002");
  await p.act("updateTc", { tcId: age[0].id, patch: { steps: "1. 고친 절차", actions: [{ type: "goto", target: "/" }] } });
  await p.act("setTcStatus", { tcId: "*", tcIds: age.map((t) => t.id), patch: { status: "reviewed" } });
  const own = (await p.act("addTc")).project.tcs.at(-1);
  await p.act("updateTc", { tcId: own.id, patch: { reqId: "REQ-003", steps: "1. 직접 쓴 절차" } });
  check("[기획서 변경] 바뀐 내용이 없으면 거절", /바뀐 내용이 없/.test(await refused(() => p.act("reviseSpec", { spec, policy: v.policy }))));
  // 한도를 바꾸고, 3번을 지우고, 새 요구사항을 맨 앞에 넣어 번호를 민다
  v = (await p.act("reviseSpec", { spec: "# 적금\n1. 약관에 동의해야 다음 단계로 간다.\n2. 가입 금액은 1만원 이상 100만원 이하로 입력한다.\n3. 만 19세 이상만 가입할 수 있다.", policy: v.policy })).project;
  const answered = v.analysis.questions.filter((q) => q.answer).map((q) => q.reqRef + q.answer).join();
  check("[기획서 변경] 그대로인 답변만 이어받음", answered.startsWith("REQ-003답변 REQ-002") && !answered.includes("답변 REQ-001") && v.analysis.parkedAnswers.some((q) => q.answer === "답변 REQ-001"), answered);
  await p.act("design");
  v = (await p.act("generateTcs")).project;
  const kept = v.tcs.filter((t) => t.reqId === "REQ-003");
  check("[기획서 변경] 검수·수정·액션을 이어받음", kept.length === age.length && kept.every((t) => t.status === "reviewed" && !t.changed) && kept[0].steps === "1. 고친 절차" && kept[0].actions.length === 1);
  check("[기획서 변경] 바뀐 요구사항은 새 초안", v.tcs.filter((t) => t.reqId === "REQ-002").every((t) => t.changed && t.status === "draft"));
  check("[기획서 변경] 갈 곳 없는 직접 작성 TC는 보관", v.tcs.some((t) => t.status === "deleted" && t.steps === "1. 직접 쓴 절차" && t.note.includes("에서 보관")));
}

async function pasted() {
  // ── 노션·엑셀에서 붙여넣은 기획서: 서식 기호, 취소선, 하위 항목, 표, 제외 범위, 미결 질문 ──
  const spec = [
    "# 💬 댓글 개편 v2", "## 📌 목적", "- 댓글 품질을 높인다", "## ✅ 요구사항",
    "- [ ] **댓글**은 최대 `500자`까지 입력할 수 있다", "    - 500자를 넘으면 *입력이 막힌다*",
    "- [x] ~~댓글에 스티커를 붙일 수 있다~~", "- 비회원은 댓글을 쓸 수 없다 ([정책](https://example.com/a))",
    "3) 신고 사유", "   - 욕설", "   - 광고", "   - 기타 (직접 입력, 10자 이상)",
    "- 배송비 제외 금액이 3만원 이상이면 뱃지를 준다", "> 💡 신고 기준은 운영팀과 협의 중",
    "등급\t하루 댓글 수\t비고", "새싹\t10개\t가입 7일 이내", "일반\t100개\t",
    "## 🚫 제외 범위", "- 알림 기능 (다음 분기)", "## 질문/논의", "- 탈퇴한 회원의 댓글은 어떻게 하지?",
  ].join("\n");
  const p = await create({ domain: "content", spec });
  const { project } = await pipeline(p);
  const got = project.design.requirements.map((r) => (r.scope === "제외" ? "(제외)" : "") + r.description);
  const want = ["댓글은 최대 500자까지 입력할 수 있다", "500자를 넘으면 입력이 막힌다", "비회원은 댓글을 쓸 수 없다 (정책)", "신고 사유: 욕설, 광고", "신고 사유: 기타 (직접 입력, 10자 이상)", "배송비 제외 금액이 3만원 이상이면 뱃지를 준다", "새싹: 하루 댓글 수 10개 / 가입 7일 이내", "일반: 하루 댓글 수 100개", "(제외)제외 범위: 알림 기능 (다음 분기)"];
  check("[붙여넣기] 서식을 걷어 내고 요구사항만 추출", got.join("|") === want.join("|"), got.filter((x) => !want.includes(x)).join(" / ") || `${got.length}개`);
  const qs = project.analysis.questions.map((q) => q.question).join("|");
  check("[붙여넣기] 미결 사항은 PM 문의로", qs.includes("탈퇴한 회원의 댓글") && qs.includes("협의 중"));
  check("[붙여넣기] 다음 줄에 적힌 동작을 기대 결과로", !qs.includes("500자") && project.tcs.some((t) => t.reqId === "REQ-001" && t.testData.includes("501자") && t.expected.includes("입력이 막힌다")));
}

const TRIP = `<style>.m ul{display:none}.m:hover ul{display:block}</style>
<nav class="m"><a href="#">내 여행</a><ul><li><a href="#c" onclick="document.querySelector('#msg').textContent='취소 내역'">취소 내역</a></li></ul></nav>
<ul><li><h3>제주 07:00</h3><button onclick="pick('제주 07:00')">예약</button></li><li><h3>제주 09:30</h3><button onclick="pick('제주 09:30')">예약</button></li></ul>
<p id="msg" role="status"></p><iframe title="주소 검색" src="/addr" width="300" height="80"></iframe><label>주소<input id="ad" readonly></label>
<script>function pick(n){document.querySelector('#msg').textContent=n}onmessage=e=>{document.querySelector('#ad').value=e.data}</script>`;

async function trickyScreen() {
  // ── 같은 버튼이 여러 줄인 목록, 내부 프레임, 마우스를 올려야 나오는 메뉴 ──
  const server = http.createServer((q, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(q.url === "/addr" ? "<label>도로명<input></label><button onclick=\"parent.postMessage(document.querySelector('input').value,'*')\">주소 선택</button>" : TRIP);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const p = await create({ domain: "booking", targetUrl: `http://127.0.0.1:${server.address().port}`, spec: "# 항공권\n1. 좌석은 최대 9명까지 예약할 수 있다.\n2. 출발 24시간 전까지 취소할 수 있다." });
    const { project } = await pipeline(p);
    await p.act("scanScreen", { path: "/" });
    const map = (await wait(p, (x) => ["done", "error"].includes(x.scan.status))).screenMap;
    check("[까다로운 화면] 줄·프레임을 구분해 읽음", ["row=제주 09:30 >> role=button:예약", "frame=주소 검색 >> label=도로명"].every((t) => map.includes(t)));
    const CASES = [
      ["목록에서 원하는 줄의 버튼", "PASS", "", [["click", "row=제주 09:30 >> role=button:예약"], ["expectText", "role=status", "제주 09:30"]]],
      ["내부 프레임에서 입력", "PASS", "", [["fill", "frame=주소 검색 >> label=도로명", "세종대로"], ["click", "frame=주소 검색 >> role=button:주소 선택"], ["expectValue", "label=주소", "세종대로"]]],
      ["마우스를 올려 메뉴 열기", "PASS", "", [["hover", "role=link:내 여행"], ["click", "role=link:취소 내역"], ["expectText", "role=status", "취소 내역"]]],
      ["여러 개면 줄 지정 안내", "BLOCKED", "row=제주 07:00 >>", [["click", "role=button:예약"]]],
      ["숨겨진 요소면 메뉴 안내", "BLOCKED", "숨겨져 있습니다", [["click", "role=link:취소 내역"]]],
    ];
    const tcs = project.tcs.slice(0, CASES.length);
    for (const [i, t] of tcs.entries()) await p.act("updateTc", { tcId: t.id, patch: { actions: [["goto", "/"], ...CASES[i][3]].map(([type, target, value]) => ({ type, target, value })) } });
    await p.act("startRun", { tcIds: tcs.map((t) => t.id) });
    const { results } = (await wait(p, (x) => ["done", "error"].includes(x.runs[0].status))).runs[0];
    for (const [i, [name, want, hint]] of CASES.entries()) {
      const r = results.find((x) => x.tcId === tcs[i].id);
      check(`[까다로운 화면] ${name}`, r?.status === want && r.message.includes(hint), `${r?.status} ${r?.message}`);
    }
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

async function apiSpec() {
  // ── API와 앱을 함께: 엔드포인트 표, 오류 코드, 성능 기준, 허용 값 목록 ──
  const p = await create({ domain: "iot", platforms: ["API", "iOS"], spec: '# 알림 API\n| Method | Path | 설명 |\n|---|---|---|\n| POST | /v1/alerts | 알림을 등록한다 |\n\n1. 필수 필드가 없으면 400과 "INVALID_PARAMETER" 코드를 반환한다.\n2. level은 INFO, WARN 중 하나여야 한다.\n3. 알림은 3초 이내에 앱 푸시로 발송한다.' });
  const { project } = await pipeline(p);
  const of = (id) => project.tcs.filter((t) => t.reqId === id);
  check("[API] 엔드포인트는 API에서만 확인", project.design.requirements[0].title === "POST /v1/alerts: 알림을 등록한다" && of("REQ-001").every((t) => t.platform === "API") && of("REQ-001").some((t) => t.depth3 === "필수 값 누락"));
  check("[API] 오류 코드는 문구가 아니라 응답으로", of("REQ-002").length === 1 && /400과/.test(of("REQ-002")[0].expected) && !/문구/.test(of("REQ-002")[0].expected) && of("REQ-002")[0].type === "예외");
  check("[API] 허용 목록에 없는 값", of("REQ-003").some((t) => t.depth3 === "목록에 없는 값"));
  check("[API] 성능 기준은 시간을 재서 확인", of("REQ-004").every((t) => t.type !== "경계값") && of("REQ-004").some((t) => t.expected.startsWith("10번 모두 3초 이내")));
}

/** 워드 파일(.docx)을 흉내 낸 압축 파일 하나를 만든다 */
function zip(files) {
  const parts = [];
  const central = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text);
    const data = deflateRawSync(raw);
    const n = Buffer.from(name);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, data);
    central.push(c, n);
    at += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

async function files() {
  // ── 기획서 파일 불러오기: 워드, 메모장(CP949), 읽을 수 없는 형식 ──
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const p = (t, pr = "", rpr = "") => `<w:p><w:pPr>${pr}</w:pPr><w:r><w:rPr>${rpr}</w:rPr><w:t>${t}</w:t></w:r></w:p>`;
  const li = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>';
  const row = (...c) => `<w:tr>${c.map((x) => `<w:tc>${p(x)}</w:tc>`).join("")}</w:tr>`;
  const word = zip({
    "word/styles.xml": `<w:styles ${W}><w:style w:styleId="1"><w:name w:val="heading 1"/></w:style></w:styles>`,
    "word/document.xml": `<w:document ${W}><w:body>${p("과제 제출", '<w:pStyle w:val="1"/>')}${p("파일은 최대 3개까지 첨부한다", li)}${p("지운 기능을 제공한다", li, "<w:strike/>")}<w:tbl>${row("등급", "점수")}${row("우수", "90점 이상")}</w:tbl></w:body></w:document>`,
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on("dialog", (d) => d.accept());
    await page.goto(`${HUB}/projects/new`, { waitUntil: "networkidle" });
    const load = async (name, buffer) => {
      await page.getByLabel("기획서 파일").setInputFiles({ name, mimeType: "application/octet-stream", buffer });
      await page.waitForTimeout(700);
      return page.locator("textarea").first().inputValue();
    };
    const got = await load("제출 기획.docx", word);
    check("[파일] 워드의 제목·목록·표를 읽고 지운 글은 제외", got === "# 과제 제출\n- 파일은 최대 3개까지 첨부한다\n| 등급 | 점수 |\n|---|---|\n| 우수 | 90점 이상 |", JSON.stringify(got).slice(0, 120));
    check("[파일] 과제 이름은 파일 이름으로", (await page.getByPlaceholder("예: 회원가입").inputValue()) === "제출 기획");
    const memo = await load("a.txt", Buffer.from([0xc3, 0xe2, 0xbc, 0xae]));
    check("[파일] 메모장 한글(CP949)이 깨지지 않음", memo === "출석", memo);
    const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const c = (r, t) => `<c r="${r}" t="inlineStr"><is><t>${t}</t></is></c>`;
    const excel = zip({
      "xl/workbook.xml": `<workbook ${S}><sheets><sheet name="요구" sheetId="1" r:id="r1"/><sheet name="숨김" sheetId="2" state="hidden" r:id="r2"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Target="worksheets/sheet2.xml"/></Relationships>',
      "xl/styles.xml": `<styleSheet ${S}><fonts><font/></fonts><cellXfs><xf numFmtId="0" fontId="0"/><xf numFmtId="9" fontId="0"/></cellXfs></styleSheet>`,
      "xl/worksheets/sheet1.xml": `<worksheet ${S}><sheetData><row>${c("A1", "구분")}${c("B1", "요구사항")}${c("C1", "담당자")}${c("D1", "기준")}</row><row>${c("A2", "결제")}${c("B2", "좌석은 1개 이상 100개 이하로 구매한다")}${c("C2", "홍길동")}</row><row>${c("B3", "한도에 가까우면 알림을 보낸다")}<c r="D3" s="1"><v>0.9</v></c></row></sheetData><mergeCells><mergeCell ref="A2:A3"/></mergeCells></worksheet>`,
      "xl/worksheets/sheet2.xml": `<worksheet ${S}><sheetData><row>${c("A1", "숨긴 내용")}</row></sheetData></worksheet>`,
    });
    const table = await load("요구.xlsx", excel);
    check("[파일] 엑셀의 병합 칸·백분율을 읽고 숨긴 시트는 제외", table.includes("| 결제 | 한도에 가까우면 알림을 보낸다 |  | 90% |") && !table.includes("숨긴"), JSON.stringify(table).slice(-90));
    const fromTable = await create({ domain: "saas", spec: table });
    const made = await pipeline(fromTable);
    const titles = made.project.design.requirements.map((r) => r.description);
    check("[파일] 표에서 요구사항만 뽑고 담당자는 제외", titles.length === 2 && titles.some((t) => t.includes("좌석은 1개 이상")) && !titles.join().includes("홍길동"), titles.join(" / "));

    // 스마트팜: 병합한 칸이 있는 워드 표, 시각·단위가 서식에만 있는 엑셀 표
    const cell = (t, pr = "") => `<w:tc><w:tcPr>${pr}</w:tcPr>${p(t)}</w:tc>`;
    const tr = (...x) => `<w:tr>${x.join("")}</w:tr>`;
    const farm = await load("온실.docx", zip({ "word/document.xml": `<w:document ${W}><w:body><w:tbl>${tr(cell("구분"), cell("항목"), cell("규칙"))}${tr(cell("온도", '<w:vMerge w:val="restart"/>'), cell("낮"), cell("28℃ 이상이면 천창을 연다"))}${tr(cell("", "<w:vMerge/>"), cell("밤"), cell("90% 초과 시 환기팬을 켠다"))}${tr(cell("관수", '<w:gridSpan w:val="2"/>'), cell("하루 최대 6회까지 물을 준다"))}</w:tbl></w:body></w:document>` }));
    check("[파일] 워드의 병합한 칸이 밀리지 않음", farm.includes("| 온도 | 밤 | 90% 초과 시 환기팬을 켠다 |") && farm.includes("| 관수 |  | 하루 최대 6회까지 물을 준다 |"), JSON.stringify(farm).slice(-90));
    const num = (r, st, v) => `<c r="${r}" s="${st}"><v>${v}</v></c>`;
    const crops = await load("작물.xlsx", zip({
      "xl/workbook.xml": `<workbook ${S}><sheets><sheet name="작물" sheetId="1" r:id="r1"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/styles.xml": `<styleSheet ${S}><numFmts><numFmt numFmtId="170" formatCode="0&quot;℃&quot;"/><numFmt numFmtId="171" formatCode="#,##0&quot;원&quot;"/><numFmt numFmtId="172" formatCode="yyyy-mm-dd hh:mm"/></numFmts><fonts><font/></fonts><cellXfs><xf numFmtId="0"/><xf numFmtId="170"/><xf numFmtId="171"/><xf numFmtId="20"/><xf numFmtId="172"/></cellXfs></styleSheet>`,
      "xl/worksheets/sheet1.xml": `<worksheet ${S}><sheetData><row>${["작물", "최저 온도", "최고 온도", "관수 시작", "관수 종료", "이용료", "메모", "적용"].map((t, i) => c(`${"ABCDEFGH"[i]}1`, t)).join("")}</row><row>${c("A2", "토마토")}${num("B2", 1, 15)}${num("C2", 1, 28)}${num("D2", 3, 0.25)}${num("E2", 3, 0.75)}${num("F2", 2, 12000)}${num("G2", 0, 0.30000000000000004)}${num("H2", 4, 45000.25)}</row></sheetData></worksheet>`,
    }));
    check("[파일] 엑셀의 시각·단위·자릿점을 보이는 대로 읽음", crops.includes("| 토마토 | 15℃ | 28℃ | 06:00 | 18:00 | 12,000원 | 0.3 | 2023-03-15 06:00 |"), JSON.stringify(crops).slice(-90));
    const green = (await pipeline(await create({ domain: "manufacturing", targetUrl: "", platforms: ["기기"], spec: `${crops}\n\n| 창고 | 최대 습도(%) | 규칙 |\n|---|---|---|\n| 1동 | 70 | 90% 초과 시 환기팬을 켠다 |` }))).project;
    const saw = green.tcs.map((t) => t.testData);
    check("[파일] 표의 최저·최고, 시작·종료도 경계값으로", ["14℃", "29℃", "05:59", "18:01", "71%"].every((v) => saw.includes(v)), saw.join());
    check("[파일] '초과 시'는 금지가 아니라 조건", green.tcs.some((t) => t.testData === "90%" && t.expected.includes("다음이 일어나지 않는다")));

    // PM이 엑셀에서 답을 채워 보낸 문의표
    const q = made.project.analysis.questions[0];
    await page.goto(`${HUB}/projects/${fromTable.id}#analysis`, { waitUntil: "networkidle" });
    const quote = (s) => `"${s.replace(/"/g, '""')}"`;
    await page.getByLabel("답변 파일").setInputFiles({ name: "답변.csv", mimeType: "text/csv", buffer: Buffer.from(`\uFEFFID,문의,답변\r\nQ-99,${quote(q.question)},"3회까지, 이후 잠금"\r\nQ-98,없는 문의,버림\r\n`) });
    let after = [];
    for (let i = 0; i < 40 && !after.some((x) => x.answer); i++) {
      await page.waitForTimeout(250);
      after = (await api(`/api/projects/${fromTable.id}`)).project.analysis.questions;
    }
    check("[문의] 답을 채운 파일을 한 번에 반영", after.find((x) => x.id === q.id).answer === "3회까지, 이후 잠금" && after.filter((x) => x.answer).length === 1);
    const tcCsv = await (await fetch(`${HUB}/api/projects/${fromTable.id}/export?type=tc-csv`)).text();
    check("[내보내기] TC 파일에 최근 결과 열", tcCsv.split("\r\n")[0].endsWith("최근 결과,실행 메모,생성 차수") && tcCsv.includes("미실행"));
    await page.goto(`${HUB}/projects/new`, { waitUntil: "networkidle" });
    // ── 파워포인트: 순서·숨김·취소선·합친 칸·화면에 적힌 글 ──
    const A = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const ap = (t, rpr = "") => `<a:p><a:r><a:rPr ${rpr}/><a:t>${t}</a:t></a:r></a:p>`;
    const sp = (body, ph = "", y = 0) => `<p:sp><p:nvSpPr><p:nvPr>${ph && `<p:ph ${ph}/>`}</p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="${y}"/></a:xfrm></p:spPr><p:txBody>${body}</p:txBody></p:sp>`;
    const slide = (shapes, more = "") => `<p:sld ${A} ${more}><p:cSld><p:spTree>${shapes}</p:spTree></p:cSld></p:sld>`;
    const tc = (t, more = "") => `<a:tc ${more}><a:txBody>${ap(t)}</a:txBody></a:tc>`;
    const deck = zip({
      "ppt/presentation.xml": `<p:presentation ${A}><p:sldIdLst><p:sldId id="1" r:id="b"/><p:sldId id="2" r:id="a"/><p:sldId id="3" r:id="c"/></p:sldIdLst></p:presentation>`,
      "ppt/_rels/presentation.xml.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="a" Target="slides/slide1.xml"/><Relationship Id="b" Target="slides/slide2.xml"/><Relationship Id="c" Target="slides/slide3.xml"/></Relationships>',
      "ppt/slides/slide1.xml": slide(sp(ap("아래에 있는 규칙을 적용한다."), "", 9000000) + sp(ap("결제하기"), "", 100) + sp(ap("①"), "", 200) + sp(ap("결제"), 'type="title"') + `<p:graphicFrame><p:xfrm><a:off x="0" y="1000000"/></p:xfrm><a:graphic><a:graphicData><a:tbl><a:tr>${tc("구분")}${tc("설명")}</a:tr><a:tr>${tc("요금", 'rowSpan="2"')}${tc("30분당 1,000원")}</a:tr><a:tr>${tc("", 'vMerge="1"')}${tc("하루 최대 20,000원")}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`),
      "ppt/slides/slide2.xml": slide(sp(ap("주차 예약"), 'type="title"') + sp(ap("차량은 2대까지 등록한다.") + ap("지운 규칙을 적용한다.", 'strike="sngStrike"'), 'idx="1"') + sp(ap("7"), 'type="sldNum"')),
      "ppt/slides/slide3.xml": slide(sp(ap("숨긴 규칙을 적용한다."), 'idx="1"'), 'show="0"'),
    });
    await page.goto(`${HUB}/projects/new`, { waitUntil: "networkidle" });
    const ppt = await load("주차장.pptx", deck);
    check("[파워포인트] 슬라이드 순서대로 제목·설명·표를 읽고, 숨김·취소선·쪽 번호는 뺀다", ppt === "# 주차 예약\n- 차량은 2대까지 등록한다.\n\n## 결제\n| 구분 | 설명 |\n|---|---|\n| 요금 | 30분당 1,000원 |\n| 요금 | 하루 최대 20,000원 |\n\n- 아래에 있는 규칙을 적용한다.\n### 화면\n결제하기", JSON.stringify(ppt));
    await load("옛날.ppt", Buffer.from("x"));
    check("[파워포인트] 옛 형식은 저장할 형식을 알려 준다", (await page.locator(".callout.err").allInnerTexts()).join().includes("파워포인트(.pptx)로 저장"));
    await load("기획.hwp", Buffer.from("x"));
    check("[파일] 읽을 수 없는 형식은 방법을 안내", (await page.locator(".callout.err").allInnerTexts()).join() .includes("(.hwpx)로 저장"));
  } finally {
    await browser.close();
  }
}

async function policies() {
  // ── 팀 정책과 기획서 대조: 충돌, 갭, 답변 반영, 좁은 창 ──
  const p = await create({
    domain: "custom", domainName: "부동산 중개", riskWords: "계약금",
    spec: "# 매물 예약\n1. 매물 방문 예약은 하루 최대 3건까지 할 수 있다.\n2. 쿠폰 환불은 7일 이내에 신청한다.\n3. 집주인 연락처는 예약이 확정된 뒤에 노출한다.\n4. 계약금을 낸다.",
    policy: "- [P-01] 방문 예약은 하루 최대 5건까지 허용한다\n- [P-02] 쿠폰은 30일 이내에 쓴다\n- [P-03] 미성년자는 계약할 수 없다\n- [P-04] 집주인 연락처는 예약 확정 전에는 마스킹한다\n- [P-05] 사무실 냉방은 26도 이상으로 한다",
  });
  const qs = (await p.act("analyze")).project.analysis.questions;
  const clash = qs.filter((q) => q.category === "정책 충돌");
  check("[정책] 기획서와 값이 다르면 P0로 묻고, 주제가 다르면 묻지 않음", clash.length === 1 && clash[0].priority === "P0" && clash[0].reqRef === "REQ-001" && clash[0].question.includes("최대 5건"), clash.map((q) => q.question).join(" / "));
  const find = (s) => qs.find((q) => q.question.includes(s));
  check("[정책] 정책에 답이 있으면 규칙을 다시 묻지 않음", !!find("[P-04]") && !find("마스킹 규칙은") && !find("[P-05]"));
  await p.act("answerQuestions", { answers: [{ qid: clash[0].id, answer: "기획서가 오타입니다. 5건이 맞아요" }, { qid: find("[P-03]").id, answer: "네, 단 보호자 동의가 있으면 가능합니다" }, { qid: find("[P-04]").id, answer: "적용하지 않습니다" }] });
  const { project } = await pipeline(p);
  const reqs = project.design.requirements.map((r) => r.description);
  check("[정책] 충돌 답변대로 경계값이 바뀜", project.tcs.some((t) => t.reqId === "REQ-001" && t.testData === "6건") && !reqs.join().includes("3건"));
  check("[정책] '네'는 요구사항이 되고 '적용 안 함'은 빠짐", reqs.includes("미성년자는 계약할 수 없다") && reqs.includes("정책 P-03의 예외: 보호자 동의가 있으면 가능합니다") && !reqs.some((r) => r.includes("마스킹")), reqs.slice(4).join(" / "));
  check("[정책] 때가 정해진 노출은 그 전 상태도 확인", project.tcs.some((t) => t.reqId === "REQ-003" && t.testData === "예약이 확정되기 전 상태"));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    const wide = [];
    for (let i = 0; i < 4; i++) {
      await page.locator(".step").nth(i).click();
      await page.waitForTimeout(300);
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) wide.push(i);
    }
    check("[좁은 창] 단계 화면이 옆으로 넘치지 않음", !wide.length, wide.join());
  } finally {
    await browser.close();
  }
}

async function troubles() {
  // ── 실행이 순탄하지 않을 때: 죽은 서버, 중단, 늦게 온 결과 ──
  const p = await create({ sample: "coupon" });
  const { project } = await pipeline(p);
  await p.act("updateSettings", { fields: { targetUrl: "http://localhost:3999/" } });
  await p.act("startRun");
  const dead = (await wait(p, (x) => ["done", "error"].includes(x.runs[0].status))).runs[0];
  check("[실행] 대상 서버가 죽어 있으면 TC를 돌리지 않고 이유를 알림", dead.status === "error" && dead.error.includes("서버가 꺼져 있거나") && !dead.results.length, dead.error);
  await p.act("updateSettings", { fields: { targetUrl: HUB } });
  const run = (await p.act("startRun")).project.runs[0];
  const stopped = (await p.act("cancelRun", { runId: run.id })).project.runs[0];
  const late = await api(`/api/worker/runs/${run.id}/result`, { projectId: p.id, result: { tcId: project.tcs[0].id, status: "PASS", message: "", logs: [], durationMs: 1, mode: "actions" } });
  await api(`/api/worker/runs/${run.id}/complete`, { projectId: p.id });
  const after = (await p.get()).project.runs[0];
  check("[실행] 중단하면 늦게 온 결과를 받지 않음", stopped.status === "canceled" && late.cancel && after.status === "canceled" && after.results.length === stopped.results.length);
  check("[실행] 끝난 실행은 다시 중단할 수 없음", /이미 끝난/.test(await refused(() => p.act("cancelRun", { runId: run.id }))));
  await p.act("startRun", { tcIds: ["TC-001"] });
  check("[실행] 중단한 뒤 다시 실행", (await wait(p, (x) => ["done", "error"].includes(x.runs[0].status))).runs[0].results[0]?.status === "PASS");
}

async function game() {
  // ── 게임: 확률, 보장, 1회 제한, 결함 제목 ──
  const p = await create({ domain: "game", platforms: ["Android"], spec: "# 이벤트\n1. SSR 확률은 1.5%이다.\n2. 10회 뽑기에는 SR 등급이 1개 이상 나온다.\n3. 같은 계정은 보상을 한 번만 받을 수 있다.\n4. 7일 연속 출석하면 다이아 300개를 지급한다." });
  const { design, project } = await pipeline(p);
  const of = (id) => project.tcs.filter((t) => t.reqId === id);
  check("[게임] 확률은 집계로 확인", design.gate.score === 100 && of("REQ-001").some((t) => t.type === "예외") && of("REQ-001")[0].expected.includes("1.5%는 114~186회"), of("REQ-001")[0].expected);
  check("[게임] 보장된 결과는 반복해서 확인", of("REQ-002").every((t) => t.type !== "경계값") && of("REQ-002")[0].expected.startsWith("100번 모두 1개 이상"));
  check("[게임] 한 번만 되는 일은 두 번째 시도로, 연속은 끊긴 기록으로", of("REQ-003").some((t) => t.depth3 === "두 번째 시도") && of("REQ-004").some((t) => t.depth3 === "중간에 끊김"));
  const run = (await p.act("startManualRun", {})).project.runs[0];
  await p.act("recordManual", { runId: run.id, tcId: of("REQ-003")[0].id, status: "FAIL", message: "재설치하면 또 받아짐" });
  const { defects } = (await p.act("finishManualRun", { runId: run.id })).project;
  check("[게임] 결함 제목에 QA가 본 내용", defects[0]?.title.endsWith(": 재설치하면 또 받아짐"), defects[0]?.title);
}

async function taxi() {
  // ── 모빌리티: 할인 상한, 구간 요금, 심야 할증, 주기, 상태 순서 ──
  const p = await create({ platforms: ["iOS"], spec: "# 택시 호출\n1. 기본요금은 1.6km까지 4,800원이고, 이후 131m마다 100원씩 올라간다.\n2. 심야(22시~익일 4시)에는 요금이 20% 할증된다.\n3. 쿠폰은 요금의 30%를 할인하며 최대 5,000원까지 할인한다.\n4. 기사 위치는 5초마다 갱신된다.\n5. 호출 상태는 대기 → 배차 → 탑승 → 완료 순서로 바뀐다.\n6. 탑승 인원은 최대 4명이며, 5명 이상이면 대형 택시를 안내한다." });
  const { design, project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const at = (n, data) => of(n).find((t) => t.testData === data)?.expected ?? "없음";
  check("[택시] 할인 상한은 거부가 아니라 상한만큼", design.gate.score === 100 && at(3, "요금 16,600원").startsWith("할인액이 4,980원") && at(3, "요금 16,700원").startsWith("할인액이 5,000원"), at(3, "요금 16,700원"));
  check("[택시] 한도를 넘은 뒤의 규칙을 기대 결과로", at(1, "1,600m").startsWith("4,800원이다") && at(1, "1,731m").startsWith("4,900원이다") && at(1, "1,862m").startsWith("5,000원이다") && at(6, "5명").includes("대형 택시"), at(6, "5명"));
  check("[택시] 심야 밖에서는 할증되지 않음", at(2, "21:59").includes("일어나지 않는다") && at(2, "22:00").startsWith("조건에 해당") && at(2, "04:01").includes("일어나지 않는다"), at(2, "21:59"));
  check("[택시] 주기는 간격으로, 상태는 순서로 확인", of(4)[0].depth3 === "간격 측정" && of(5).map((t) => t.depth3).join() === "순서대로 진행,순서를 건너뛰거나 되돌리기");
  const asked = project.analysis.questions.filter((q) => q.category === "경계값").map((q) => q.reqRef);
  check("[택시] 정해진 것은 묻지 않고 단위 미만만 질문", asked.join() === "REQ-001", asked.join());
}

async function defectEdits() {
  // ── 결함: 저장하지 않은 수정을 지키기 ──
  const p = await create({ platforms: ["iOS"], spec: "# 알림\n1. 알림을 끄면 배지가 사라진다." });
  const { project } = await pipeline(p);
  const run = (await p.act("startManualRun", {})).project.runs[0];
  await p.act("recordManual", { runId: run.id, tcId: project.tcs[0].id, status: "FAIL", message: "배지가 남음" });
  await p.act("finishManualRun", { runId: run.id });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
    let asked = "";
    page.on("dialog", (d) => { asked = d.message(); d.dismiss(); });
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(5).click();
    const title = page.locator("input.grow").first();
    await title.fill("고친 제목");
    await page.locator(".step").nth(3).click();
    check("[결함] 저장하지 않고 옮기면 묻고 내용을 지킴", asked.includes("저장하지 않은") && (await title.inputValue()) === "고친 제목", asked);
    await page.getByRole("button", { name: "해결로 닫기" }).click();
    await page.getByText("해결로 닫았습니다").waitFor();
    const d = (await p.get()).project.defects[0];
    check("[결함] 닫을 때 고친 내용도 저장", d.title === "고친 제목" && d.status === "resolved", d.title);
    asked = "";
    await page.locator(".step").nth(3).click();
    check("[결함] 저장한 뒤에는 묻지 않음", asked === "");
  } finally {
    await browser.close();
  }
}

async function ott() {
  // ── OTT 구독: 등급별 한도, 예약 알림, 만료, 청소년 제한, 그리고 숫자만 바뀐 개정 ──
  const spec = "# OTT\n1. 동시 시청은 스탠다드 2대, 프리미엄 4대까지 가능하다.\n2. 결제일 3일 전에 결제 예정 알림을 보낸다.\n3. 재생을 시작하면 48시간 후 만료된다.\n4. 19세 미만 프로필에는 청소년 관람불가 콘텐츠를 노출하지 않는다.\n5. 프로필은 계정당 최대 5개까지 만들 수 있다.\n6. 14세 미만은 가입할 수 없다.";
  const p = await create({ platforms: ["Android"], spec });
  let v = (await pipeline(p)).project;
  const of = (n) => v.tcs.filter((t) => t.reqId === `REQ-00${n}` && t.status !== "deleted");
  const at = (n, data) => of(n).find((t) => t.testData === data)?.expected ?? "없음";
  check("[OTT] 나열한 등급마다 한도 확인", at(1, "스탠다드 2대").startsWith("허용") && at(1, "스탠다드 3대").startsWith("조건") && at(1, "프리미엄 4대").startsWith("허용"), of(1).map((t) => t.testData).join());
  check("[OTT] 예약 알림은 보내는 시점과 취소된 대상으로", of(2).map((t) => t.depth3).join() === "보내는 시점 확인,보낼 이유가 없어진 대상");
  check("[OTT] 정해진 시간 뒤 만료", at(3, "47시간").includes("일어나지 않는다") && at(3, "48시간").startsWith("조건에 해당"), of(3).map((t) => t.testData).join());
  check("[OTT] 막는 규칙은 조건 밖에서 제한 없음", at(4, "18세").startsWith("조건에 해당") && at(4, "19세").includes("제한을 받지 않는다") && at(6, "13세").startsWith("조건에 해당") && at(6, "14세").includes("제한을 받지 않는다") && !v.analysis.questions.some((q) => q.reqRef === "REQ-004"), at(4, "19세"));
  const q = v.analysis.questions.find((x) => x.reqRef === "REQ-005");
  await p.act("answerQuestion", { qid: q.id, answer: "추가 버튼을 숨긴다" });
  await p.act("updateTc", { tcId: of(5)[0].id, patch: { note: "기존 회원은 예외인지 확인" } });
  await p.act("reviseSpec", { spec: spec.replace("최대 5개", "최대 6개"), policy: "" });
  await p.act("design");
  v = (await p.act("generateTcs", { force: true })).project;
  check("[OTT] 비고에 적은 메모도 보관", v.tcs.some((t) => t.status === "deleted" && t.note.includes("기존 회원은 예외인지 확인")));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
    await page.goto(`${HUB}/projects/${p.id}#analysis`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /숫자만 바뀐 Q-\d+에 쓰기/ }).click();
    await page.getByText("다시 확인할 이전 답변").waitFor({ state: "detached" });
    const a = (await p.get()).project.analysis;
    check("[OTT] 숫자만 바뀐 문의에 이전 답변 옮기기", a.questions.find((x) => x.reqRef === "REQ-005").answer === "추가 버튼을 숨긴다" && !a.parkedAnswers.length);
  } finally {
    await browser.close();
  }
}

async function leave() {
  // ── 인사: 숫자 없이 말로 적힌 기준, 그리고 과제가 쌓인 첫 화면 ──
  const p = await create({ name: "점검용 연차 신청", spec: "# 연차\n1. 반차는 0.5일, 반반차는 0.25일을 차감한다.\n2. 승인된 연차는 시작일 전날까지 취소할 수 있다.\n3. 잔여 연차보다 많이 신청하면 \"잔여 연차가 부족합니다\" 문구를 노출한다.\n4. 이미 신청한 날짜와 겹치면 신청할 수 없다.\n5. 미사용 연차는 매년 12월 31일에 소멸한다.\n6. 주말과 공휴일은 연차 일수에서 제외한다." });
  const { design, project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  check("[연차] 항목마다 값 확인", design.gate.score === 100 && of(1).map((t) => t.testData + t.expected.slice(0, 5)).join() === "반차0.5일을,반반차0.25일", of(1).map((t) => t.expected).join(" / "));
  check("[연차] 전날까지와 당일", of(2).map((t) => t.testData + t.expected.slice(0, 2)).join() === "시작일 전날 23:59허용,시작일 당일 00:00허용" && of(2)[1].expected.startsWith("허용되지 않고"), of(2).map((t) => t.testData).join());
  check("[연차] 상대 기준은 같은 값까지", of(3).map((t) => (t.expected.includes("노출된다") ? "○" : "×")).join("") === "××○" && of(3)[1].testData === "잔여 연차와 같은 값", of(3).map((t) => t.testData).join());
  check("[연차] 겹침과 맞닿음", of(4).map((t) => (t.expected.startsWith("막히고") ? "○" : "×")).join("") === "○○×");
  check("[연차] 매년 정해진 날의 전날·당일·다음 날", of(5).map((t) => t.testData).join() === "12월 30일,12월 31일,1월 1일", of(5).map((t) => t.testData).join());
  const extra = [];
  for (let i = 0; i < 5; i++) extra.push(await create({ name: `점검용 목록 ${i}`, spec: "# 목록\n1. 제목을 보여 준다." }));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    let broken = true;
    await page.route("**/api/projects", (r) => (broken ? r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"점검용 오류"}' }) : r.continue()));
    await page.goto(HUB, { waitUntil: "networkidle" });
    check("[첫 화면] 불러오기 실패를 빈 목록으로 보이지 않음", (await page.getByText("불러오지 못했습니다").isVisible()) && !(await page.getByText("아직 과제가 없습니다").count()));
    broken = false;
    await page.getByRole("button", { name: "다시 시도" }).click();
    await page.getByLabel("과제 검색").fill("점검용 연차");
    const names = await page.locator("tbody tr a").allInnerTexts();
    check("[첫 화면] 이름으로 찾고 링크로 열기", names.join() === "점검용 연차 신청" && (await page.locator("tbody tr a").getAttribute("href")) === `/projects/${p.id}`, names.join());
    await page.locator("tbody tr a").press("Enter");
    await page.waitForURL(`**/projects/${p.id}`);
  } finally {
    await browser.close();
  }
}

async function warehouse() {
  // ── 물류: 두 조건이 섞인 문장, 이름으로 적힌 한도, 끊김, 중복 스캔, 파일 이름 ──
  const p = await create({ name: "점검 창고: 입고/출고 <v1>", platforms: ["Android"], spec: "# 창고\n1. 바코드는 13자리 숫자이며 등록되지 않은 상품이면 \"미등록 상품입니다\" 문구를 노출한다.\n2. 유통기한이 30일 미만으로 남은 상품은 입고할 수 없다.\n3. 출고는 유통기한이 빠른 상품부터 한다.\n4. 출고 수량은 현재 재고를 초과할 수 없다.\n5. 안전 재고 이하로 떨어지면 담당자에게 알림을 보낸다.\n6. 냉장 구역 온도는 2~8℃를 유지하고 10분 이상 벗어나면 경보를 울린다.\n7. 한 팔레트에는 최대 40박스까지 적재한다.\n8. 네트워크가 끊겨도 스캔 기록을 저장하고 다시 연결되면 전송한다.\n9. 같은 바코드를 3초 안에 다시 스캔하면 한 번만 처리한다." });
  const { design, project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const at = (n, data) => of(n).find((t) => t.testData === data)?.expected ?? "없음";
  check("[창고] 문구는 그 상황에만, 자릿수는 따로", design.gate.score === 100 && at(1, "13자리").startsWith("허용") && at(1, "12자리").startsWith("조건") && of(1).some((t) => t.testData.includes("등록되지 않은") && t.expected.includes("미등록 상품입니다")), at(1, "13자리"));
  check("[창고] '미만으로 남은 상품은 …할 수 없다'", at(2, "29일").startsWith("조건에 해당") && at(2, "30일").includes("제한을 받지 않는다"));
  check("[창고] 이름으로 적힌 한도", of(4).map((t) => (t.expected.startsWith("막히고") ? "○" : "×")).join("") === "××○" && of(5).map((t) => (t.expected.startsWith("조건에 해당") ? "○" : "×")).join("") === "○○×", of(4).map((t) => t.testData).join());
  check("[창고] 유지 구간을 벗어나면 정해진 동작", at(6, "9℃").includes("경보를 울린다") && at(6, "9℃").startsWith("다음 규칙") && at(6, "8℃").startsWith("허용") && at(6, "10분").startsWith("조건에 해당"), at(6, "9℃"));
  check("[창고] 박스를 박(숙박)으로 읽지 않음", at(7, "41박스") !== "없음", of(7).map((t) => t.testData).join());
  check("[창고] 순서·끊김·중복 스캔", of(3)[0].depth3 === "순서 확인" && of(8)[0].depth3 === "끊긴 동안의 기록" && at(9, "4초").startsWith("두 번 모두"), at(9, "4초"));
  const res = await fetch(`${HUB}/api/projects/${p.id}/export?type=tc-csv`);
  const name = decodeURIComponent(res.headers.get("content-disposition").split("''")[1]);
  check("[내보내기] 파일 이름에 못 쓰는 글자 바꾸기", !/[\\/:*?"<>|]/.test(name), name);
}

async function queue() {
  // ── 여러 과제의 실행: 요청한 순서대로 ──
  const spec = "# 순서\n1. 제목을 보여 준다.";
  const [older, newer] = [await create({ spec, targetUrl: HUB }), await create({ spec, targetUrl: HUB })];
  for (const p of [older, newer]) {
    const { project } = await pipeline(p);
    await p.act("updateTc", { tcId: project.tcs[0].id, patch: { actions: [{ type: "goto", target: "/" }, { type: "expectVisible", target: "css=h1" }] } });
  }
  await newer.act("startRun");
  await new Promise((r) => setTimeout(r, 20));
  const { project: q, env } = await older.act("startRun");
  check("[대기열] 앞에 있는 실행 수를 알려 줌", q.runs[0].status !== "queued" || env.ahead >= 1, `앞에 ${env.ahead}건`);
  const done = (x) => ["done", "error"].includes(x.runs[0].status);
  const [a, b] = [await wait(newer, done), await wait(older, done)];
  check("[대기열] 나중에 만든 과제라도 먼저 요청했으면 먼저 실행", a.runs[0].startedAt <= b.runs[0].startedAt);
}

async function restaurant() {
  // ── 식당 예약: 오늘부터, 30분 단위, 이후 규칙, 1인당, 요일, 대체 수단, 금지 글자 ──
  const p = await create({ spec: "# 식당 예약\n1. 예약은 오늘부터 30일 이내 날짜만 선택할 수 있다.\n2. 예약 시간은 11:30부터 20:30까지 30분 단위로 선택한다.\n3. 인원은 2명에서 8명까지이며 9명 이상은 전화로 문의하도록 안내한다.\n4. 예약금은 1인당 10,000원이다.\n5. 방문 24시간 전까지 취소하면 예약금을 전액 환불하고, 이후에는 50%만 환불한다.\n6. 휴무일인 매주 월요일에는 예약할 수 없다.\n7. 예약이 확정되면 알림톡을 보내고, 실패하면 문자로 다시 보낸다.\n8. 요청 사항은 100자까지 입력할 수 있고 이모지는 사용할 수 없다." });
  const { design, project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const at = (n, data) => of(n).find((t) => t.testData === data)?.expected ?? "없음";
  check("[식당] 지난 날짜와 시간 단위", design.gate.score === 100 && at(1, "어제").startsWith("조건") && at(1, "오늘").startsWith("허용") && at(2, "11:45").startsWith("고를 수 없") && at(2, "12:00").startsWith("허용"), of(2).map((t) => t.testData).join());
  check("[식당] 인원 구간을 깨끗하게 읽기", of(3).map((t) => t.testData).join() === "1명,2명,3명,7명,8명,9명,10명" && at(3, "9명").includes("전화로 문의"), of(3).map((t) => t.testData).join());
  check("[식당] 1인당 금액과 기한 뒤의 규칙", at(4, "3인").startsWith("30,000원") && at(5, "23시간 전").includes("50%만 환불"), at(5, "23시간 전"));
  check("[식당] 휴무 요일·대체 수단·금지 글자", at(6, "월요일").startsWith("막히고") && at(6, "화요일").includes("제한을 받지 않고") && of(7).some((t) => t.expected.startsWith("실패하면 문자로")) && of(8).some((t) => t.testData === "이모지 포함 값"));
}

async function market() {
  // ── 중고거래 채팅, 세 플랫폼: 문구가 나오지 않아야 할 때, 켬·끔, 플랫폼별 수동 실행 ──
  const p = await create({ platforms: ["Web", "iOS", "Android"], targetUrl: "", spec: "# 중고거래 채팅\n1. 계좌번호나 전화번호를 보내면 \"사기 피해에 주의하세요\" 경고를 노출한다.\n2. 알림을 끈 채팅방은 푸시를 보내지 않는다.\n3. 이메일 형식이 잘못되면 \"형식을 확인하세요\" 문구를 노출한다." });
  const { design, project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}` && t.platform === "iOS");
  check("[중고거래] 문구가 나오지 않아야 할 때도 확인", design.gate.score === 100 && of(1).length === 2 && of(1)[1].expected.includes("노출되지 않고"), of(1).map((t) => t.testData).join(" / "));
  check("[중고거래] 켬·끔 둘 다, 오류 문구는 그대로 예외로", of(2).map((t) => t.testData).join() === "알림을 끈 채팅방,알림을 켠 채팅방" && of(3).length === 1 && of(3)[0].type === "예외", of(3).map((t) => t.type).join());
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(4).click();
    check("[수동 화면] 대상 URL이 없으면 자동 실행을 누를 수 없음", await page.getByRole("button", { name: /자동 실행$/ }).isDisabled());
    await page.getByRole("button", { name: /수동 실행$/ }).click();
    await page.getByRole("button", { name: /^iOS 0\// }).click();
    const rows = page.locator("tr.clickable");
    const all = await rows.allInnerTexts();
    const title = () => page.locator(".panel h3").first().innerText();
    const note = page.getByRole("textbox", { name: /실제 결과/ });
    const first = await title();
    await note.fill("푸시가 울림");
    await rows.nth(1).click();
    const empty = await note.inputValue();
    await rows.nth(0).click();
    check("[수동 화면] 플랫폼 하나만 보고, 적던 내용은 TC마다 유지", all.length === 5 && all.every((t) => t.includes("iOS")) && empty === "" && (await note.inputValue()) === "푸시가 울림", `${all.length}줄`);
    await page.getByRole("button", { name: "FAIL", exact: true }).click();
    await page.getByRole("button", { name: /^iOS 1\// }).waitFor({ timeout: 60000 });
    const next = await title();
    check("[수동 화면] 기록하면 같은 플랫폼의 다음 TC로", next !== first && (await rows.nth(1).getAttribute("class")).includes("selected"), next);
  } finally {
    await browser.close();
  }
}

async function savings() {
  // ── 적금: 금액 단위, 선택지, 우대 금리, 휴일, 끝수 처리 → 결함 정리와 내보내기 ──
  const p = await create({ domain: "finance", platforms: ["Android"], targetUrl: "", spec: "# 자유적금 가입\n1. 월 납입액은 1만원 이상 50만원 이하이며 1천원 단위로 입력한다.\n2. 가입 기간은 6개월, 12개월, 24개월 중에서 선택한다.\n3. 기본 금리는 연 3.0%이고 급여 이체 고객은 0.5%p 우대한다.\n4. 만기일이 휴일이면 다음 영업일에 지급한다.\n5. 1인당 1계좌만 가입할 수 있다.\n6. 자동이체가 실패하면 다음 날 한 번 더 출금한다.\n7. 이자는 원 단위 미만을 버린다.\n8. 수수료는 10원 미만은 반올림한다." });
  const { design, project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const at = (n, data) => of(n).find((t) => t.testData === data)?.expected ?? "없음";
  check("[적금] 금액 단위와 선택지마다 확인", design.gate.score === 100 && at(1, "10,500원").startsWith("고를 수 없") && of(2).length === 4 && at(2, "12개월").includes("선택되고"), of(2).map((t) => t.testData).join());
  check("[적금] 우대 금리를 더한 값, 휴일이면 옮겨지는 날", at(3, "급여 이체 고객").startsWith("3.5%") && at(4, "토요일인 날").startsWith("다음 월요일") && at(4, "평일인 날").startsWith("날짜가 옮겨지지"), at(3, "급여 이체 고객"));
  check("[적금] 두 번째 계좌와 재출금 실패", of(5).some((t) => t.depth3 === "두 번째 시도") && of(6).some((t) => t.depth3 === "다시 해도 실패"));
  check("[적금] 끝수 처리 값을 계산하고 다시 묻지 않음", at(7, "계산 결과 1,234.9원").startsWith("1,234원") && at(8, "계산 결과 12,345원").startsWith("12,350원") && !project.analysis.questions.some((q) => q.question.includes("소수점")), at(8, "계산 결과 12,345원"));
  const run = (await p.act("startManualRun")).project.runs[0];
  for (const tc of [of(1)[1], of(2)[0], of(3)[1], of(5)[1]]) await p.act("recordManual", { runId: run.id, tcId: tc.id, status: "FAIL", message: `${tc.testData} 확인 실패` });
  const { defects } = (await p.act("finishManualRun", { runId: run.id })).project;
  const twice = defects.find((d) => d.tcId === of(5)[1].id);
  check("[결함] 테스트 데이터는 맨 앞에 한 번만, 근거는 전체 문장", defects.every((d) => d.steps.filter((s) => s.startsWith("테스트 데이터")).length <= 1) && twice.steps[0].startsWith("테스트 데이터를 준비한다") && !defects.some((d) => d.expected.includes("…")), twice.steps[0]);
  await p.act("updateDefect", { defectId: twice.id, patch: { severity: "Critical" } });
  const csv = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=defects-csv`)).text();
  check("[결함] CSV로 내보내기", csv.split("\r\n").length === 5 && csv.includes("Critical") && csv.includes("재현 절차"), `${csv.split("\r\n").length - 1}건`);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(5).click();
    const folded = page.getByRole("button", { name: "펼치기" });
    await folded.first().waitFor({ timeout: 60000 });
    const n = await folded.count();
    check("[결함 화면] 심각한 것부터, 나머지는 접어서", n === 3 && (await page.getByLabel("심각도").inputValue()) === "Critical", `접힌 카드 ${n}개`);
    await page.getByLabel("실제 결과").fill("고친 내용");
    await page.getByRole("button", { name: "접기" }).click();
    await page.getByText("저장 안 됨").waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: "펼치기" }).first().click();
    check("[결함 화면] 접었다 펴도 고치던 내용 유지", (await page.getByLabel("실제 결과").inputValue()) === "고친 내용");
  } finally {
    await browser.close();
  }
}

async function civil() {
  // ── 공공 민원 + 팀 정책: 다른 내용이 섞인 문장과 요금의 충돌, 평일 접수, 진행 중 상태, 가림 ──
  const p = await create({ targetUrl: "", policy: "- [CIV-01] 증명서 발급 수수료는 온라인 신청 시 무료이다.\n- [CIV-02] 첨부 파일은 최대 5개까지 올릴 수 있다.", spec: "# 증명서 온라인 발급\n1. 증명서는 한 번에 최대 3종까지 신청할 수 있다.\n2. 첨부 파일은 최대 3개까지 올릴 수 있고 PDF, JPG만 가능하다.\n3. 발급 수수료는 1통에 1,000원이다.\n4. 주민등록번호 뒷자리는 가려서 표시한다.\n5. 접수 시간은 평일 09:00부터 18:00까지이고 이후 신청은 다음 날 접수된다.\n6. 심사 중에는 신청을 취소할 수 없다." });
  const { project: a } = await p.act("analyze", { force: true });
  const clash = a.analysis.questions.filter((q) => q.category === "정책 충돌");
  check("[민원] 정책과 다른 요금·개수를 충돌로 묻기", clash.length === 2 && clash.some((q) => q.question.includes("무료")) && clash.some((q) => q.question.includes("최대 5개")), clash.map((q) => q.question).join(" / "));
  check("[민원] 기획서에 있는 가림 규칙은 다시 묻지 않음", !a.analysis.questions.some((q) => /마스킹|주민등록번호/.test(q.question)));
  await p.act("answerQuestion", { qid: clash.find((q) => q.question.includes("최대 5개")).id, answer: "정책이 맞습니다" });
  await p.act("answerQuestion", { qid: clash.find((q) => q.question.includes("무료")).id, answer: "기획서가 맞아요" });
  const { project: d } = await p.act("design", { force: true });
  const { project } = await p.act("generateTcs", { force: true });
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const at = (n, data) => of(n).find((t) => t.testData === data)?.expected ?? "없음";
  check("[민원] 답변대로 5개까지, 수수료는 그대로", d.design.gate.score === 100 && at(2, "5개").startsWith("허용") && at(2, "6개").startsWith("조건") && at(3, "3통").startsWith("3,000원"), of(2).map((t) => t.testData).join());
  check("[민원] 3종 경계와 평일 접수 시간", at(1, "4종").startsWith("조건") && at(5, "18:01").includes("다음 날 접수") && at(5, "토요일 10:00").startsWith("평일이 아니므로"), at(5, "18:01"));
  check("[민원] 심사 직전에는 되고 심사 중에는 막힘, 가린 값은 응답까지", of(6).map((t) => (t.expected.startsWith("막히고") ? "×" : "○")).join("") === "○××" && of(4).some((t) => t.depth3 === "서버 응답") && ["R1", "R2"].includes(of(4)[0].risk), `${of(4)[0].risk} ${of(4).map((t) => t.depth3).join()}`);
}

async function doorlock() {
  // ── 도어락(기기 + 앱): 잠금 횟수, 보관 기간, 출력 값, 끊긴 상태 → 받는 사람이 읽는 결과 리포트 ──
  const p = await create({ platforms: ["기기", "Android"], targetUrl: "", spec: "# 스마트 도어락\n1. 비밀번호를 5회 틀리면 3분간 입력을 막는다.\n2. 문이 닫히면 5초 후 자동으로 잠긴다.\n3. 배터리가 20% 이하이면 앱으로 알림을 보낸다.\n4. 출입 기록은 최근 90일까지 보관한다.\n5. 와이파이가 끊겨도 비밀번호로 문을 열 수 있다.\n6. 침입 시도가 감지되면 80dB 이상의 경보음을 낸다." });
  const { design, project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}` && t.platform === "기기");
  const at = (n, data) => of(n).find((t) => t.testData === data)?.expected ?? "없음";
  check("[도어락] 5회째에 잠기고 91일째 기록은 없음", design.gate.score === 100 && at(1, "5회").startsWith("조건에 해당") && at(1, "4회").includes("해당하지 않아") && at(4, "91일").startsWith("기간("), at(1, "4회"));
  check("[도어락] 경보음은 재고, 끊긴 상태는 실제로 해 봄", of(6)[0].depth3 === "출력 값 측정" && !of(6).some((t) => t.type === "경계값") && of(5).length >= 3 && at(5, "와이파이가 끊긴 상태").startsWith("비밀번호로 문을"), `${of(6).map((t) => t.depth3).join()} · ${of(5).map((t) => t.testData).join(" / ")}`);
  check("[도어락] 자동 잠금·알림 조건은 문구를 묻지 않음", !project.analysis.questions.some((q) => ["REQ-002", "REQ-003", "REQ-004", "REQ-006"].includes(q.reqRef)), project.analysis.questions.map((q) => q.reqRef ?? "-").join());
  const run = (await p.act("startManualRun")).project.runs[0];
  const mine = project.tcs.filter((t) => t.reqId === "REQ-004");
  await p.act("recordManual", { runId: run.id, tcId: mine[0].id, status: "PASS" });
  const bad = of(1)[0], wrong = of(3)[0];
  await p.act("recordManual", { runId: run.id, tcId: bad.id, status: "FAIL", message: "잠기지 않음" });
  await p.act("recordManual", { runId: run.id, tcId: wrong.id, status: "FAIL", message: "잘못 봄" });
  await p.act("finishManualRun", { runId: run.id });
  await p.act("judge", { runId: run.id, tcId: wrong.id, verdict: "false-fail" });
  const html = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=report-html`)).text();
  const left = project.tcs.length - 3;
  check("[리포트] 남은 TC와 QA 재판정을 숨기지 않음", html.includes(`실패 1건을 고쳐야 합니다. 실행하지 않은 TC ${left}건도 남아 있습니다.`) && html.includes("QA 재판정"), html.match(/class="v">([^<]*)/)?.[1]);
  check("[리포트] 일부만 해 본 요구사항을 통과로 적지 않고, 플랫폼을 나눠 보여 줌", html.includes(`일부만 통과 (1/${mine.length})`) && html.includes("플랫폼별 결과") && html.includes("<th>플랫폼</th><th>내용</th>"));
}

async function airline() {
  // ── 정리되지 않은 기획서: 기호 없는 제목, Q. 메모, 엑셀 표와 환불표 ──
  const p = await create({ targetUrl: "", spec: "항공 수하물 추가 구매 기획서 v0.9\n작성자: 김기획\n배경\n- 현재 공항 카운터에서만 살 수 있어 대기 시간이 길다.\n\n■ 무료 수하물\n좌석 등급\t무료 개수\t개당 무게\n이코노미\t1개\t23kg 이하\n비즈니스\t2개\t32kg 이하\n\n■ 추가 구매\n1) 출발 4시간 전까지 온라인으로 추가 구매할 수 있다.\n  - 이후에는 공항 카운터에서만 구매 가능\n※ 유아(만 2세 미만)는 추가 구매 불가\nQ. 환불 수수료는 얼마인지? (담당자 확인 필요)\n\n| 취소 시점 | 환불 |\n|---|---|\n| 출발 24시간 전까지 | 전액 |\n| 출발 4시간 전까지 | 50% |\n| 그 이후 | 환불 불가 |" });
  const { design, project } = await pipeline(p);
  const reqs = project.design.requirements;
  const at = (word, data) => { const r = reqs.find((x) => x.description.startsWith(word)); return project.tcs.find((t) => t.reqId === r?.id && t.testData === data)?.expected ?? "없음"; };
  check("[항공] 배경은 빼고, Q. 메모는 문의로 올리고, 절 이름을 대분류로", design.gate.score === 100 && !reqs.some((r) => r.description.includes("대기 시간")) && project.analysis.questions.some((q) => q.question.includes("환불 수수료는 얼마인지")) && project.tcs[0].depth1 === "무료 수하물", project.tcs[0].depth1);
  check("[항공] '유아(2세 미만)는 불가'를 뒤집어 읽지 않음", at("유아", "1세").startsWith("조건에 해당") && at("유아", "2세").includes("제한을 받지 않는다"), at("유아", "1세"));
  check("[항공] 구간을 벗어나면 다음 줄의 규칙", at("출발 24시간", "23시간 전").includes("50%") && at("출발 4시간 전까지: ", "3시간 전").includes("환불 불가") && at("출발 4시간 전까지 온라인", "3시간 전").includes("카운터에서만"), at("출발 24시간", "23시간 전"));
}

async function gym() {
  // ── 헬스장: 결함을 찾은 뒤 기획서가 바뀜 → 결함이 새 번호로 이어지고, 바뀐 TC만 다시 ──
  const v1 = "# 헬스장 회원권\n1. 회원권은 최대 2회까지 일시 정지할 수 있다.\n2. PT는 수업 12시간 전까지 취소할 수 있다.\n3. QR 코드는 1분마다 갱신된다.";
  const p = await create({ platforms: ["Android"], targetUrl: "", spec: v1 });
  let { project } = await pipeline(p);
  const find = (word) => project.tcs.find((t) => (t.depth2 + t.depth3).includes(word) && t.status !== "deleted");
  const fail = async () => {
    const run = (await p.act("startManualRun")).project.runs[0];
    for (const word of ["QR 코드", "시간 전까지 직전"]) await p.act("recordManual", { runId: run.id, tcId: find(word).id, status: "FAIL", message: `${word} 안 됨` });
    ({ project } = await p.act("finishManualRun", { runId: run.id }));
    return run.id;
  };
  const oldRun = await fail();
  const before = find("QR 코드").id;
  await p.act("reviseSpec", { spec: v1.replace("12시간", "24시간").replace("\n3. ", "\n3. PT 노쇼는 수업 1회를 차감한다.\n4. "), policy: "" });
  await p.act("design", { force: true });
  ({ project } = await p.act("generateTcs", { force: true }));
  const [qr, pt] = ["QR 코드", "시간 전까지"].map((w) => project.defects.find((d) => d.title.includes(w)));
  check("[헬스장] 기획서가 바뀌면 결함도 새 TC 번호로", qr.tcId === find("QR 코드").id && qr.tcId !== before && !qr.outdated && qr.expected.includes(qr.reqId), `${before} → ${qr.tcId}`);
  check("[헬스장] 근거가 바뀐 결함은 확인하라고 알림", pt.outdated === true);
  check("[헬스장] 예전 실행은 판정을 바꿀 수 없음", /다시 만들기 전/.test((await refused(() => p.act("judge", { runId: oldRun, tcId: before, verdict: "false-fail" }))) ?? ""));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(4).click();
    await page.getByRole("button", { name: /바뀐 \d+건 직접/ }).click();
    await page.getByRole("button", { name: "수동 실행 마무리" }).waitFor({ timeout: 60000 });
    const run = (await p.get()).project.runs[0];
    const changed = project.tcs.filter((t) => t.changed && t.status !== "deleted").map((t) => t.id);
    check("[헬스장] 바뀐 TC만 골라 다시 실행", changed.length > 0 && run.tcIds.join() === changed.join() && changed.length < project.tcs.length, run.tcIds.join());
    await p.act("finishManualRun", { runId: run.id });
  } finally {
    await browser.close();
  }
  await fail();
  const same = project.defects.filter((d) => d.title.includes("QR 코드"));
  check("[헬스장] 다시 실패해도 같은 결함으로", same.length === 1 && same[0].seen === 2, `결함 ${same.length}건, ${same[0].seen}회 재현`);
}

async function cinema() {
  // ── 영화관(직접 입력 분야): 좌석 단위, 할인 대상, 회원 전용, 동시 선택, 정렬 ──
  const p = await create({ domain: "custom", domainName: "영화관", riskWords: "좌석, 환불", targetUrl: "", spec: "# 영화 좌석 예매\n1. 한 번에 최대 8석까지 선택할 수 있다.\n2. 선택한 좌석은 10분 동안 다른 사람이 선택할 수 없다.\n3. 조조 영화는 오전 10시 이전 상영작이며 30% 할인한다.\n4. 장애인석은 장애인 회원만 선택할 수 있다.\n5. 인기 영화는 예매율 순으로 보여준다." });
  const { design, project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const at = (n, data) => of(n).find((t) => t.testData === data)?.expected ?? "없음";
  check("[영화관] 직접 정한 위험 단어와 좌석 수", design.gate.score === 100 && of(2)[0].risk === "R1" && at(1, "9석").startsWith("조건("), of(1).map((t) => t.testData).join());
  check("[영화관] 할인 대상이 아니면 할인만 없음", at(3, "10:01").includes("다음이 일어나지 않는다") && at(3, "10:00").startsWith("조건에 해당") && !project.analysis.questions.some((q) => q.reqRef === "REQ-003"), at(3, "10:01"));
  check("[영화관] 같은 좌석을 둘이 동시에, 회원 전용, 정렬", of(2).some((t) => t.depth3 === "두 사람이 동시에") && of(4).some((t) => t.depth3 === "대상이 아닌 사용자") && of(5)[0].depth3 === "순서 확인", of(4).map((t) => t.depth3).join());
}

async function insurance() {
  // ── 보험: 문장이 같은 문의가 여러 개 → 답변이 제자리에, 비율의 하한·상한, 면책 기간 ──
  const names = ["암", "치아", "펫"];
  const p = await create({ domain: "finance", targetUrl: "", spec: `# 보험금 청구\n${names.map((n) => `- ${n} 보험금은 3년 이내에 청구할 수 있다.`).join("\n")}\n- 자기부담금은 20%이고 최소 1만원이다.\n- 면책 기간은 가입 후 90일이다.\n- 보험금은 계약자 본인만 청구할 수 있다.` });
  await p.act("analyze");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const said = [];
    page.on("dialog", (d) => { said.push(d.message()); d.accept(); });
    const open = async () => {
      await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
      await page.locator(".step").nth(1).click();
    };
    const load = (text) => page.locator('input[aria-label="답변 파일"]').setInputFiles({ name: "a.csv", mimeType: "text/csv", buffer: Buffer.from(text) });
    const same = async () => (await p.get()).project.analysis.questions.filter((q) => q.question.includes("3년 이내"));
    const until = async (ok) => { for (let i = 0; i < 40 && !(await ok()); i++) await page.waitForTimeout(250); };
    const twins = await same();
    const quote = (s) => `"${s.replace(/"/g, '""')}"`;
    await open();
    await load(`문의,답변\r\n${quote(twins[0].question)},어느 것인지 모름`);
    await until(() => said.length);
    check("[보험] 어느 문의인지 모르는 답변은 넣지 않음", said[0]?.includes("알 수 없는 답변 1건") && (await same()).every((q) => !q.answer), said[0]);
    // 순서를 뒤집고 번호를 지워도 기획서 문장으로 찾는다
    const csv = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=questions-csv`)).text();
    await load(["기획서 문장,문의,답변", ...[...twins].reverse().map((q) => [quote(q.basis), quote(q.question), `답 ${q.basis.split(" ")[0]}`].join(","))].join("\r\n"));
    await until(async () => (await same()).every((q) => q.answer));
    check("[보험] 문장이 같은 문의도 답변이 제자리에", csv.includes("기획서 문장") && (await same()).every((q) => q.answer === `답 ${q.basis.split(" ")[0]}`), (await same()).map((q) => q.answer).join());
    for (const q of twins) await p.act("answerQuestion", { qid: q.id, answer: "" });
    await p.act("answerQuestion", { qid: twins[1].id, answer: "안내 문구를 띄운다" });
    await open();
    check("[보험] 문의에 기획서 문장이 보임", await page.getByText("기획서: 펫 보험금은").count() === 1);
    await page.getByRole("button", { name: "같은 문의 2건에도 적용" }).click();
    await until(async () => (await same()).every((q) => q.answer));
    check("[보험] 같은 문의에 한 번에 답하기", (await same()).every((q) => q.answer === "안내 문구를 띄운다" && q.status === "answered"));
  } finally {
    await browser.close();
  }
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  check("[보험] 하한보다 적으면 하한만큼", of(4).some((t) => t.testData === "기준 금액 49,900원" && t.expected.startsWith("자기부담금이 10,000원이다")) && of(4).some((t) => t.testData === "기준 금액 50,100원" && t.expected.startsWith("자기부담금이 10,020원이다")), of(4).map((t) => t.testData).join());
  check("[보험] 면책 기간의 끝과 본인 전용", of(5).some((t) => t.testData === "91일" && t.expected.startsWith("기간(")) && of(6).some((t) => t.depth3 === "대상이 아닌 사용자"), of(5).map((t) => t.testData).join());
}

async function library() {
  // ── 도서관: 창 두 개로 같은 과제를 고침 → 서로의 수정을 지우지 않는다 ──
  const spec = "# 도서관 대출\n1. 참고 도서는 대출할 수 없다.\n2. 1인당 최대 5권까지 대출할 수 있다.\n3. 예약자가 없으면 1회에 한해 7일 연장할 수 있다.";
  const p = await create({ domain: "public", targetUrl: "", spec });
  const first = await pipeline(p);
  check("[도서관] 1회에 한해 되는 일은 두 번째도 확인", first.project.tcs.some((t) => t.reqId === "REQ-003" && t.depth3 === "두 번째 시도"), first.project.tcs.filter((t) => t.reqId === "REQ-003").map((t) => t.depth3).join());
  const browser = await chromium.launch();
  try {
    const open = async (step) => {
      const page = await browser.newPage();
      page.on("dialog", (d) => d.accept());
      await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
      await page.locator(".step").nth(step).click();
      if (step === 3) await page.getByText("TC-001", { exact: true }).first().click();
      return page;
    };
    const [A, B] = [await open(3), await open(3)];
    const field = (x, name) => x.locator(".drawer").getByLabel(name);
    const save = async (x) => {
      const done = x.waitForResponse((r) => r.request().method() === "POST");
      await x.locator(".drawer").getByRole("button", { name: "저장", exact: true }).click();
      return (await done).status();
    };
    const tc = async () => (await p.get()).project.tcs[0];
    await field(A, "테스트 데이터").fill("A가 고침");
    await save(A);
    await field(B, "비고").fill("B가 고침");
    await save(B);
    let t = await tc();
    check("[도서관] 다른 칸을 고치면 둘 다 남음", t.testData === "A가 고침" && t.note === "B가 고침", `${t.testData} / ${t.note}`);
    await field(A, "비고").fill("A의 메모");
    const refused1 = await save(A);
    const warned = await A.getByText(/다른 창에서 먼저 바꾼 칸이 있습니다: 비고.*B가 고침/).waitFor({ timeout: 5000 }).then(() => true, () => false);
    t = await tc();
    check("[도서관] 같은 칸이면 덮어쓰지 않고 알림", refused1 === 409 && warned && t.note === "B가 고침" && (await field(A, "비고").inputValue()) === "A의 메모");
    await A.waitForTimeout(800);
    const again = await save(A);
    check("[도서관] 알고 나서 한 번 더 저장하면 바뀜", again === 200 && (await tc()).note === "A의 메모");
    await B.evaluate(() => window.dispatchEvent(new Event("focus")));
    const fresh = await B.waitForFunction(() => [...document.querySelectorAll(".drawer textarea, .drawer input")].some((e) => e.value === "A의 메모"), null, { timeout: 5000 }).then(() => true, () => false);
    check("[도서관] 창으로 돌아오면 최신 내용", fresh);
    // B가 적는 동안 A 쪽에서 기획서를 바꿔 TC 번호가 밀린다
    await field(B, "비고").fill("옛 TC에 쓴 메모");
    await p.act("reviseSpec", { spec: spec.replace("\n1. ", "\n1. 반납함은 24시간 이용할 수 있다.\n1. "), policy: "" });
    const { project } = await p.act("design").then(() => p.act("generateTcs", { force: true }));
    const status = await save(B);
    await B.getByRole("alert").filter({ hasText: "저장되지 않았습니다" }).waitFor({ timeout: 5000 });
    check("[도서관] 번호가 밀린 TC에 저장하지 않고 적던 내용은 남김", status === 409 && !(await p.get()).project.tcs.some((x) => x.note === "옛 TC에 쓴 메모") && (await field(B, "비고").inputValue()) === "옛 TC에 쓴 메모", project.tcs[0].depth2);
    if (process.env.SHOT) await B.screenshot({ path: process.env.SHOT });
    await B.getByRole("button", { name: "최신 내용 불러오기" }).click();
    await B.getByText("반납함은 24시간").first().waitFor({ timeout: 5000 });
    check("[도서관] 최신 내용을 불러오면 이어서 쓸 수 있음", (await B.getByRole("alert").filter({ hasText: "저장되지 않았습니다" }).count()) === 0);
    // PM 답변도 같은 방식
    const [C, D] = [await open(1), await open(1)];
    const answer = async (x, text) => {
      await x.getByPlaceholder("답변 기록").first().fill(text);
      const done = x.waitForResponse((r) => r.request().method() === "POST");
      await x.getByRole("button", { name: "저장", exact: true }).first().click();
      return (await done).status();
    };
    const codes = [await answer(C, "C의 답"), await answer(D, "D의 답")];
    check("[도서관] 다른 창의 PM 답변을 덮어쓰지 않음", codes.join() === "200,409" && (await p.get()).project.analysis.questions[0].answer === "C의 답", codes.join());
  } finally {
    await browser.close();
  }
}

async function survey() {
  // ── 설문조사: 꾸민 라디오(입력란은 숨기고 라벨만 보임), 문항마다 같은 보기, 최대 3개 ──
  const server = http.createServer((_, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(`<title>조사</title><style>.v{position:absolute;opacity:0;width:0;height:0}.n{display:none}</style>
<fieldset><legend>배송은 어떠셨나요?</legend><input class="v" type="radio" name="a" id="a1" value="5"><label for="a1">만족</label><input class="v" type="radio" name="a" id="a2" value="1"><label for="a2">불만족</label></fieldset>
<div role="radiogroup" aria-label="상담은 어떠셨나요?"><label><input class="n" type="radio" name="b" value="5">만족</label><label><input class="n" type="radio" name="b" value="1">불만족</label></div>
<fieldset><legend>이용한 서비스</legend>${["배송", "상담", "환불", "교환"].map((x) => `<label><input type="checkbox" name="s">${x}</label>`).join("")}</fieldset>
<div id="age" role="combobox" tabindex="0" aria-label="연령대">선택</div><ul role="listbox" hidden id="ages"><li role="option">20대</li><li role="option">30대</li></ul>
<div contenteditable="true" role="textbox" aria-label="의견" id="memo"></div><button id="go">제출</button><p role="status" id="st"></p>
<script>const q=(s)=>document.querySelector(s),c=[...document.querySelectorAll("[name=s]")];c.forEach(x=>x.onchange=()=>{if(c.filter(y=>y.checked).length>3)x.checked=false});
age.onclick=()=>{ages.hidden=false};document.querySelectorAll("[role=option]").forEach(o=>o.onclick=()=>{age.textContent=o.textContent;ages.hidden=true});
go.onclick=()=>{const v=(n)=>q("[name="+n+"]:checked")?.value;st.textContent=v("a")&&v("b")?[v("a"),v("b"),age.textContent,memo.textContent].join("/"):"모든 문항에 답해 주세요"}</script>`);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const p = await create({ spec: "# 만족도 조사\n1. 모든 문항에 답해야 제출할 수 있다.\n2. 이용한 서비스는 최대 3개까지 선택할 수 있다.", targetUrl: `http://127.0.0.1:${server.address().port}/` });
    await p.act("scanScreen", { path: "/" });
    const { screenMap } = await wait(p, (x) => x.scan.status !== "queued" && x.scan.status !== "running");
    check("[설문] 숨긴 라디오도 문항별로 읽음", ["group=배송은 어떠셨나요? >> label=만족 ", "group=상담은 어떠셨나요? >> label=불만족 ", "role=combobox:연령대 ", "role=textbox:의견 "].every((t) => screenMap.includes(t)), screenMap.split("\n").length + "줄");
    const { project } = await pipeline(p);
    const ids = project.tcs.slice(0, 3).map((t) => t.id);
    const G = (g, l) => `group=${g} >> label=${l}`;
    const on = (l, type = "check") => ({ type, target: G("이용한 서비스", l) });
    const home = { type: "goto", target: "/" };
    const plans = [
      [home, { type: "check", target: G("배송은 어떠셨나요?", "만족") }, { type: "click", target: G("상담은 어떠셨나요?", "불만족") }, { type: "expectChecked", target: G("배송은 어떠셨나요?", "만족") }, { type: "expectUnchecked", target: G("상담은 어떠셨나요?", "만족") }, { type: "click", target: "role=combobox:연령대" }, { type: "click", target: "role=option:30대" }, { type: "fill", target: "role=textbox:의견", value: "좋아요" }, { type: "click", target: "role=button:제출" }, { type: "expectText", target: "role=status", value: "5/1/30대/좋아요" }],
      [home, on("배송"), on("상담"), on("환불"), on("교환", "click"), on("교환", "expectUnchecked"), on("환불", "expectChecked")],
      [home, on("배송"), on("상담"), on("환불"), on("교환"), on("교환", "expectUnchecked")],
    ];
    for (const [i, actions] of plans.entries()) await p.act("updateTc", { tcId: ids[i], patch: { actions } });
    await p.act("startRun", { tcIds: ids });
    const run = (await wait(p, (x) => x.runs[0]?.status === "done" || x.runs[0]?.status === "error")).runs[0];
    const r = ids.map((id) => run.results.find((x) => x.tcId === id));
    check("[설문] 꾸민 라디오·선택 상자·의견란을 채워 제출", r[0]?.status === "PASS", r[0]?.message);
    check("[설문] 네 번째가 선택되지 않는 것을 확인", r[1]?.status === "PASS", r[1]?.message);
    check("[설문] 막힌 체크는 확인 방법을 안내", r[2]?.status === "BLOCKED" && r[2].message.includes("선택 안 됨"), r[2]?.message);
  } finally {
    server.close();
  }
}

async function camping() {
  // ── 캠핑장 예약: 한글 문서로 등록하고, 손으로 쳐 넣은 기호를 읽는다 ──
  const X = 'xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head"';
  const run = (inner, char = 0) => `<hp:run charPrIDRef="${char}">${inner}</hp:run>`;
  const t = (s, char) => run(`<hp:t>${s}</hp:t>`, char);
  const para = (inner, shape = 0) => `<hp:p id="0" paraPrIDRef="${shape}" styleIDRef="0">${inner}<hp:linesegarray><hp:lineseg textpos="0"/></hp:linesegarray></hp:p>`;
  const cell = (row, col, s, [rows, cols] = [1, 1]) => `<hp:tc name=""><hp:subList>${para(t(s))}</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="${row}"/><hp:cellSpan colSpan="${cols}" rowSpan="${rows}"/><hp:cellSz width="1" height="1"/></hp:tc>`;
  const table = (cols, ...rows) => run(`<hp:tbl rowCnt="${rows.length}" colCnt="${cols}">${rows.map((r) => `<hp:tr>${r.join("")}</hp:tr>`).join("")}</hp:tbl><hp:t/>`);
  const hwpx = (body, extra = {}) => zip({
    mimetype: "application/hwp+zip",
    "Contents/header.xml": `<hh:head ${X}><hh:refList><hh:charProperties><hh:charPr id="0"><hh:strikeout shape="3D" color="#000000"/></hh:charPr><hh:charPr id="1"><hh:strikeout shape="SOLID" color="#000000"/></hh:charPr></hh:charProperties><hh:paraProperties><hh:paraPr id="0"><hh:heading type="NONE" idRef="0" level="0"/></hh:paraPr><hh:paraPr id="1"><hh:heading type="OUTLINE" idRef="0" level="0"/></hh:paraPr><hh:paraPr id="2"><hh:heading type="BULLET" idRef="1" level="0"/></hh:paraPr></hh:paraProperties></hh:refList></hh:head>`,
    "Contents/section0.xml": `<?xml version="1.0" encoding="UTF-8"?><hs:sec ${X}>${body}</hs:sec>`, ...extra });
  const browser = await chromium.launch(process.env.WORKER_BROWSER_CHANNEL ? { channel: process.env.WORKER_BROWSER_CHANNEL } : {});
  try {
    const page = await browser.newPage();
    page.on("dialog", (d) => d.accept());
    await page.goto(`${HUB}/projects/new`, { waitUntil: "networkidle" });
    const load = async (name, buffer) => {
      await page.getByLabel("기획서 파일").setInputFiles({ name, mimeType: "application/octet-stream", buffer });
      await page.waitForTimeout(700);
      return page.locator("textarea").first().inputValue();
    };
    const doc = hwpx([
      para(run('<hp:ctrl><hp:header><hp:subList><hp:p><hp:run><hp:t>대외비</hp:t></hp:run></hp:p></hp:subList></hp:header></hp:ctrl>') + table(1, [cell(0, 0, "캠핑장 예약 기획안")])),
      para(t("예약"), 1),
      para(t("한 사이트에 최대 ") + t("8명", 1) + t("6명까지 이용할 수 있다."), 2),
      para(run("<hp:t>반려견은 <hp:deleteBegin Id=\"1\" TcId=\"1\"/>어디나<hp:deleteEnd Id=\"1\" TcId=\"1\"/>지정 구역에만<hp:nbSpace/>들어간다.<hp:lineBreak/>목줄을 한다.</hp:t>")),
      para(run('<hp:rect><hp:drawText><hp:subList>' + para(t("입실은 오후 2시부터 할 수 있다.")) + "</hp:subList></hp:drawText></hp:rect>")),
      para(table(3, [cell(0, 0, "자리"), cell(0, 1, "요일"), cell(0, 2, "요금")], [cell(1, 0, "데크", [2, 1]), cell(1, 1, "주중"), cell(1, 2, "30,000원")], [cell(2, 1, "주말"), cell(2, 2, "45,000원")])),
    ].join(""));
    const got = await load("캠핑 기획.hwpx", doc);
    check("[캠핑] 한글(.hwpx) 문서의 제목 상자·개요·목록·글상자·합친 칸을 읽고, 머리말·취소선·지운 글은 뺀다", got === "캠핑장 예약 기획안\n\n## 예약\n- 한 사이트에 최대 6명까지 이용할 수 있다.\n반려견은 지정 구역에만 들어간다.\n목줄을 한다.\n입실은 오후 2시부터 할 수 있다.\n| 자리 | 요일 | 요금 |\n|---|---|---|\n| 데크 | 주중 | 30,000원 |\n| 데크 | 주말 | 45,000원 |".replace("\n\n##", "\n##"), JSON.stringify(got));
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await load("암호.hwpx", hwpx(para(t("가")), { "META-INF/manifest.xml": "<manifest><encryption-data/></manifest>" }));
    const locked = (await page.locator(".callout.err").allInnerTexts()).join();
    await load("옛 문서.hwp", Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]));
    const old = (await page.locator(".callout.err").allInnerTexts()).join();
    check("[캠핑] 암호가 걸린 한글 문서와 옛 .hwp는 어떻게 하면 되는지 알려 준다", locked.includes("암호를 풀고") && old.includes("(.hwpx)로 저장"), `${locked} / ${old}`);
  } finally {
    await browser.close();
  }
  const p = await create({ name: "캠핑 시험", domain: "custom", domainName: "캠핑장", platforms: ["Web"], targetUrl: "", spec: "캠핑장 예약 서비스 기획안\n2026. 12. 23.(수) / 서비스기획팀\nⅠ. 추진 배경\n□ 전화 예약이 몰려 중복 예약이 자주 생김\nⅡ. 예약\n□ 예약 신청\n ○ 한 사이트에 최대 6명까지 이용할 수 있다.\n  - 차량은 한 대까지 무료이며 추가 차량은 1만원을 받는다.\n□ 취소 및 환불\n ㅇ 이용일 7일 전까지 취소하면 전액 환불한다.\n ㅇ 이용 당일에는 환불하지 않는다.\nⅢ. 이용 안내\n 가. 비가 와도 예약은 취소되지 않는다. 단, 호우 경보가 내리면 전액 환불한다.\n| 구분 | 주중 | 주말 |\n|---|---|---|\n| 데크 | 30,000원 | 45,000원 |" });
  const { project } = await pipeline(p);
  const reqs = project.design.requirements.map((r) => r.description);
  const by = (s) => project.tcs.filter((x) => x.reqId === project.design.requirements.find((r) => r.description.includes(s))?.id);
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  check("[캠핑] 글머리로 쓴 ㅇ을 문장에 남기지 않는다", reqs.includes("이용 당일에는 환불하지 않는다.") && !reqs.some((r) => /^ㅇ/.test(r)), reqs.join(" | "));
  check("[캠핑] 작성일과 부서를 적은 줄은 요구사항이 아니다", !reqs.some((r) => r.includes("서비스기획팀")), reqs[0]);
  check("[캠핑] '한 대까지 무료, 추가 차량은 1만원'에서 두 대를 막지 않는다", want("차량은 한 대까지", "2대").includes("추가 차량은 1만원을 받는다") && !want("차량은 한 대까지", "2대").includes("허용되지"), want("차량은 한 대까지", "2대"));
  check("[캠핑] 요금표 한 줄을 칸마다, 금요일, 주중과 주말에 걸침으로 확인한다", want("데크", "데크, 주중").includes("30,000원") && want("데크", "데크, 주말").includes("45,000원") && want("데크", "금요일").includes("PM에게") && want("데크", "2박").includes("PM에게"), data("데크"));
  check("[캠핑] '이용 당일에는 환불하지 않는다'를 전날 밤, 자정, 화면을 연 채 넘김으로 확인한다", want("당일에는", "전날 23:59").includes("받지 않는다") && want("당일에는", "당일 00:00").includes("환불하지 않는다") && want("당일에는", "당일 00:01").includes("누른 시각"), data("당일에는"));
  check("[캠핑] '단, …하면'을 해당함, 아님, 도중에 바뀜, 풀림으로 확인한다", want("비가 와도", "해당하지 않는").includes("취소되지 않는다") && want("비가 와도", "해당하는 상태").includes("전액 환불한다") && want("비가 와도", "아니게 된").includes("PM에게"), data("비가 와도"));
  check("[캠핑] 절 제목이 둘 이상이면 절 이름을 대분류로 쓴다", by("최대 6명")[0].depth1 === "예약" && by("7일 전까지")[0].depth1 === "예약" && by("비가 와도")[0].depth1 === "이용 안내", [...new Set(project.tcs.map((x) => x.depth1))].join(" / "));
  check("[캠핑] 당일이 지난 뒤에도 당일과 같은 규칙인지 확인한다", want("당일에는", "다음 날").includes("환불하지 않는다"), want("당일에는", "다음 날"));
  // (캠핑 점검 끝)
}

async function carPrice() {
  // ── 중고차 시세 API: 화면이 없는 기획서와 팀 정책 견주기 ──
  const p = await create({ name: "시세 시험", domain: "custom", domainName: "중고차 시세", platforms: ["API"], targetUrl: "", spec: "# 중고차 시세 API v1\n## 공통\n- 모든 요청은 Authorization 헤더에 토큰을 넣는다. 토큰이 없거나 만료되면 401을 반환한다.\n- 분당 60회를 초과하면 429를 반환하고 Retry-After 헤더로 기다릴 시간을 알려 준다.\n- 응답 시간은 평균 300ms, 최대 1초 이내이다.\n- 날짜는 ISO 8601 형식(UTC)으로 준다.\n## 시세\n- year는 필수이며 1990 이상 올해 이하의 정수이다.\n- mileage는 선택이며 0 이상 1,000,000 이하이다. 생략하면 연식 평균 주행거리를 쓴다.\n- 목록은 한 번에 20건씩 주고 다음 페이지가 있으면 next_cursor를 함께 준다.\n- limit은 최대 100이며 넘으면 100으로 처리한다.\n## 관심 차량\n- DELETE /v1/watches/{id}: 관심 차량을 삭제한다. 없는 id이면 404를 반환한다.\n- 같은 Idempotency-Key로 다시 요청하면 처음 결과를 그대로 반환한다.\n- 이미 등록한 차량이면 409를 반환한다.\n- 다른 사람의 관심 차량을 조회하면 403을 반환한다.\n- 시세가 5% 이상 바뀌면 웹훅을 보내고, 실패하면 최대 3번 다시 보낸다.", policy: "- 분당 요청 한도는 100회이다.\n- 다른 사람의 자원을 조회하면 404를 반환한다.\n- 목록은 한 번에 최대 50건까지 준다.\n- 이미 있는 자원을 만들면 409를 반환한다." });
  const { project } = await pipeline(p);
  const asks = project.analysis.questions;
  const clash = (s) => asks.filter((q) => q.category === "정책 충돌" && q.question.includes(s)).length;
  const by = (s) => project.tcs.filter((x) => x.reqId === project.design.requirements.find((r) => r.description.includes(s))?.id);
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  check("[시세] 오류 코드가 정책과 다르면 충돌로 묻고, 같으면 묻지 않는다", clash("다른 사람의 것이면 403") === 1 && !asks.some((q) => /이미 있/.test(q.question)), asks.map((q) => q.question).join(" | "));
  check("[시세] 요청 한도와 한 페이지 최대 건수가 정책과 다르면 충돌로 묻는다", clash("분당 최대 60회") === 1 && clash("목록 한 번에 최대 100건") === 1 && asks.filter((q) => q.category === "정책 충돌").length === 3, asks.filter((q) => q.category === "정책 충돌").map((q) => q.question).join(" | "));
  check("[시세] API만 있는 과제는 화면 문구가 아니라 상태 코드와 응답을 묻는다", !asks.some((q) => q.question.includes("문구를 보여")) && asks.some((q) => q.question.includes("mileage") || q.question.includes("어떤 상태 코드와 오류 내용을 응답하나요?")), asks.map((q) => q.question).join(" | "));
  check("[시세] '선택이며 0 이상 1,000,000 이하'의 조건 이름에 앞말을 붙이지 않는다", by("mileage").every((x) => !/선택이며|^이상/.test(x.depth3)) && by("mileage").length >= 5, by("mileage").map((x) => x.depth3).join(" / "));
  check("[시세] '1990 이상 올해 이하'를 양쪽 끝, 내년, 숫자가 아닌 값, 생략으로 확인한다", data("year").includes("year 1989") && want("year", "내년").includes("받지 않고") && want("year", "올해").includes("받아들인다") && want("year", "없이").includes("필수"), data("year"));
  check("[시세] '토큰이 없거나 만료되면 401'을 없음, 만료, 고친 값, 유효함으로 확인한다", want("Authorization", "만료된 지").startsWith("401") && want("Authorization", "마지막 글자").startsWith("401") && want("Authorization", "만료 1분 전").includes("정상"), data("Authorization"));
  check("[시세] '분당 60회를 초과하면 429'를 한도, 초과, 기다린 뒤, 다른 사용자로 확인한다", want("분당 60회", "60번째").includes("정상") && want("분당 60회", "61번째").includes("Retry-After") && want("분당 60회", "기다린 뒤").includes("정상") && want("분당 60회", "다른 토큰").includes("PM에게"), data("분당 60회"));
  check("[시세] 응답 시간은 최대와 함께 평균도 확인한다", by("응답 시간")[0].expected.includes("평균은 300ms 이내이다") && by("응답 시간")[0].expected.includes("1초 이내에 끝나고"), by("응답 시간")[0].expected);
  check("[시세] 'ISO 8601(UTC)'을 날짜가 달라지는 시각과 모든 날짜 항목으로 확인한다", want("ISO 8601", "08:00").includes("2026-12-31T23:00:00Z") && by("ISO 8601").length === 3, data("ISO 8601"));
  check("[시세] 커서로 나눠 받기를 0건, 딱 맞음, 한 건 넘침, 도중 추가, 잘못된 커서로 확인한다", want("next_cursor", "전체 20건").includes("값이 없다") && want("next_cursor", "전체 21건").includes("1건이 나오며") && want("next_cursor", "새 자료").includes("다시 나오거나"), data("next_cursor"));
  check("[시세] '최대 100이며 넘으면 100으로 처리'를 100, 101, 아주 큰 값, 0과 음수, 생략으로 확인한다", want("limit", "limit=101").includes("오류를 내지 않고 100") && want("limit", "-1").includes("PM에게") && by("limit").length === 5, data("limit"));
  check("[시세] 멱등키를 같은 내용, 동시 요청, 끊긴 뒤 재요청, 다른 내용, 처음이 실패로 확인한다", want("Idempotency-Key", "동시에").includes("한 건만") && want("Idempotency-Key", "내용을 바꿔").includes("PM에게") && by("Idempotency-Key").length === 5, data("Idempotency-Key"));
  check("[시세] 웹훅을 5% 앞뒤, 내려간 쪽, 한 번에 받음, 한 번 실패, 계속 실패, 늦은 답으로 확인한다", want("웹훅", "4.9%").includes("보내지 않는다") && want("웹훅", "내려감").includes("보낸다") && want("웹훅", "계속 500").includes("모두 4번") && by("웹훅").length === 7, data("웹훅"));
  const c = await create({ name: "시세 답변", domain: "custom", domainName: "중고차 시세", platforms: ["API"], targetUrl: "", spec: "# 중고차 시세 API v1\n## 공통\n- 모든 요청은 Authorization 헤더에 토큰을 넣는다. 토큰이 없거나 만료되면 401을 반환한다.\n- 분당 60회를 초과하면 429를 반환하고 Retry-After 헤더로 기다릴 시간을 알려 준다.\n- 응답 시간은 평균 300ms, 최대 1초 이내이다.\n- 날짜는 ISO 8601 형식(UTC)으로 준다.\n## 시세\n- year는 필수이며 1990 이상 올해 이하의 정수이다.\n- mileage는 선택이며 0 이상 1,000,000 이하이다. 생략하면 연식 평균 주행거리를 쓴다.\n- 목록은 한 번에 20건씩 주고 다음 페이지가 있으면 next_cursor를 함께 준다.\n- limit은 최대 100이며 넘으면 100으로 처리한다.\n## 관심 차량\n- DELETE /v1/watches/{id}: 관심 차량을 삭제한다. 없는 id이면 404를 반환한다.\n- 같은 Idempotency-Key로 다시 요청하면 처음 결과를 그대로 반환한다.\n- 이미 등록한 차량이면 409를 반환한다.\n- 다른 사람의 관심 차량을 조회하면 403을 반환한다.\n- 시세가 5% 이상 바뀌면 웹훅을 보내고, 실패하면 최대 3번 다시 보낸다.", policy: "- 분당 요청 한도는 100회이다.\n- 다른 사람의 자원을 조회하면 404를 반환한다.\n- 목록은 한 번에 최대 50건까지 준다.\n- 이미 있는 자원을 만들면 409를 반환한다." });
  const asked = (await c.act("analyze")).project.analysis.questions.filter((q) => q.category === "정책 충돌");
  for (const q of asked) await c.act("answerQuestion", { qid: q.id, answer: q.question.includes("목록 한 번에") ? "정책대로 50건으로 해 주세요" : q.question.includes("403") ? "정책이 맞습니다" : "기획서가 맞습니다" });
  const fixed = (await c.act("design")).project.design.requirements.map((r) => r.description);
  check("[시세] 정책이 맞다고 답하면 요구사항의 숫자가 바뀌고, 기획서가 맞다고 답하면 그대로다", fixed.some((r) => r.startsWith("분당 60회를 초과하면 429를")) && fixed.includes("limit은 최대 50이며 넘으면 50으로 처리한다.") && fixed.includes("다른 사람의 관심 차량을 조회하면 404를 반환한다."), fixed.join(" | "));
  check("[시세] DELETE를 삭제, 나머지 유지, 없는 id, 두 번 삭제, 다른 사람의 것으로 확인한다", want("DELETE", "있는 id로").includes("2xx") && want("DELETE", "두 번 요청").includes("404를 응답") && want("DELETE", "다른 사용자").includes("지워지지 않고"), data("DELETE"));
  check("[시세] '…요청으로 수행한다' 대신 '…요청한다'로 적는다", by("limit").every((x) => !x.steps.includes("요청으로 수행")) && by("limit").some((x) => x.steps.includes("limit 없이 요청한다")), by("limit").at(-1).steps);
  // 옛 값을 읽은 직후에 화면이 다 불러와진 경우: 불러오는 중인지 묻는 순간 결과가 나온다
  const { waitUntil } = await import("../worker/browser.mjs");
  let shown = false;
  const late = await waitUntil(async () => shown, { evaluate: async () => { shown = true; return false; } });
  const never = await waitUntil(async () => false, { evaluate: async () => false });
  check("[시세] 다 불러온 순간과 겹쳐도 옛 값으로 실패시키지 않는다", late === true && never === false, `${late} / ${never}`);
  // (시세 점검 끝)
}

async function museum() {
  // ── 박물관 오디오 가이드: 문장 읽기와 ② 설계 화면의 범위 정하기 ──
  const p = await create({ name: "박물관 시험", domain: "custom", domainName: "박물관", platforms: ["Android"], targetUrl: "", spec: "# 박물관 오디오 가이드 앱\n## 전시 안내\n- 전시물 번호 세 자리를 입력해도 해설을 들을 수 있다.\n- 해설은 한국어, 영어, 일본어, 중국어로 제공한다. 해당 언어 해설이 없으면 영어로 들려준다.\n- 가까운 전시물 5개를 거리순으로 보여 준다.\n## 관람 코스\n- 관람 시간은 오전 9시부터 오후 6시까지이며 입장은 마감 1시간 전까지 할 수 있다.\n- 매주 월요일은 휴관한다. 월요일이 공휴일이면 다음 날 휴관한다.\n- 만 65세 이상과 만 6세 이하는 무료로 입장한다.\n- 단체는 20명부터 10% 할인하고 해설사 예약을 할 수 있다.\n## 오프라인\n- 해설을 미리 내려받으면 인터넷 없이도 들을 수 있다.\n- 저장 공간이 부족하면 필요한 용량을 알려 준다." });
  const { project } = await pipeline(p);
  const by = (s) => project.tcs.filter((x) => x.reqId === project.design.requirements.find((r) => r.description.includes(s))?.id);
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  check("[박물관] '20명부터 10% 할인'을 10%에서 20%까지로 읽지 않는다", !/9%|19%|21%/.test(data("20명부터")) && by("20명부터").length > 0, data("20명부터"));
  check("[박물관] '20명부터 10% 할인'을 19명, 20명, 21명의 금액과 할인 뒤 취소로 확인한다", want("20명부터", "원, 19명").includes("19,000원") && want("20명부터", "원, 20명").includes("18,000원") && want("20명부터", "취소").includes("PM에게"), data("20명부터"));
  check("[박물관] '65세 이상과 6세 이하 무료'에서 64세를 막지 않고 요금을 내게 한다", want("65세 이상", "65번째 생일 하루 전").includes("요금을 낸다") && want("65세 이상", "65번째 생일 당일").startsWith("무료이다") && want("65세 이상", "7번째 생일 당일").includes("요금을 낸다") && !by("65세 이상").some((x) => x.expected.includes("허용되지")), data("65세 이상"));
  check("[박물관] '입장은 마감 1시간 전까지'를 17:00과 17:01로 확인하고 18:00 입장을 허용하지 않는다", want("입장은 마감", "17:00에").startsWith("입장할 수 있다") && want("입장은 마감", "17:01에").includes("할 수 없다") && !data("입장은 마감").includes("18:00에 입장"), data("입장은 마감"));
  check("[박물관] '월요일 휴관, 공휴일이면 다음 날'을 공휴일인 월요일과 그다음 화요일로 확인한다", by("매주 월요일").find((x) => x.testData === "공휴일인 월요일").expected.startsWith("문을 연다") && want("매주 월요일", "다음 날(화요일)").includes("대신 문을 닫는다") && want("매주 월요일", "모두 공휴일").includes("PM에게"), data("매주 월요일"));
  check("[박물관] '번호 세 자리'를 0으로 시작, 두 자리, 네 자리, 없는 번호로 확인한다", want("번호 세 자리", "012처럼").includes("앞의 0을") && want("번호 세 자리", "2자리만").includes("엉뚱한") && want("번호 세 자리", "없는 전시물 번호").includes("PM에게"), data("번호 세 자리"));
  check("[박물관] 언어 대체를 언어마다, 없는 항목, 다시 있는 항목, 휴대폰의 다른 언어, 모두 없음으로 확인한다", want("해당 언어", "한국어가 없는").includes("영어로 나오고") && want("해당 언어", "프랑스어").startsWith("영어로") && want("해당 언어", "모두 없는").includes("PM에게"), data("해당 언어"));
  check("[박물관] 가까운 5개를 6개, 4개, 움직임, 같은 거리, 위치 꺼짐으로 확인한다", want("거리순", "전시물 6개").includes("5개가 가까운") && want("거리순", "전시물 4개").includes("4개만") && want("거리순", "거부함").includes("PM에게"), data("거리순"));
  check("[박물관] '내려받으면 인터넷 없이도'를 앱 다시 켬, 받다가 끊김, 내려받지 않은 것으로 확인한다", want("인터넷 없이도", "껐다 켬").includes("막히지 않는다") && want("인터넷 없이도", "절반쯤").includes("다 받았다고 하지") && want("인터넷 없이도", "받지 않고").startsWith("들을 수 없고"), data("인터넷 없이도"));
  check("[박물관] 저장 공간 부족을 딱 맞음, 1MB 모자람, 받는 도중, 비운 뒤로 확인한다", want("저장 공간", "99MB").includes("필요한 용량을 알려") && want("저장 공간", "다른 앱이").includes("받다 만") && by("저장 공간").length === 4, data("저장 공간"));
  check("[박물관] 기획서에 없는 안내를 기대 결과로 요구하지 않는다", !project.tcs.some((x) => /임을 알려 준다|입장권 구매도|여는 시각을 알려/.test(x.expected)), data("매주 월요일"));
  // (박물관 점검 끝)
  const browser = await chromium.launch(process.env.WORKER_BROWSER_CHANNEL ? { channel: process.env.WORKER_BROWSER_CHANNEL } : {});
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /②/ }).first().click();
    const now = async () => (await p.get()).project;
    await page.getByLabel("REQ-003 범위").selectOption("제외");
    await wait(p, (x) => x.design.requirements[2].scope === "제외");
    check("[박물관] 요구사항을 제외하면 예산 설명의 개수도 줄어든다", (await now()).design.budget[0].rationale.startsWith("진행 REQ 8개"), (await now()).design.budget[0].rationale);
    check("[박물관] 활동 기록에 '(으)로'를 남기지 않는다", (await page.locator("body").innerText()).includes("REQ-003 범위를 제외로 바꿈"), (await page.locator("body").innerText()).slice(-200));
    const reason = page.getByLabel("REQ-003 제외한 이유");
    await reason.fill("위치 기능은 2차에 연다");
    await reason.press("Enter");
    await wait(p, (x) => x.design.requirements[2].why);
    await p.act("design");
    const kept = (await now()).design.requirements[2];
    await p.act("generateTcs", { force: true });
    if (process.env.SHOT) { await page.reload({ waitUntil: "networkidle" }); await page.getByRole("button", { name: /②/ }).first().click(); await page.getByLabel("REQ-003 제외한 이유").scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.SHOT }); }
    check("[박물관] 제외한 이유를 적으면 다시 설계해도 남는다", kept.scope === "제외" && kept.why === "위치 기능은 2차에 연다", JSON.stringify([kept.scope, kept.why]));
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: /②/ }).first().click();
    check("[박물관] 제외한 줄에서도 범위와 이유 칸은 흐려지지 않는다", await page.getByLabel("REQ-003 범위").evaluate((e) => getComputedStyle(e.closest("tr")).opacity) === "1", "opacity");
    const csv = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=trace-csv`)).text();
    check("[박물관] 추적표에 제외한 이유가 실린다", csv.split("\r\n")[3].endsWith("위치 기능은 2차에 연다") && csv.split("\r\n")[0].endsWith("보류·제외 이유"), csv.split("\r\n")[3]);
    await p.act("startManualRun", {});
    const html = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=report-html`)).text();
    check("[박물관] 결과 리포트에 확인하지 않은 요구사항과 이유가 나온다", html.includes("이번에 확인하지 않은 요구사항") && html.includes("위치 기능은 2차에 연다"), html.slice(0, 80));
    // (박물관 화면 끝)
  } finally {
    await browser.close();
  }
}

async function golf() {
  // ── 골프장 부킹: 문장 읽기와 결함 초안 ──
  const p = await create({ name: "골프 시험", domain: "custom", domainName: "골프장", platforms: ["Android"], targetUrl: "", spec: "# 골프장 부킹 앱\n## 예약\n- 예약은 라운드 4주 전 월요일 오전 10시에 열린다.\n- 한 팀은 3명 또는 4명이다. 3명이면 4명 요금을 낸다.\n- 티오프 간격은 7분이다.\n- 같은 날 두 팀까지 예약할 수 있다.\n- 동반자 이름은 라운드 전날 오후 6시까지 바꿀 수 있다.\n## 취소\n- 라운드 7일 전까지 취소하면 위약금이 없다.\n- 6일 전부터 2일 전까지는 그린피의 20%를 위약금으로 낸다.\n- 라운드 도중 비로 중단되면 친 홀만큼만 요금을 낸다.\n## 점수\n- 스코어는 홀마다 1타부터 파의 두 배까지 입력할 수 있다.\n- 핸디캡은 최근 20라운드 가운데 좋은 8개 평균으로 계산한다." });
  const { project } = await pipeline(p);
  const by = (s) => project.tcs.filter((x) => x.reqId === project.design.requirements.find((r) => r.description.includes(s))?.id);
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.basis?.includes(s) || q.reqRef === project.design.requirements.find((r) => r.description.includes(s))?.id).map((q) => q.question).join(" | ");
  check("[골프] 위약금 구간을 금액으로 확인하고, 7일 전을 막지 않는다", want("6일 전부터", "7일 전에").includes("붙지 않는다") && want("6일 전부터", "6일 전에").includes("20,000원") && want("6일 전부터", "1일 전에").includes("PM에게") && asked("6일 전부터").includes("1일 전과 당일에 취소하면"), `${data("6일 전부터")} | ${asked("6일 전부터")}`);
  check("[골프] 바로 다음 문장에 정해진 구간은 다시 묻지 않는다", !asked("7일 전까지").includes("7일 전까지"), asked("7일 전까지") || "묻지 않음");
  check("[골프] '전날 오후 6시까지'를 이틀 전 밤과 당일 아침까지 확인한다", want("전날 오후 6시", "이틀 전 23:00").includes("바꿀 수 있다") && want("전날 오후 6시", "당일 07:00").includes("바꿀 수 없다") && want("전날 오후 6시", "18:01").includes("수 없다"), data("전날 오후 6시"));
  check("[골프] '4주 전 월요일 10시에 열린다'를 1분 전, 한 주 뒤 날짜, 동시에 누름으로 확인한다", want("4주 전 월요일", "09:59").includes("아직") && want("4주 전 월요일", "두 사람이").includes("한 사람만") && asked("4주 전 월요일").includes("어느 월요일"), `${data("4주 전 월요일")} | ${asked("4주 전 월요일")}`);
  check("[골프] '3명이면 4명 요금'을 2명, 3명, 4명, 5명의 금액으로 확인한다", want("3명 또는", "2명으로").includes("되지 않는다") && want("3명 또는", "3명으로").includes("40,000원") && want("3명 또는", "5명으로").includes("되지 않는다"), data("3명 또는"));
  check("[골프] '간격은 7분'을 시가 바뀔 때와 하루 전체로 확인한다", want("간격은 7분", "07:00 다음").startsWith("07:07") && want("간격은 7분", "07:56 다음").startsWith("08:03") && want("간격은 7분", "마지막 시간까지").includes("7분씩"), data("간격은 7분"));
  check("[골프] '같은 날 두 팀까지'를 세 번째, 다른 날, 취소 뒤, 동시 예약으로 확인한다", want("두 팀까지", "3번째").includes("되지 않는다") && want("두 팀까지", "취소하고").startsWith("예약된다") && want("두 팀까지", "동시에").includes("넘지 않는다"), data("두 팀까지"));
  check("[골프] '친 홀만큼만 요금'을 0홀, 9홀, 17홀, 18홀의 금액으로 확인한다", want("친 홀만큼", "9홀을").includes("90,000원") && want("친 홀만큼", "한 홀도").includes("0원") && want("친 홀만큼", "10번째").includes("PM에게"), data("친 홀만큼"));
  check("[골프] '파의 두 배까지'를 파 3과 파 5 홀에서 따로 확인한다", want("파의 두 배", "파 3 홀에 7타").includes("되지 않는다") && want("파의 두 배", "파 5 홀에 10타").startsWith("저장된다") && want("파의 두 배", "0타").includes("되지 않는다"), data("파의 두 배"));
  check("[골프] '최근 20라운드 중 좋은 8개 평균'을 밀려난 기록, 고친 기록, 모자란 기록으로 확인한다", want("최근 20라운드", "가장 오래된").includes("빠진다") && want("최근 20라운드", "기록 19라운드").includes("PM에게"), data("최근 20라운드"));
  const run = (await p.act("startManualRun")).project.runs[0];
  const SEEN = ["앱이 꺼짐", "위약금이 0원으로 나옴", "저장한 이름이 모두 사라짐", "화면이 꺼지지 않음", "지운 기록이 사라지지 않음", "중복 결제 안내가 없음"];
  for (const [i, message] of SEEN.entries()) await p.act("recordManual", { runId: run.id, tcId: run.tcIds[i], status: "FAIL", message });
  const drafts = (await p.act("finishManualRun", { runId: run.id })).project.defects;
  const draft = (m) => drafts.find((d) => d.actual === m);
  check("[골프] 앱이 꺼지거나 자료가 사라진 결함은 Critical로 적는다", draft(SEEN[0]).severity === "Critical" && draft(SEEN[0]).priority === "Highest" && draft(SEEN[2]).severity === "Critical" && draft(SEEN[1]).severity === "Major" && draft(SEEN[3]).severity === "Major", drafts.map((d) => `${d.actual}: ${d.severity}`).join(" / "));
  check("[골프] 재현 절차에 '기대 결과와 비교한다'를 넣지 않는다", drafts.every((d) => d.steps.length > 0 && !d.steps.some((s) => s.includes("기대 결과와 비교"))), drafts[0].steps.join(" / "));
  check("[골프] 결함의 기대 결과에 같은 문장을 두 번 적지 않는다", drafts.every((d) => { const rule = project.design.requirements.find((r) => r.id === d.reqId).description.replace(/\.$/, ""); return d.expected.split(rule).length === 2 && d.expected.includes(d.reqId); }), drafts[0].expected);
  check("[골프] '사라지지 않음'처럼 반대로 적은 결함은 Critical로 올리지 않는다", draft(SEEN[4]).severity === "Major" && draft(SEEN[5]).severity === "Major" && draft(SEEN[2]).severity === "Critical", drafts.map((d) => `${d.actual}: ${d.severity}`).join(" / "));
  // (골프 점검 끝)
}

async function voting() {
  // ── 주주총회 전자투표: 비율·비밀 투표와 기획서 수정 미리보기 ──
  const p = await create({ name: "전자투표 시험", domain: "custom", domainName: "전자투표", platforms: ["Web"], targetUrl: "", spec: "# 주주총회 전자투표\n## 투표\n- 투표는 총회 10일 전 오전 9시부터 총회 전날 오후 5시까지 할 수 있다.\n- 안건마다 찬성, 반대, 기권 중 하나를 고른다.\n- 투표를 마치면 바꿀 수 없다.\n- 주식 1주마다 1표를 준다.\n- 모든 안건에 답하지 않으면 제출할 수 없다.\n- 본인 인증을 3번 틀리면 30분 동안 잠긴다.\n- 투표하지 않은 주주에게 마감 하루 전에 알림을 보낸다.\n## 결과\n- 참석 주식의 과반이 찬성하면 가결된다.\n- 정관 변경은 참석 주식의 3분의 2 이상이 찬성해야 가결된다.\n- 전자투표 참여가 정원의 5분의 1 이하면 안내문을 띄운다.\n- 결과는 총회가 끝난 뒤 공개한다.\n- 누가 어디에 투표했는지 관리자도 볼 수 없다.\n- 대리인은 위임장을 올리면 대신 투표할 수 있다.\n- 서면 투표를 마친 뒤에도 마감 전까지 바꿀 수 있다." });
  const { project } = await pipeline(p);
  const by = (s) => project.tcs.filter((x) => x.reqId === project.design.requirements.find((r) => r.description.includes(s))?.id);
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === project.design.requirements.find((r) => r.description.includes(s))?.id).map((q) => q.question).join(" | ");
  check("[전자투표] '5분의 1 이하'를 숫자 1로 시험하지 않는다", by("5분의 1").every((x) => !/^[012]$/.test(x.testData)) && !asked("5분의 1").includes("분의 1 이하\""), data("5분의 1"));
  check("[전자투표] '3분의 2 이상'을 300 가운데 199, 200과 301 가운데 200으로 확인한다", want("3분의 2", "300 가운데 199").startsWith("가결되지 않는다") && want("3분의 2", "300 가운데 200").startsWith("가결된다") && want("3분의 2", "301 가운데 200").includes("반올림"), `${data("3분의 2")} | ${asked("3분의 2")}`);
  check("[전자투표] '과반'을 꼭 절반과 하나 많은 수, 기권으로 확인한다", want("과반", "가운데 50 찬성").includes("과반이 아니다") && want("과반", "100 가운데 51").startsWith("가결된다") && want("과반", "15 기권").includes("PM에게"), `${data("과반")} | ${asked("과반")}`);
  check("[전자투표] '찬성, 반대, 기권 중 하나'를 바꿔 고를 때와 안건마다 따로 확인한다", want("기권 중 하나", "다음에 기권").includes("찬성은 풀린다") && want("기권 중 하나", "두 안건에서").includes("따로 저장") && want("기권 중 하나", "개발자 도구").includes("되지 않는다"), data("기권 중 하나"));
  check("[전자투표] '마치면 바꿀 수 없다'를 뒤로 가기와 두 기기로 확인한다", want("마치면 바꿀", "뒤로 가기").includes("그대로") && want("마치면 바꿀", "두 기기").includes("두 번 세지 않는다") && want("마치면 바꿀", "직전").includes("바꿀 수 있다"), `${data("마치면 바꿀")} | ${asked("마치면 바꿀")}`);
  check("[전자투표] '1주마다 1표'를 많은 주식과 합계로 확인한다", want("1주마다", "1,234,567주").startsWith("1,234,567표") && want("1주마다", "5주를 가진").includes("8표") && want("1주마다", "모두 판").includes("없다"), `${data("1주마다")} | ${asked("1주마다")}`);
  check("[전자투표] '모든 안건에 답하지 않으면'을 마지막, 가운데 하나가 빠진 때로 확인한다", want("모든 안건", "마지막 안건").includes("제출되지 않는다") && want("모든 안건", "모든 안건에 답함").startsWith("제출된다"), `${data("모든 안건")} | ${asked("모든 안건")}`);
  check("[전자투표] 여는 시각과 닫는 시각을 모두 확인하고, 그 사이의 새벽을 막지 않는다", want("10일 전 오전", "10일 전 08:59").includes("수 없다") && want("10일 전 오전", "03:00").includes("시각만 보고") && want("10일 전 오전", "전날 17:01").includes("수 없다"), `${data("10일 전 오전")} | ${asked("10일 전 오전")}`);
  check("[전자투표] 비밀 투표를 화면, 내려받은 파일, 네트워크 응답에서 확인한다", want("누가 어디에", "파일로").includes("함께 나오지 않는다") && want("누가 어디에", "네트워크 응답").includes("화면에서만") && asked("누가 어디에").includes("한 사람만"), `${data("누가 어디에")} | ${asked("누가 어디에")}`);
  check("[전자투표] 대리인을 위임장이 없을 때와 본인이 이미 투표했을 때로 확인한다", want("위임장", "올리지 않은").includes("할 수 없다") && want("위임장", "본인이 투표한 뒤").includes("두 번 세지") && asked("위임장").includes("본인과 대리인이 모두"), `${data("위임장")} | ${asked("위임장")}`);
  check("[전자투표] '투표하지 않은 주주에게 알림'을 이미 한 사람과 하다가 만 사람으로 확인한다", want("투표하지 않은", "먼저 투표한").includes("받지 않는다") && want("투표하지 않은", "마치지 않은").startsWith("받는다"), data("투표하지 않은"));
  check("[전자투표] '마감 전까지 바꿀 수 있다'를 마감 뒤, 여러 번, 바꾸다가 나간 때로 확인한다", want("서면 투표", "1분 뒤에").includes("바뀌지 않고") && want("서면 투표", "세 번").includes("한 번으로") && want("서면 투표", "나감").includes("그대로"), data("서면 투표"));
  check("[전자투표] '총회가 끝난 뒤 공개'를 주소로 들어간 때와 늦게 끝난 때로 확인한다", want("끝난 뒤 공개", "주소를 직접").includes("네트워크 응답") && want("끝난 뒤 공개", "예정한 시각").includes("끝날 때까지"), `${data("끝난 뒤 공개")} | ${asked("끝난 뒤 공개")}`);
  // (전자투표 점검 끝)
  const browser = await chromium.launch();
  try {
    {
      const pg = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      await pg.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
      await pg.locator("button", { hasText: "기획서" }).first().click();
      await pg.getByRole("button", { name: "기획서 수정" }).click();
      const now = project.spec.replace("3번 틀리면 30분", "5번 틀리면 10분").replace("- 결과는 총회가 끝난 뒤 공개한다.\n", "") + "\n- 해외 주주는 영어 화면을 본다.";
      await pg.getByRole("textbox", { name: "기획서", exact: true }).fill(now);
      const box = pg.getByLabel("바뀌는 요구사항");
      const text = await box.innerText();
      check("[전자투표] 기획서를 고치면 바뀐 문장을 앞뒤로 짝지어 보여 준다", /1개는 바뀌고, 1개는 새로 생기고, 1개는 사라집니다/.test(text) && /바뀜: 본인 인증을 3번 틀리면.* → 본인 인증을 5번 틀리면/.test(text) && text.includes("+ 해외 주주는") && text.includes("− 결과는 총회가"), text);
      await pg.getByRole("textbox", { name: "기획서", exact: true }).fill(project.spec.replace("3번 틀리면 30분", "5번 틀리면 10분"));
      check("[전자투표] 한 문장만 고치면 바뀐 것만 말한다", /그대로, 1개는 바뀝니다\./.test(await box.innerText()) && !/사라|생기/.test(await box.innerText()), await box.innerText());
      await pg.close();
    }
    {
      const pg = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      await pg.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
      await pg.locator("button", { hasText: "기획서" }).first().click();
      await pg.getByRole("button", { name: "기획서 수정" }).click();
      await pg.getByRole("textbox", { name: "기획서", exact: true }).fill(project.spec.replace("- 투표를 마치면 바꿀 수 없다.", "- 투표를 마친 뒤에도 마감 전까지 바꿀 수 있다.").replace("- 주식 1주마다 1표를 준다.", "- 외국인은 여권으로 인증한다."));
      const text = await pg.getByLabel("바뀌는 요구사항").innerText();
      check("[전자투표] 같은 자리에서 뒤집힌 규칙은 바뀐 것으로, 다른 내용은 새로 생긴 것으로 보여 준다", text.includes("바뀜: 투표를 마치면 바꿀 수 없다. → 투표를 마친 뒤에도") && text.includes("+ 외국인은 여권으로") && text.includes("− 주식 1주마다"), text);
      await pg.close();
    }
    // (전자투표 화면 끝)
  } finally { await browser.close(); }
}

async function moving() {
  // ── 이사 견적: 층마다 붙는 요금과 TC 엑셀 왕복 ──
  const p = await create({ name: "이사 시험", domain: "custom", domainName: "이사", platforms: ["Android"], targetUrl: "", spec: "# 이사 견적 앱\n## 견적\n- 짐 사진을 5장 이상 올려야 견적을 신청할 수 있다.\n- 신청하면 최대 5곳의 업체에서 견적을 받는다.\n- 사다리차 비용은 5층까지 8만원이고, 한 층마다 1만원을 더한다.\n- 손 없는 날에는 요금이 20% 오른다.\n- 5톤 트럭 한 대를 넘는 짐은 방문 견적만 가능하다.\n## 계약\n- 계약금은 총액의 10%이고 나머지는 이사 당일에 낸다.\n- 이사 2일 전까지 취소하면 계약금을 돌려준다. 하루 전에 취소하면 돌려주지 않는다.\n- 업체가 당일에 취소하면 계약금의 두 배를 돌려준다.\n- 이사 날짜는 한 번만 바꿀 수 있다.\n## 이사 뒤\n- 파손 신고는 이사 후 14일 안에 사진과 함께 해야 한다.\n- 이사를 마친 고객만 후기를 쓸 수 있다.\n- 업체 전화번호는 계약한 뒤에만 보인다." });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[이사] '5층까지 8만원, 한 층마다 1만원'을 6층과 10층의 금액으로 확인한다", want("사다리차", "6층").includes("90,000원") && want("사다리차", "10층").includes("130,000원") && !by("사다리차").some((x) => x.expected.includes("허용되지")) && !asked("사다리차").includes("벗어나면"), `${data("사다리차")} | ${asked("사다리차")}`);
  check("[이사] '최대 5곳에서 견적'을 여섯 번째 업체, 동시에 보냄, 하나도 없음으로 확인한다", want("최대 5곳", "다른 업체가").includes("5개만") && want("최대 5곳", "동시에").includes("넘지 않는다") && want("최대 5곳", "아무 업체도").includes("PM에게") && asked("최대 5곳").includes("한 곳도"), `${data("최대 5곳")} | ${asked("최대 5곳")}`);
  check("[이사] '손 없는 날 20%'를 금액과 날짜를 바꾼 때로 확인한다", want("손 없는", "1,000,000원, 손 없는 날").includes("1,200,000원") && want("손 없는", "아닌 날").startsWith("1,000,000원") && want("손 없는", "바꿈").includes("1,200,000원"), `${data("손 없는")} | ${asked("손 없는")}`);
  check("[이사] '한 대를 넘는 짐'을 0대가 아니라 꽉 찬 짐과 조금 넘는 짐으로 확인한다", want("5톤", "꽉 차는").includes("아니어도") && want("5톤", "상자 하나만큼").includes("방문 견적만") && !/^[012]대$/m.test(data("5톤").replaceAll(" / ", "\n")), `${data("5톤")} | ${asked("5톤")}`);
  check("[이사] 계약금과 나머지를 더하면 총액과 같은지 확인한다", want("계약금은", "1,000,000원").includes("100,000원이고, 나머지는 900,000원") && want("계약금은", "999,999원").includes("꼭 999,999원") && want("계약금은", "내지 않음").includes("남은 금액"), `${data("계약금은")} | ${asked("계약금은")}`);
  check("[이사] '2일 전까지 돌려준다'를 2일 전 밤 23:59와 하루 전 0시로 확인한다", want("2일 전까지", "23:59").includes("돌려받는다") && want("2일 전까지", "00:00").includes("돌려받지 못한다") && asked("2일 전까지").includes("당일에 취소하면"), `${data("2일 전까지")} | ${asked("2일 전까지")}`);
  check("[이사] '업체가 취소하면 두 배'를 금액과 고객이 취소한 때로 확인한다", want("두 배", "업체가 당일에").includes("200,000원") && want("두 배", "고객이 당일에").includes("받지 않는다"), `${data("두 배")} | ${asked("두 배")}`);
  check("[이사] '한 번만 바꿀 수 있다'를 두 번째와 바꾸다가 그만둔 때로 확인한다", want("이사 날짜", "두 번째로").includes("앞의 것이 남는다") && want("이사 날짜", "나감").includes("세지 않는다") && asked("이사 날짜").includes("두 번째로"), `${data("이사 날짜")} | ${asked("이사 날짜")}`);
  check("[이사] '14일 안에 사진과 함께'를 기한과 사진 둘 다로 확인한다", want("파손 신고", "14일째").includes("접수된다") && want("파손 신고", "15일째").includes("되지 않는다") && want("파손 신고", "사진 없음").includes("필요하다"), `${data("파손 신고")} | ${asked("파손 신고")}`);
  check("[이사] '계약한 뒤에만 보인다'를 네트워크 응답과 다른 업체로 확인한다", want("전화번호", "네트워크 응답").includes("아예") && want("전화번호", "다른 곳과").includes("한 곳의 것만") && asked("전화번호").includes("취소한 뒤에도"), `${data("전화번호")} | ${asked("전화번호")}`);
  check("[이사] '이사를 마친 고객만 후기'를 예약만 한 사람, 취소한 사람, 남의 번호로 확인한다", want("후기", "아직 오지 않은").includes("수 없다") && want("후기", "취소한 고객").includes("수 없다") && want("후기", "다른 사람의").includes("수 없다") && want("후기", "이사를 마친").includes("쓸 수 있다"), `${data("후기")} | ${asked("후기")}`);
  check("[이사] 기획서에 없는 안내 문구를 기대 결과로 지어내지 않는다", !project.tcs.some((x) => /까닭이 보인다|횟수가 보인다|마감됐다는/.test(x.expected)), want("이사 날짜", "첫 번째로"));
  check("[이사] 날짜를 바꿀 때의 차액을 자연스러운 문장으로 묻는다", asked("손 없는").includes("바꾸면 오른 만큼 더 내는지 정해 주세요"), asked("손 없는"));
  // (이사 점검 끝)
  const browser = await chromium.launch();
  try {
    const pg = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    let said = "";
    let yes = false;
    pg.on("dialog", (d) => { said = d.message(); return yes ? d.accept() : d.dismiss(); });
    await pg.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await pg.locator(".step").nth(3).click();
    const csv = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=tc-csv`)).text();
    const cols = csv.split(/\r?\n/)[0].replace("\uFEFF", "").split(",");
    const row = (o) => cols.map((c) => `"${o[c] ?? ""}"`).join(",");
    const bring = async (rows, ok = false) => {
      [said, yes] = ["", ok];
      await pg.getByLabel("엑셀에서 고친 파일").setInputFiles({ name: "tc.csv", mimeType: "text/csv", buffer: Buffer.from([cols.join(","), ...rows.map(row)].join("\r\n")) });
      await wait(p, () => !!said);
      if (ok) await pg.getByText(/건을 추가했습니다/).last().waitFor();
      return said;
    };
    const first = project.tcs[0];
    const told = await bring([{ "TC-ID": first.id, "테스트 데이터": "사진 3장", ...Object.fromEntries([["REQ-ID", first.reqId], ["플랫폼", first.platform], ["대분류", first.depth1], ["중분류", first.depth2], ["소분류", first.depth3], ["테스트 유형", first.type], ["우선순위", first.priority], ["리스크", first.risk], ["사전 조건", first.precondition], ["기대 결과", "신청되지 않는다"], ["비고", first.note]]) }]);
    check("[이사] 엑셀을 가져오기 전에 무엇이 무엇으로 바뀌는지 보여 준다", told.includes(`테스트 데이터: ${first.testData} → 사진 3장`) && told.includes("→ 신청되지 않는다") && told.includes("→ (빈칸)"), told);
    const lost = await bring([{ "테스트 데이터": "요구사항 없는 줄", "기대 결과": "무엇" }]);
    check("[이사] 요구사항을 비운 새 줄은 REQ-001에 붙이지 않고 알려 준다", lost.includes("2번째 줄의 REQ-ID를 적어 주세요") && (await p.get()).project.tcs.length === project.tcs.length, lost.split("\n").at(-1));
    await bring([{ "REQ-ID": reqOf("두 배").toLowerCase(), "우선순위": "높음", "테스트 데이터": "업체가 전날 취소", "테스트 절차": "1. 취소한다", "기대 결과": "돌려받은 금액을 기록한다" }], true);
    const made = (await p.get()).project.tcs.at(-1);
    check("[이사] 엑셀에 한글 우선순위와 소문자 REQ를 적어도 알아듣는다", made.priority === "High" && made.reqId === reqOf("두 배") && made.testData === "업체가 전날 취소", JSON.stringify([made.priority, made.reqId]));
    await p.act("addTc", { patch: { reqId: reqOf("후기") } });
    const own = (await p.get()).project.tcs.at(-1);
    check("[이사] 새 TC의 대분류는 첫 TC가 아니라 같은 요구사항의 것을 따른다", own.depth1 === "이사 뒤" && own.reqId === reqOf("후기"), own.depth1);
    await bring([{ "REQ-ID": reqOf("두 배"), "테스트 데이터": "업체가 두 번 취소", "테스트 절차": "1. 취소한다", "기대 결과": "한 번만 받는다" }], true);
    const sheeted = (await p.get()).project.tcs.at(-1);
    check("[이사] 엑셀로 추가한 TC의 대분류도 같다", sheeted.depth1 === "계약", sheeted.depth1);
    yes = true;
    await pg.getByRole("button", { name: "+ TC 추가" }).click();
    const drawer = pg.locator(".drawer");
    await drawer.locator("select").first().selectOption(reqOf("두 배"));
    const [big, mid] = [await drawer.getByLabel("대분류").inputValue(), await drawer.getByLabel("중분류").inputValue()];
    await drawer.getByLabel("중분류").fill("내가 쓴 분류");
    await drawer.locator("select").first().selectOption(reqOf("후기"));
    check("[이사] 새 TC의 REQ를 바꾸면 분류도 따라 바뀌고, 직접 쓴 분류는 그대로 둔다", big === "계약" && mid.includes("두 배") && (await drawer.getByLabel("중분류").inputValue()) === "내가 쓴 분류", `${big} › ${mid}`);
    // (이사 화면 끝)
  } finally { await browser.close(); }
}

async function kidsCafe() {
  // ── 키즈카페: 이용 시간·보호자 규칙과 휴대폰으로 하는 수동 실행 ──
  const p = await create({ name: "키즈 시험", domain: "custom", domainName: "키즈카페", platforms: ["Android"], targetUrl: "", spec: "# 키즈카페 입장 앱\n## 입장\n- 기본 이용 시간은 2시간이고, 넘으면 10분마다 1,000원을 더 받는다.\n- 어린이는 보호자와 함께 와야 입장할 수 있다.\n- 보호자 한 명이 어린이 세 명까지 데려올 수 있다.\n- 12개월 미만 아기는 무료이다.\n- 미끄럼 방지 양말이 없으면 매장에서 사야 한다.\n- 안전 동의서는 1년에 한 번 쓴다.\n## 이용\n- 나갔다가 30분 안에 돌아오면 다시 입장할 수 있다.\n- 음료 쿠폰은 입장한 날에만 쓸 수 있다.\n- 정원이 차면 대기 번호를 준다." });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[키즈] '2시간 넘으면 10분마다 1,000원'을 2시간 10분과 30분의 금액으로 확인한다", want("기본 이용 시간", "2시간 10분").startsWith("1,000원") && want("기본 이용 시간", "2시간 30분").startsWith("3,000원") && want("기본 이용 시간", "2시간 1분").includes("PM에게"), `${data("기본 이용 시간")} | ${asked("기본 이용 시간")}`);
  check("[키즈] 보호자와 함께 와야 하는 입장을 혼자, 형제끼리로 확인한다", want("보호자와 함께", "혼자 온").includes("할 수 없다") && want("보호자와 함께", "둘이 온").includes("세지 않는다") && asked("보호자와 함께").includes("먼저 나가면"), `${data("보호자와 함께")} | ${asked("보호자와 함께")}`);
  check("[키즈] '보호자 한 명에 세 명까지'를 보호자가 두 명일 때까지 확인한다", want("보호자 한 명이", "보호자 2명, 어린이 6명").includes("수 있다") && want("보호자 한 명이", "보호자 2명, 어린이 7명").includes("수 없다") && want("보호자 한 명이", "1명 더 옴").includes("앞서 온"), `${data("보호자 한 명이")} | ${asked("보호자 한 명이")}`);
  check("[키즈] '12개월 미만 무료'를 생일 하루 전과 당일, 예약한 뒤 자란 때로 확인한다", want("12개월 미만", "내일 12개월").startsWith("무료") && want("12개월 미만", "오늘 12개월").startsWith("요금") && !asked("12개월 미만").includes("벗어나면") && asked("12개월 미만").includes("무엇으로"), `${data("12개월 미만")} | ${asked("12개월 미만")}`);
  check("[키즈] '양말이 없으면 사야 한다'를 가져온 사람과 한 명만 없는 때로 확인한다", want("양말", "가져온").includes("않아도 된다") && want("양말", "한 명만").includes("1개 값만") && asked("양말").includes("다 떨어지면"), `${data("양말")} | ${asked("양말")}`);
  check("[키즈] '동의서는 1년에 한 번'을 1년이 되기 하루 전과 지난 다음 날로 확인한다", want("동의서", "하루 전").includes("않아도 된다") && want("동의서", "지난 다음 날").includes("다시 쓴다") && want("동의서", "내용이 바뀜").includes("PM에게"), `${data("동의서")} | ${asked("동의서")}`);
  check("[키즈] '30분 안에 돌아오면'을 1초 차이와 표를 넘겨준 사람으로 확인한다", want("나갔다가", "1초 전에").includes("입장할 수 있다") && want("나갔다가", "1초가 지나").includes("할 수 없다") && want("나갔다가", "다른 사람").includes("할 수 없다") && asked("나갔다가").includes("이용 시간이 흐르는지"), `${data("나갔다가")} | ${asked("나갔다가")}`);
  check("[키즈] '입장한 날에만 쓰는 쿠폰'을 밤 23:59, 다음 날 0시, 캡처한 화면으로 확인한다", want("음료 쿠폰", "23:59").includes("쓸 수 있다") && want("음료 쿠폰", "다음 날 00:00").includes("쓸 수 없다") && want("음료 쿠폰", "캡처한").includes("쓸 수 없다"), `${data("음료 쿠폰")} | ${asked("음료 쿠폰")}`);
  check("[키즈] 대기 번호를 한 자리 남은 때, 한 명 나간 때, 동시에 온 때로 확인한다", want("대기 번호", "1명 모자람").includes("받지 않는다") && want("대기 번호", "한 명이 나감").includes("1번만") && want("대기 번호", "동시에").includes("같은 번호를") && asked("대기 번호").includes("오지 않으면"), `${data("대기 번호")} | ${asked("대기 번호")}`);
  check("[키즈] 추가 요금 단위를 못 채운 때를 한 번만 묻는다", asked("기본 이용 시간").split(" | ").length === 1 && asked("기본 이용 시간").includes("다 채우지"), asked("기본 이용 시간"));
  // (키즈 점검 끝)
  const browser = await chromium.launch();
  try {
    const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
    const pg = await phone.newPage();
    pg.on("dialog", (d) => d.accept());
    await pg.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await pg.locator(".step").nth(4).tap();
    await pg.getByRole("button", { name: /수동 실행$/ }).tap();
    const pass = pg.getByRole("button", { name: "PASS", exact: true });
    await pass.waitFor();
    check("[키즈] 휴대폰에서는 Alt와 Ctrl+V 안내를 보이지 않는다", !(await pg.getByText("Alt+1·2·3으로도").isVisible()) && !(await pg.getByText("Ctrl+V로 붙여도").isVisible()), "감춤");
    const inside = async (el) => { const b = await el.boundingBox(); return !!b && b.y >= 0 && b.y + b.height <= 780; };
    await pg.locator("h3", { hasText: project.tcs[0].id }).evaluate((e) => scrollTo(0, scrollY + e.getBoundingClientRect().top - 110));
    const size = await pass.boundingBox();
    check("[키즈] 휴대폰에서 TC를 읽는 동안에도 판정 버튼이 보이고 누르기 쉽다", (await inside(pass)) && (await inside(pg.getByRole("button", { name: "BLOCKED", exact: true }))) && size.height >= 48 && size.width >= 90, `${Math.round(size.width)}×${Math.round(size.height)}`);
    const order = (await p.get()).project.runs[0].tcIds;
    const title = (i) => pg.locator("#record h3", { hasText: order[i] });
    await pg.getByLabel("실제 결과").scrollIntoViewIfNeeded();
    await pass.tap();
    await title(1).waitFor();
    await pg.waitForTimeout(300);
    const top = (await title(1).boundingBox()).y;
    check("[키즈] 휴대폰에서 기록하면 다음 TC의 처음부터 보인다", top > 0 && top < 250, `제목 위치 ${Math.round(top)}`);
    await pg.getByRole("row", { name: `${order[3]} 열기` }).tap();
    await title(3).waitFor();
    await pg.waitForTimeout(300);
    check("[키즈] 휴대폰에서 목록의 TC를 누르면 그 TC로 옮겨 간다", (await title(3).boundingBox()).y < 250 && (await inside(title(3))), "옮김");
    await p.act("finishManualRun", { runId: (await p.get()).project.runs[0].id });
    await pg.reload({ waitUntil: "networkidle" });
    await pg.locator(".step").nth(4).tap();
    await pg.getByRole("button", { name: /수동 실행$/ }).tap();
    await pass.waitFor();
    await pg.waitForTimeout(500);
    check("[키즈] 휴대폰에서 수동 실행을 시작하면 바로 첫 TC가 보인다", (await inside(title(0))) && (await inside(pass)), "보임");
    await pg.getByRole("button", { name: "FAIL", exact: true }).tap();
    const ask = pg.getByText("무엇이 달랐는지, 왜 진행하지 못했는지");
    await ask.waitFor();
    await pg.waitForTimeout(300);
    const [told, below] = [await ask.boundingBox(), await pass.boundingBox()];
    check("[키즈] 휴대폰에서 이유 없이 FAIL을 누르면 적을 칸과 안내가 버튼에 가리지 않는다", told.y > 100 && told.y + told.height < below.y && (await inside(pg.getByLabel("실제 결과"))), `안내 ${Math.round(told.y)} / 버튼 ${Math.round(below.y)}`);
    // (키즈 화면 끝)
  } finally { await browser.close(); }
}

async function lostFound() {
  // ── 지하철 유실물 센터: 보관·전달 규칙과 결과 리포트 ──
  const p = await create({ name: "유실물 시험", domain: "custom", domainName: "유실물", platforms: ["Android"], targetUrl: "", spec: "# 지하철 유실물 센터 앱\n## 신고\n- 잃어버린 날과 노선을 입력해야 신고할 수 있다.\n- 비슷한 물건이 들어오면 신고한 사람에게 알린다.\n- 신고는 30일이 지나면 자동으로 끝난다.\n- 지갑과 휴대폰은 목록에 사진 대신 \"직접 문의\"라고 표시한다.\n## 찾기\n- 물건을 찾을 때 신분증을 보여 줘야 한다.\n- 다른 사람이 대신 찾으려면 위임 번호 6자리를 알려 줘야 한다.\n- 위임 번호는 발급 후 24시간 동안 쓸 수 있다.\n## 보관\n- 물건은 7일 동안 역에서 보관한 뒤 경찰서로 넘긴다.\n- 음식물은 당일에 버린다.\n- 현금이 10만원 이상 든 물건은 바로 경찰서로 넘긴다.\n- 택배로 받으면 배송비는 받는 사람이 낸다." });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[유실물] '10만원 이상 든 물건은 넘긴다'에서 적은 돈을 오류로 보지 않는다", want("현금이", "99,999원").includes("해당하지 않아") && want("현금이", "100,000원").includes("조건에 해당한다") && !by("현금이").some((x) => x.expected.includes("허용")), by("현금이").map((x) => x.expected.slice(0, 30)).join(" / "));
  check("[유실물] '7일 보관한 뒤 경찰서로'를 하루 전, 지난 다음 날, 그 사이에 찾아간 물건으로 확인한다", want("7일 동안", "하루 전").includes("역에 있고") && want("7일 동안", "다음 날").includes("경찰서에 있다고") && want("7일 동안", "찾아간").includes("넘기지 않는다"), `${data("7일 동안")} | ${asked("7일 동안")}`);
  check("[유실물] 날과 노선을 하나씩 비우고, 내일 날짜도 넣어 본다", want("잃어버린 날", "노선만").includes("잃어버린 날이 빠졌다") && want("잃어버린 날", "잃어버린 날만").includes("노선이 빠졌다") && want("잃어버린 날", "내일 날짜").includes("되지 않는다"), `${data("잃어버린 날")} | ${asked("잃어버린 날")}`);
  check("[유실물] '비슷한 물건이 들어오면'을 종류가 다른 물건과 먼저 들어온 물건으로 확인한다", want("비슷한 물건", "종류가 다른").includes("알리지 않는다") && want("비슷한 물건", "어제 들어온").includes("PM에게") && asked("비슷한 물건").includes("무엇이 같아야"), `${data("비슷한 물건")} | ${asked("비슷한 물건")}`);
  check("[유실물] 사진을 감춘 물건을 상세 화면, 알림, 네트워크 응답에서도 확인한다", want("지갑과", "네트워크 응답").includes("주소가 들어 있지") && want("지갑과", "우산").startsWith("사진이 보이고") && want("지갑과", "휴대폰 하나").includes("직접 문의"), data("지갑과"));
  check("[유실물] 신분증 확인을 이름이 다른 때와 신분증을 잃어버린 때로 확인한다", want("신분증을", "이름과 다른").includes("없다") && want("신분증을", "잃어버려").includes("PM에게") && asked("신분증을").includes("어린이나 외국인"), `${data("신분증을")} | ${asked("신분증을")}`);
  check("[유실물] 위임 번호를 다른 물건의 번호, 이미 쓴 번호, 0으로 시작하는 번호로 확인한다", want("위임 번호 6자리", "다른 물건").includes("없다") && want("위임 번호 6자리", "이미 한 번").includes("없다") && want("위임 번호 6자리", "0으로 시작").includes("6자리로 보이고") && asked("위임 번호 6자리").includes("여러 번 틀리면"), `${data("위임 번호 6자리")} | ${asked("위임 번호 6자리")}`);
  check("[유실물] '음식물은 당일에 버린다'를 늦은 밤과 가방 안에 든 때로 확인한다", want("음식물", "23:50").includes("PM에게") && want("음식물", "가방 안에").includes("가방은 보관") && want("음식물", "다음 날").includes("버렸다고"), `${data("음식물")} | ${asked("음식물")}`);
  check("[유실물] 택배비를 직접 받을 때와 방법을 바꾼 때로 확인한다", want("택배로", "직접 가서").includes("붙지 않는다") && want("택배로", "바꿈").includes("사라진다"), `${data("택배로")} | ${asked("택배로")}`);
  check("[유실물] 절차에 '노선만 입력으로 수행한다' 대신 '노선만 입력한다'로 적는다", by("잃어버린 날").some((x) => x.steps.includes("노선만 입력한다")) && by("지갑과").some((x) => x.steps.includes("지갑 하나를 등록한다")) && !project.tcs.some((x) => /(입력|등록)으로 수행/.test(x.steps)), by("잃어버린 날")[1]?.steps.split("\n")[1]);
  // (유실물 점검 끝)
  const browser = await chromium.launch();
  try {
    const run = (await p.act("startManualRun")).project.runs[0];
    const said = { 0: ["FAIL", "앱이 꺼짐"], 1: ["FAIL", "안내가 없음"], 2: ["BLOCKED", "경찰서 연동이 아직 없음"], 3: ["BLOCKED", "경찰서 연동이 아직 없음"], 4: ["BLOCKED", "시험용 신분증이 없음"] };
    for (const [i, tcId] of run.tcIds.entries()) await p.act("recordManual", { runId: run.id, tcId, status: said[i]?.[0] ?? "PASS", message: said[i]?.[1] ?? "" });
    await p.act("finishManualRun", { runId: run.id });
    const html = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=report-html`)).text();
    const paper = await browser.newPage({ viewport: { width: 800, height: 1000 } });
    await paper.setContent(html);
    const text = await paper.locator("body").innerText();
    await paper.emulateMedia({ media: "print" });
    const look = await paper.evaluate(() => ({ color: getComputedStyle(document.querySelector(".bar i")).getPropertyValue("print-color-adjust"), keep: getComputedStyle([...document.querySelectorAll("h2")].at(-1)).breakAfter, head: getComputedStyle(document.querySelector("thead")).display }));
    check("[유실물] 리포트를 인쇄하면 막대 색이 남고, 제목과 표가 떨어지지 않으며, 누르라는 안내가 없다", look.color === "exact" && look.keep === "avoid" && look.head === "table-header-group" && text.includes("펼쳐집니다") && !(await paper.locator("body").innerText()).includes("펼쳐집니다"), JSON.stringify(look));
    await paper.emulateMedia({ media: "screen" });
    await paper.setViewportSize({ width: 390, height: 800 });
    check("[유실물] 휴대폰에서 연 리포트에는 표의 첫 TC가 빠지지 않는다", (await paper.locator("table.t").last().locator("tbody tr").first().isVisible()) && !(await paper.locator("table.t").last().locator("thead").isVisible()), "보임");
    check("[유실물] 리포트 첫 줄에서 가장 급한 결함이 몇 건인지 알린다", /실패 2건을 고쳐야 합니다\. 이 가운데 1건은 가장 급한\(Critical\) 결함입니다/.test(text), text.split("\n").find((l) => l.includes("고쳐야")));
    const block = text.slice(text.indexOf("확인하지 못한 이유"));
    check("[유실물] 리포트에 확인하지 못한 이유를 묶어 보여 준다", text.includes("확인하지 못한 이유") && block.includes("2건 · TC-003, TC-004") && block.indexOf("경찰서 연동") < block.indexOf("시험용 신분증"), block.slice(0, 120).replaceAll("\n", " "));
    check("[유실물] 리포트의 결함에 뜻 없는 '기본 조건'을 적지 않는다", !/사전 조건\n기본 조건/.test(text), "없음");
    const rows = await paper.locator("table.t").last().innerText();
    check("[유실물] 리포트의 TC 목록에서 요구사항이 '…'로 잘리지 않는다", rows.includes('"직접 문의"라고 표시한다') && !rows.includes("…"), rows.split("\n").find((l) => l.includes("…")) ?? "없음");
    check("[유실물] 리포트를 인쇄할 때 종이 여백이 있다", /@page\s*\{\s*margin:\s*14mm/.test(html), "14mm");
    // (유실물 화면 끝)
  } finally { await browser.close(); }
}

async function garage() {
  // ── 자동차 정비소: PM이 메신저로 보낸 답 읽기와 견적·보증 규칙 ──
  const { readReply, answerStatus } = await import("../src/lib/answers.ts");
  const asks = Array.from({ length: 8 }, (_, i) => ({ id: `Q-0${i + 1}`, question: `${i + 1}번째 물음은 무엇인가요?` }));
  const read = (text) => { const r = readReply(text, asks); return r.answers.map((a) => `${a.id.slice(-1)}=${a.answer.replaceAll("\n", "/")}`).join(" "); };
  const p = await create({ name: "정비소 시험", domain: "custom", domainName: "자동차 정비", platforms: ["Android"], targetUrl: "", spec: "# 자동차 정비소 앱\n## 예약\n- 정비 예약은 30분 단위로 받는다.\n- 예약 2시간 전까지 무료로 취소할 수 있다.\n- 차량 번호를 입력하면 지난 정비 기록을 불러온다.\n## 견적\n- 견적 금액은 부품값과 공임을 더한 금액이다.\n- 견적보다 10% 넘게 비싸지면 고객에게 먼저 동의를 받는다.\n- 동의하지 않으면 정비를 시작하지 않는다.\n- 부품이 없으면 도착 예정일을 알려 준다.\n## 정비 뒤\n- 엔진오일은 10,000km 또는 1년마다 교체 알림을 보낸다.\n- 정비가 끝나면 사진 3장 이상을 올려야 완료할 수 있다.\n- 교체한 부품은 6개월 또는 10,000km까지 무상으로 보증한다.\n- 차를 3일 넘게 찾아가지 않으면 하루 1만원의 보관료를 받는다." });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[정비소] 'Q-01, Q-03:', '1번 3번은', '1~3번은'처럼 묶어 보낸 답을 문의마다 넣는다", read("Q-01, Q-03: 같은 문구요") === "1=같은 문구요 3=같은 문구요" && read("1번 3번은 막아 주세요") === "1=막아 주세요 3=막아 주세요" && read("1~3번은 막아 주세요") === "1=막아 주세요 2=막아 주세요 3=막아 주세요" && read("4번 5번 둘 다 5천원") === "4=둘 다 5천원 5=둘 다 5천원" && read("3번 5번까지 됩니다") === "3=5번까지 됩니다" && read("1,000원 이상만 됩니다") === "", read("1번이랑 2번은 같은 문구요"));
  check("[정비소] 카카오톡에서 복사하거나 내보낸 대화에서도 답을 읽는다", read("--------------- 2026년 12월 23일 수요일 ---------------\n[피엠] [오후 3:21] 1번 막아 주세요\n[피엠] [오후 3:22] 문구는 그대로요\n[피엠] [오후 3:23] 2번은 허용") === "1=막아 주세요/문구는 그대로요 2=허용" && read("2026. 12. 23. 오후 3:21, 피엠 : 1번 막아 주세요") === "1=막아 주세요", read("[피엠] [오후 3:21] 1번 막아 주세요"));
  check("[정비소] 번호에 딸린 '는', '질문은', '에 대한 답:'을 답에 넣지 않는다", read("Q-04는 5천원") === "4=5천원" && read("Q4에 대한 답: 5천원") === "4=5천원" && read("4번 질문은 5천원이요") === "4=5천원이요" && read("4번 문의: 5천원") === "4=5천원" && read("4번 은행 계좌로 돌려줍니다") === "4=은행 계좌로 돌려줍니다", read("Q-04는 5천원"));
  check("[정비소] '①', '(2)'로 매긴 번호를 읽는다", read("① 막아 주세요\n② 허용\n(3) 5천원") === "1=막아 주세요 2=허용 3=5천원", read("① 막아 주세요\n② 허용"));
  check("[정비소] 답 안에 적은 '1) 2)' 목록을 다른 문의의 답으로 보지 않는다", read("Q-05\n1) 취소를 막는다\n2) 문구를 띄운다\nQ-06 5천원") === "5=1) 취소를 막는다/2) 문구를 띄운다 6=5천원" && read("1. 막아 주세요\n2) 허용") === "1=막아 주세요 2=허용", read("Q-05\n1) 취소를 막는다\n2) 문구를 띄운다"));
  check("[정비소] 한 줄에 이어 쓴 두 답을 나눈다", read("1번 막아 주세요. 2번은 허용입니다") === "1=막아 주세요. 2=허용입니다" && read("Q-01: 막아요 Q-02: 허용") === "1=막아요 2=허용" && read("1번 비밀번호는 5번 틀리면 잠급니다") === "1=비밀번호는 5번 틀리면 잠급니다", read("1번 막아 주세요. 2번은 허용입니다"));
  check("[정비소] '나머지는 기획서대로'와 인사말을 앞 문의의 답에 붙이지 않는다", read("1번 막아 주세요\n\n나머지는 기획서대로 해주세요\n감사합니다!") === "1=막아 주세요" && readReply("1번 막아요\n나머지는 기획서대로 해주세요", asks).rest[0] === "나머지는 기획서대로 해주세요", read("1번 막아 주세요\n나머지는 기획서대로"));
  check("[정비소] '위와 같아요', '1번과 동일'을 가리킨 답으로 바꿔 넣는다", read("1번 막아 주세요\n3번 위와 같아요\n4번 1번과 동일합니다") === "1=막아 주세요 3=막아 주세요 4=막아 주세요", read("1번 막아요\n3번 위와 같아요"));
  check("[정비소] '내일까지 알려 드릴게요', 'QA에서 정해 주세요', '기존과 동일'을 답이 된 것으로 세지 않는다", ["내일까지 알려 드릴게요", "금요일 회의에서 정하고 공유드릴게요", "QA에서 정해 주세요", "기존과 동일", "기존과 동일합니다", "위와 동일"].every((x) => answerStatus("어떤 문구인가요?", x) === "open") && ["고객에게 문자로 알려 드립니다", "예약 하루 전에 다시 알려 줍니다", "기존 회원은 그대로 둔다", "기존 예약은 막지 않습니다", "앞자리 3개만 보여 줍니다"].every((x) => answerStatus("어떤 문구인가요?", x) === "answered"), ["내일까지 알려 드릴게요", "기존과 동일", "기존 예약은 막지 않습니다", "기존 회원은 그대로 둔다", "앞자리 3개만 보여 줍니다", "고객에게 문자로 알려 드립니다"].map((x) => answerStatus("어떤 문구인가요?", x)).join(","));
  check("[정비소] '10% 넘게 비싸지면 동의를 받는다', '3일 넘으면 보관료를 받는다'를 벗어났을 때의 문구를 묻지 않는다", !asked("10% 넘게").includes("벗어나면") && !asked("3일 넘게").includes("벗어나면"), `${asked("10% 넘게")} | ${asked("3일 넘게")}` || "묻지 않음");
  check("[정비소] '2시간 전까지 무료 취소'를 1분 지난 때와 화면을 열어 둔 때로 확인한다", want("무료로 취소", "꼭 2시간").includes("0원") && want("무료로 취소", "1분 지나").includes("무료로 취소되지 않는다") && !by("무료로 취소").some((x) => x.expected.includes("실패 안내")) && asked("무료로 취소").includes("수수료가 얼마"), `${data("무료로 취소")} | ${asked("무료로 취소")}`);
  check("[정비소] '30분 단위 예약'을 10:15와 바뀐 요청으로 확인한다", want("30분 단위", "그다음 시각 10:30").includes("둘 다") && want("30분 단위", "10:15").includes("고를 수 없다") && want("30분 단위", "바꾼 예약 요청").includes("예약되지 않는다"), `${data("30분 단위")} | ${asked("30분 단위")}`);
  check("[정비소] 차량 번호로 남의 정비 기록이 보이는지 확인한다", want("차량 번호를", "다른 사람의").includes("PM에게") && want("차량 번호를", "없는 차량").includes("다른 기록이 보이지") && asked("차량 번호를").includes("본인 것이 아닌"), `${data("차량 번호를")} | ${asked("차량 번호를")}`);
  check("[정비소] '부품값과 공임을 더한 금액'을 계산한 값으로 확인한다", want("더한 금액", "35,000원, 공임").includes("55,000원") && want("더한 금액", "2개, 공임").includes("90,000원") && asked("더한 금액").includes("부가세"), `${data("더한 금액")} | ${asked("더한 금액")}`);
  check("[정비소] 동의하지 않은 것과 아직 답이 없는 것을 나눠 확인한다", want("동의하지", "답이 없음").includes("시작할 수 없다") && want("동의하지", "다시 동의").includes("PM에게") && asked("동의하지").includes("얼마나 기다리는지"), `${data("동의하지")} | ${asked("동의하지")}`);
  check("[정비소] 부품이 모자랄 때와 도착할 날을 모를 때를 확인한다", want("부품이 없으면", "1개만 있음").includes("예정일이 보인다") && want("부품이 없으면", "아직 모르는").includes("PM에게") && want("부품이 없으면", "부품이 있음").includes("보이지 않는다"), `${data("부품이 없으면")} | ${asked("부품이 없으면")}`);
  check("[정비소] '10,000km 또는 1년마다'를 먼저 찬 쪽과 둘 다 모자란 때로 확인한다", want("엔진오일", "10,000km, 1개월").includes("온다") && want("엔진오일", "100km, 1년").includes("온다") && want("엔진오일", "9,999km, 11개월").includes("오지 않는다") && want("엔진오일", "교체를 마침").includes("다시 세고"), `${data("엔진오일")} | ${asked("엔진오일")}`);
  check("[정비소] '6개월 또는 10,000km까지 보증'에서 하나만 지난 때를 PM에게 묻는다", want("무상으로", "9,999km").includes("무상으로 보증된다") && want("무상으로", "1개월, 10,001km").includes("PM에게") && want("무상으로", "하루 지남, 10,001km").includes("보증되지 않는다") && asked("무상으로").includes("하나만 지나도"), `${data("무상으로")} | ${asked("무상으로")}`);
  check("[정비소] 보관료를 3일째 0원, 4일째 1만원, 6일째 3만원으로 확인한다", want("보관료", "3일째에").includes("0원이다") && want("보관료", "4일째에").includes("10,000원") && want("보관료", "6일째에").includes("30,000원") && asked("보관료").includes("4일째부터"), `${data("보관료")} | ${asked("보관료")}`);
  check("[정비소] TC 이름에 '둘 다 참'처럼 헷갈리는 말을 쓰지 않고, 기획서에 없는 안내를 기대하지 않는다", !project.tcs.some((x) => /참$/.test(x.depth3) || x.expected.includes("바뀐 금액")) && by("엔진오일").some((x) => x.depth3 === "10,000km를 먼저 채움"), by("엔진오일").map((x) => x.depth3).join(" / "));
  // (정비소 점검 끝)
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage();
    await tab.goto(`${HUB}/projects/${p.id}`);
    await tab.getByRole("button", { name: /① 요구사항 분석/ }).click();
    await tab.getByRole("button", { name: "답변 붙여넣기" }).click();
    const [q1, q2] = project.analysis.questions.filter((q) => q.status === "open");
    await tab.getByLabel(/PM이 보낸 답/).fill(`[피엠] [오후 3:21] ${q1.id}, ${q2.id}: 내일까지 알려 드릴게요\n[피엠] [오후 3:22] 나머지는 기획서대로 해주세요`);
    const seen = await tab.getByLabel("읽은 답변").innerText();
    check("[정비소] 붙여 넣은 답이 미답변으로 남는 까닭과 넣지 않은 말을 반영하기 전에 보인다", seen.split("미답변으로 남습니다").length === 3 && seen.includes("어느 문의인지 알 수 없어 넣지 않습니다: 나머지는") && await tab.getByRole("button", { name: "답변 2건 반영" }).isVisible(), seen.replaceAll("\n", " ").slice(0, 200));
    // (정비소 화면 끝)
  } finally { await browser.close(); }
}

async function escapeRoom() {
  // ── 방탈출 카페: 머리말·번호 제목·들여쓴 목록·표가 섞인 기획서 ──
  const p = await create({ name: "방탈출 시험", domain: "custom", domainName: "방탈출 카페", platforms: ["Android"], targetUrl: "", spec: "방탈출 카페 예약 앱 기획서 v0.9\n작성자: 기획팀 / 최종 수정일: 2026-12-20\n문서 상태: 검토 중\n\n목차\n1. 개요\n2. 예약\n3. 요금\n\n1. 개요\n본 문서는 방탈출 카페 예약 앱의 요구사항을 정의한다.\n목표: 전화 예약 비중을 50%에서 20%로 줄인다.\n\n2. 예약\n2.1 인원\n• 테마마다 정해진 인원만 예약할 수 있다.\n    ◦ 2명 이상 6명 이하\n    ◦ 7명 이상이면 \"두 팀으로 나눠 예약해 주세요\"를 보여 준다\n• 시작 10분 전까지 오지 않으면 자동으로 취소된다.\n2.2 예약금\n✅ 예약금은 한 팀에 2만원이다.\n☑ 예약 하루 전까지 취소하면 예약금을 모두 돌려준다.\n- [ ] 당일 취소는 예약금을 돌려주지 않는다.\n\n3. 요금\n| 인원 | 평일 | 주말 |\n|---|---|---|\n| 2명 | 44,000원 | 50,000원 |\n| 3명 | 60,000원 | 69,000원 |\n| 4명 이상 | 1인당 19,000원 | 1인당 22,000원 |\n\n4. 이용\n가) 힌트는 한 팀에 3번까지 쓸 수 있다.\n나) 공포 테마는 만 15세 이상만 예약할 수 있다.\n※ 보호자가 함께 오면 만 12세부터 가능하다.\n(참고) 테마 사진은 디자인팀에서 전달 예정\n다) 성공하면 기록이 순위표에 올라간다.\n\n변경 이력\nv0.8 2026-12-10 힌트 5번 → 3번으로 변경\nv0.9 2026-12-20 예약금 추가" });
  const { project } = await pipeline(p);
  const reqs = project.design.requirements;
  const reqOf = (s) => reqs.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  const read = async (text) => (await (await create({ name: "방탈출 읽기", domain: "custom", domainName: "방탈출 카페", platforms: ["Android"], targetUrl: "", spec: text })).act("analyze")).project.analysis;
  check("[방탈출] '본 문서는 …', '목표: 비중을 줄인다'를 요구사항으로 만들지 않는다", !reqOf("본 문서는") && !reqOf("비중을") && !!reqOf("힌트는"), reqs.length);
  check("[방탈출] '문서 상태: 검토 중'을 PM에게 묻지 않는다", !project.analysis.questions.some((q) => q.question.includes("문서 상태")), project.analysis.questions.filter((q) => !q.reqRef).map((q) => q.question.slice(0, 30)).join(" / "));
  check("[방탈출] '2. 예약', '3. 요금'처럼 번호만 붙인 제목을 TC 대분류로 쓴다", by("예약금은 한 팀")[0]?.depth1 === "예약" && by("2명: 평일")[0]?.depth1 === "요금" && by("힌트는")[0]?.depth1 === "이용", [...new Set(project.tcs.map((x) => x.depth1))].join(" / "));
  const steps = await read("앱 기획서\n\n가입 순서\n1. 휴대폰 인증\n2. 약관 동의\n3. 비밀번호 입력\n\n비밀번호는 8자 이상이어야 한다.");
  check("[방탈출] 번호를 매긴 순서 목록은 제목으로 보지 않는다", steps.keyRequirements.some((k) => k.includes("8자 이상")) && !steps.keyRequirements.some((k) => k === "비밀번호 입력"), steps.keyRequirements.join(" / "));
  check("[방탈출] 들여쓴 '2명 이상 6명 이하'를 윗줄의 조건으로 읽는다", by("테마마다").some((x) => x.testData === "7명" && !x.expected.startsWith("허용된다")) && by("테마마다").some((x) => x.testData === "2명") && !reqs.some((r) => r.description.startsWith("2명 이상 6명")), `${reqs.find((r) => r.description.includes("테마마다"))?.description} → ${data("테마마다")}`);
  check("[방탈출] 자고 가는 곳이 아닌 요금표에 '2박'을 넣지 않는다", !project.tcs.some((x) => x.testData.includes("2박")) && want("2명: 평일", "금요일 밤").includes("PM에게"), data("2명: 평일"));
  check("[방탈출] 표의 '4명 이상 1인당 19,000원'을 인원을 곱한 금액으로 확인한다", want("4명 이상:", "평일, 4명").includes("76,000원") && want("4명 이상:", "주말, 4명").includes("88,000원") && want("4명 이상:", "평일, 5명").includes("95,000원"), data("4명 이상:"));
  check("[방탈출] '10분 전까지 오지 않으면 취소'를 도착한 시각으로 확인한다", want("오지 않으면", "꼭 10분").includes("취소되지 않는다") && want("오지 않으면", "9분 전에").includes("이미 취소") && asked("오지 않으면").includes("돌려주는지"), `${data("오지 않으면")} | ${asked("오지 않으면")}`);
  check("[방탈출] '한 팀에 2만원'을 사람 수가 달라도 같은 금액으로 확인한다", want("한 팀에 2만원", "6명인 팀").includes("20,000원") && want("한 팀에 2만원", "4명으로 바꿈").includes("그대로 20,000원") && asked("한 팀에 2만원").includes("이용 요금에서 빼는지"), `${data("한 팀에 2만원")} | ${asked("한 팀에 2만원")}`);
  check("[방탈출] '당일 취소'를 자정과 당일에 예약하고 바로 취소한 때로 확인한다", want("당일 취소는", "00:00").includes("돌려받지 못한다") && want("당일 취소는", "바로 취소").includes("PM에게") && asked("당일 취소는").includes("가게 사정"), `${data("당일 취소는")} | ${asked("당일 취소는")}`);
  check("[방탈출] '한 팀에 3번까지'를 두 사람이 나눠 쓴 때로 확인한다", want("힌트는", "두 사람이").includes("합쳐 3번") && want("힌트는", "4번째").includes("쓸 수 없다") && asked("힌트는").includes("다 쓴 뒤"), `${data("힌트는")} | ${asked("힌트는")}`);
  check("[방탈출] 보호자와 함께 온 만 12세를 생일과 혼자 온 때로 확인한다", want("보호자가", "오늘 만 12세").startsWith("가능하다") && want("보호자가", "내일 만 12세").includes("가능하지 않다") && want("보호자가", "보호자 없음").includes("가능하지 않다"), `${data("보호자가")} | ${asked("보호자가")}`);
  check("[방탈출] 순위표를 성공하지 못한 때와 같은 기록으로 확인한다", want("순위표", "못하고 끝남").includes("올라가지 않는다") && want("순위표", "같음").includes("PM에게") && asked("순위표").includes("빼 달라고"), `${data("순위표")} | ${asked("순위표")}`);
  const rules = await read("이 페이지는 로그인한 사용자만 볼 수 있다.\n버전: 1.2 미만은 업데이트해야 한다.\n목표: 하루 10,000보를 채우면 배지를 준다.\n이 문서는 앱의 요구사항을 정의한다.\n버전: 1.0");
  check("[방탈출] '이 페이지는 로그인해야 볼 수 있다', '목표를 채우면 배지를 준다'는 요구사항으로 남긴다", rules.keyRequirements.length === 3 && !rules.keyRequirements.some((k) => k.includes("이 문서는")), rules.keyRequirements.join(" / "));
  check("[방탈출] 보호자가 누구인지 묻는 문장이 자연스럽다", asked("보호자가") === "보호자로 보는 사람이 부모뿐인지, 다른 어른도 되는지 정해 주세요.", asked("보호자가"));
  check("[방탈출] '만 15세 이상만' 다음에 보호자 예외가 있으면 14세를 막힌다고만 적지 않는다", want("공포 테마는", "14세").includes("보호자가 함께 오면 만 12세부터") && !by("공포 테마는").some((x) => x.expected.includes("실패 안내")), want("공포 테마는", "14세"));
  // (방탈출 점검 끝)
}

async function store() {
  // ── 편의점 재고(PC앱): 마우스 없이, 화면 낭독기로 쓰기와 발주·유통기한·재고 규칙 ──
  const p = await create({ name: "편의점 시험", domain: "custom", domainName: "편의점", platforms: ["PC앱"], targetUrl: "", spec: "# 편의점 재고 관리\n## 발주\n- 발주는 매일 오전 10시에 마감한다.\n- 발주 수량은 상자 단위로만 입력할 수 있다.\n- 한 상품을 100개 넘게 발주하면 한 번 더 확인한다.\n- 어제 판 수량을 바탕으로 추천 수량을 보여 준다.\n## 입고\n- 바코드를 찍으면 상품과 남은 수량이 보인다.\n- 입고 수량이 발주 수량과 다르면 차이를 빨간색으로 표시한다.\n- 등록되지 않은 바코드는 새 상품으로 등록할 수 있다.\n## 유통기한\n- 유통기한이 지난 상품은 계산대에서 팔 수 없다.\n- 유통기한이 2시간 남은 도시락은 30% 할인한다.\n- 폐기한 상품은 이유를 골라야 저장된다.\n## 재고\n- 재고가 5개 이하이면 목록 맨 위에 표시한다.\n- 재고는 0보다 작아질 수 없다.\n- 재고를 고치면 누가 언제 고쳤는지 남긴다." });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[편의점] 기획서의 '한 번 더 확인한다'를 추상 표현으로 보고 막지 않는다", project.tcGate.score === 100, project.tcGate.checks.filter((c) => !c.passed).map((c) => c.detail).join() || "100점");
  check("[편의점] '100개 넘게 발주하면 한 번 더 확인'을 100개, 101개, 취소로 확인한다", want("한 상품을", "100개 발주").startsWith("묻지 않고") && want("한 상품을", "101개 발주").includes("다시 묻는다") && want("한 상품을", "취소를 누름").includes("발주되지 않는다") && !asked("한 상품을").includes("벗어나면"), `${data("한 상품을")} | ${asked("한 상품을")}`);
  check("[편의점] '상자 단위로만'을 낱개와 1.5상자로 확인한다", want("상자 단위로만", "상품 1상자").includes("12개로 센다") && want("상자 단위로만", "상품 5개").includes("입력되지 않는다") && want("상자 단위로만", "1.5상자").includes("입력되지 않는다"), `${data("상자 단위로만")} | ${asked("상자 단위로만")}`);
  check("[편의점] 추천 수량을 안 팔린 상품과 환불된 상품으로 확인한다", want("추천 수량", "환불된").includes("10개로 세는지") && asked("추천 수량").includes("어떻게 계산"), `${data("추천 수량")} | ${asked("추천 수량")}`);
  check("[편의점] 바코드를 판 직후와 빠르게 두 번 찍어 확인한다", want("바코드를 찍으면", "판 직후").includes("하나 줄어") && want("바코드를 찍으면", "두 번 찍음").includes("한 번만") && asked("바코드를 찍으면").includes("읽히지 않으면"), `${data("바코드를 찍으면")} | ${asked("바코드를 찍으면")}`);
  check("[편의점] 입고 수량의 차이를 모자랄 때, 많을 때, 고쳐 맞춘 때로 확인한다", want("빨간색으로", "수량 8개").includes("모자란다") && want("빨간색으로", "12개").includes("많다는") && want("빨간색으로", "고침").includes("사라진다") && asked("빨간색으로").includes("구별하기 어려운"), `${data("빨간색으로")} | ${asked("빨간색으로")}`);
  check("[편의점] 새 상품 등록을 이미 있는 바코드와 동시에 등록한 때로 확인한다", want("등록되지 않은", "이미 등록된").includes("새로 등록되지 않고") && want("등록되지 않은", "동시에").includes("하나만") && asked("등록되지 않은").includes("누구인지"), `${data("등록되지 않은")} | ${asked("등록되지 않은")}`);
  check("[편의점] 유통기한을 1분 남은 때와 1분 지난 때, 손으로 번호를 넣은 때로 확인한다", want("지난 상품은", "1분 남은").startsWith("팔 수 있다") && want("지난 상품은", "1분 지난").startsWith("팔 수 없다") && want("지난 상품은", "손으로").startsWith("팔 수 없다") && asked("지난 상품은").includes("마치기 전에"), `${data("지난 상품은")} | ${asked("지난 상품은")}`);
  check("[편의점] '2시간 남은 도시락 30% 할인'을 3,500원과 2시간 1분으로 확인한다", want("도시락은", "꼭 2시간").includes("3,500원이다") && want("도시락은", "2시간 1분").includes("5,000원이다") && asked("도시락은").includes("모두 할인하는지"), `${data("도시락은")} | ${asked("도시락은")}`);
  check("[편의점] 폐기 이유를 비운 때와 저장한 뒤 지운 때로 확인한다", want("폐기한", "비워 둠").includes("저장되지 않는다") && want("폐기한", "지움").includes("지운 채로") && asked("폐기한").includes("고를 수 있는 것"), `${data("폐기한")} | ${asked("폐기한")}`);
  check("[편의점] 재고를 0에서 뺄 때와 두 기기에서 동시에 뺄 때로 확인한다", want("0보다 작아질", "0일 때").includes("0 그대로") && want("0보다 작아질", "동시에").includes("한 번만") && want("0보다 작아질", "-1을").includes("저장되지 않는다"), `${data("0보다 작아질")} | ${asked("0보다 작아질")}`);
  check("[편의점] 고친 기록을 두 사람이 잇달아 고친 때로 확인한다", want("누가 언제", "두 사람이").includes("순서대로") && want("누가 언제", "10에서 7로").includes("시각이 남는다") && asked("누가 언제").includes("고치기 전 값"), `${data("누가 언제")} | ${asked("누가 언제")}`);
  check("[편의점] 만든 문장에 '상품으가'처럼 깨진 조사가 없다", !project.tcs.some((x) => /으[가를이은는] /.test(x.expected + x.testData)) && want("등록되지 않은", "동시에").startsWith("상품이 하나만") && asked("등록되지 않은").includes("새 상품을 등록할"), `${want("등록되지 않은", "동시에")} | ${asked("등록되지 않은").slice(0, 40)}`);
  // (편의점 점검 끝)
  const run = (await p.act("startManualRun")).project.runs[0];
  await p.act("recordManual", { runId: run.id, tcId: run.tcIds[0], status: "FAIL", message: "마감 뒤에도 발주됨" });
  await p.act("finishManualRun", { runId: run.id });
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const stages = ["기획서", "① 요구사항 분석", "② 테스트 설계", "③ TC 생성", "④ 실행", "⑤ 결함"];
    // 화면마다 이름 없는 칸과 바탕에 묻히는 글자를 찾는다
    const look = () => tab.evaluate(() => {
      const shown = (e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== "hidden";
      const nameless = [...document.querySelectorAll("button, a[href], input, select, textarea")].filter((e) => shown(e) && !(e.getAttribute("aria-label") || [...(e.labels ?? [])].map((l) => l.innerText).join("") || (/^(BUTTON|A)$/.test(e.tagName) && e.innerText) || e.title || "").trim()).map((e) => e.outerHTML.slice(0, 80));
      const light = (c) => { const v = c.match(/[\d.]+/g).slice(0, 3).map((x) => { const y = x / 255; return y <= 0.03928 ? y / 12.92 : ((y + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      const under = (e) => { for (let x = e; x; x = x.parentElement) { const c = getComputedStyle(x).backgroundColor; if (!/, 0\)$|transparent/.test(c)) return c; } return "rgb(255, 255, 255)"; };
      const faint = [...document.querySelectorAll("body *")].filter((e) => shown(e) && !e.closest(":disabled") && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).flatMap((e) => { const [a, b] = [light(getComputedStyle(e).color), light(under(e))]; const k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); return k < 4.5 ? [`${k.toFixed(2)} ${e.innerText.slice(0, 12)}`] : []; });
      return { nameless, faint };
    });
    const all = { nameless: [], faint: [] };
    for (const path of ["/", "/projects/new", `/projects/${p.id}`]) {
      await tab.goto(HUB + path);
      await tab.locator("h1").waitFor();
      for (const s of path.includes(p.id) ? stages : [""]) {
        if (s) await tab.getByRole("button", { name: new RegExp(s) }).first().click();
        await tab.waitForTimeout(300);
        const got = await look();
        for (const k of ["nameless", "faint"]) all[k].push(...got[k].map((x) => `${s || path} ${x}`));
      }
    }
    check("[편의점] 모든 화면의 칸과 단추에 화면 낭독기가 읽을 이름이 있다", !all.nameless.length, all.nameless.join(" | ") || "빠짐없음");
    check("[편의점] 통과·실패·확인 불가 글자가 바탕색에 묻히지 않는다", !all.faint.length, [...new Set(all.faint)].slice(0, 6).join(" | ") || "모두 4.5 이상");
    const html = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=report-html`)).text();
    await tab.setContent(html);
    const paper = (await look()).faint;
    check("[편의점] 결과 리포트의 글자도 바탕색에 묻히지 않는다", !paper.length, paper.slice(0, 5).join(" | ") || "모두 4.5 이상");
    await tab.goto(`${HUB}/projects/${p.id}`);
    await tab.locator("h1").waitFor();
    const [t1] = [await tab.waitForFunction(() => document.title.startsWith("편의점 시험")).then(() => tab.title())];
    await tab.locator("a.brand").click();
    await tab.waitForURL(HUB + "/");
    await tab.waitForFunction(() => document.title === "QA AI Hub");
    check("[편의점] 창 제목에 과제 이름이 나오고, 첫 화면으로 가면 돌아온다", t1 === "편의점 시험 · QA AI Hub", t1);
    await tab.goto(`${HUB}/projects/${p.id}`);
    await tab.getByRole("button", { name: /③ TC 생성/ }).click();
    await tab.evaluate(() => { document.activeElement.blur(); window.scrollTo(0, 0); });
    await tab.locator("body").press("Tab");
    for (let i = 0; i < 20 && !(await tab.evaluate(() => document.activeElement.className === "skip")); i++) await tab.keyboard.press("Shift+Tab");
    await tab.keyboard.press("Enter");
    await tab.keyboard.press("Tab");
    const next = await tab.evaluate(() => document.activeElement.innerText);
    check("[편의점] [본문으로 건너뛰기]를 누르면 다음 Tab이 단계 내용의 첫 단추로 간다", next === "다시 생성", next);
    let mains = 0;
    for (const path of ["/", "/projects/new", `/projects/${p.id}`]) { await tab.goto(HUB + path); await tab.locator("h1").waitFor(); mains += await tab.locator("main").count(); }
    check("[편의점] 화면마다 본문 영역이 하나씩 있다", mains === 3, mains);
    await tab.goto(`${HUB}/projects/${p.id}`);
    await tab.getByRole("button", { name: /② 테스트 설계/ }).click();
    const now = await tab.locator('[aria-current="step"]').allInnerTexts();
    check("[편의점] 지금 보는 단계가 어디인지 화면 낭독기도 안다", now.length === 1 && now[0].includes("② 테스트 설계"), now.join(" / ").replaceAll("\n", " "));
    await tab.getByRole("button", { name: /기획서/ }).first().click();
    await tab.getByRole("button", { name: "분야 저장" }).click();
    const told = await tab.getByRole("status").filter({ hasText: "저장했습니다" }).innerText();
    check("[편의점] 저장했다는 알림을 화면 낭독기가 읽는다", told === "저장했습니다", told);
    // (편의점 화면 끝)
  } finally { await browser.close(); }
}

async function shareHouse() {
  // ── 셰어하우스: 공과금 나누기, 연체료, 당번 바꾸기, 보증금 ──
  const p = await create({ name: "셰어하우스 시험", domain: "custom", domainName: "셰어하우스", platforms: ["iOS"], targetUrl: "", spec: "# 셰어하우스 생활 앱\n## 공과금\n- 공과금은 사는 사람 수로 똑같이 나눈다.\n- 달 중간에 들어온 사람은 산 날만큼만 낸다.\n- 공과금은 매달 25일까지 내야 한다.\n- 기한이 지나면 하루에 500원씩 연체료가 붙는다.\n- 영수증 사진을 올려야 공과금을 등록할 수 있다.\n## 청소\n- 청소 당번은 매주 월요일에 순서대로 바뀐다.\n- 당번은 다른 사람과 바꿀 수 있고 상대가 수락해야 바뀐다.\n- 청소를 끝내면 사진을 올리고, 두 명이 확인하면 완료된다.\n## 공용 공간\n- 세탁기는 한 번에 2시간까지 예약할 수 있다.\n- 밤 11시부터 아침 7시까지는 세탁기를 쓸 수 없다.\n- 손님은 한 달에 3박까지만 잘 수 있다.\n## 퇴실\n- 퇴실은 한 달 전에 알려야 한다.\n- 보증금은 퇴실하고 7일 안에 돌려준다.\n- 파손이 있으면 보증금에서 수리비를 뺀다." });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[셰어하우스] 공과금 나누기를 30,000원과 나누어떨어지지 않는 100,000원으로 확인한다", want("똑같이 나눈다", "90,000원, 3명").includes("30,000원") && want("똑같이 나눈다", "100,000원, 3명").includes("더하면 100,000원") && asked("똑같이 나눈다").includes("남는 돈"), `${data("똑같이 나눈다")} | ${asked("똑같이 나눈다")}`);
  check("[셰어하우스] '산 날만큼만'을 15일 치 15,000원으로 확인한다", want("산 날만큼만", "16일에").includes("15,000원") && want("산 날만큼만", "30일에 들어온").includes("1,000원") && asked("산 날만큼만").includes("하루로 세는지"), `${data("산 날만큼만")} | ${asked("산 날만큼만")}`);
  check("[셰어하우스] '25일까지'를 25일 23:59와 26일 00:00으로 확인하고, 늦게 내는 것을 막는다고 적지 않는다", want("25일까지", "25일 23:59").includes("늦지 않은") && want("25일까지", "26일 00:00").includes("늦은 것으로") && !by("25일까지").some((x) => x.expected.includes("허용되지 않고")), `${data("25일까지")} | ${asked("25일까지")}`);
  check("[셰어하우스] 연체료를 기한 날 0원, 하루 500원, 열흘 5,000원으로 확인한다", want("연체료가", "기한인 날").includes("0원") && want("연체료가", "다음 날").includes("500원") && want("연체료가", "10일 지남").includes("5,000원") && asked("연체료가").includes("가장 많이"), `${data("연체료가")} | ${asked("연체료가")}`);
  check("[셰어하우스] 영수증 사진을 올렸다가 지운 때와 올리다 끊긴 때로 확인한다", want("영수증 사진", "올렸다가 지움").includes("없다") && want("영수증 사진", "끊김").includes("등록되지 않는다") && asked("영수증 사진").includes("금액이 다르면"), `${data("영수증 사진")} | ${asked("영수증 사진")}`);
  check("[셰어하우스] 당번 바꾸기를 답하기 전, 거절, 요청을 거둔 뒤로 확인한다", want("수락해야", "아직 답하지").includes("그대로다") && want("수락해야", "거둔 뒤").includes("그대로다") && want("수락해야", "상대가 수락함").includes("서로 바뀐다") && asked("수락해야").includes("답하지 않은 채"), `${data("수락해야")} | ${asked("수락해야")}`);
  check("[셰어하우스] '두 명이 확인하면 완료'를 한 사람이 두 번 확인한 때로 확인한다", want("두 명이", "1명이 확인").includes("완료되지 않는다") && want("두 명이", "2명이 확인").includes("완료된다") && want("두 명이", "한 사람이 2번").includes("한 명으로 세어") && asked("두 명이").includes("아무도"), `${data("두 명이")} | ${asked("두 명이")}`);
  check("[셰어하우스] '한 달에 3박'을 달이 걸치는 하룻밤과 다음 달로 확인한다", want("한 달에 3박", "4박째").includes("없다") && want("한 달에 3박", "다음 달 1일까지").includes("어느 달로") && asked("한 달에 3박").includes("사람마다"), `${data("한 달에 3박")} | ${asked("한 달에 3박")}`);
  check("[셰어하우스] '한 달 전'을 2월 15일과 16일, 31일이 없는 달로 확인한다", want("한 달 전에", "2월 15일").includes("받아 준다") && want("한 달 전에", "2월 16일").includes("치지 않는다") && want("한 달 전에", "2월 28일").includes("PM에게") && asked("한 달 전에").includes("늦게 알리면"), `${data("한 달 전에")} | ${asked("한 달 전에")}`);
  check("[셰어하우스] 보증금을 7일째에 들어왔는지로 확인하고, 8일째를 막는다고 적지 않는다", want("보증금은 퇴실", "7일째").includes("들어와 있다") && !by("보증금은 퇴실").some((x) => x.expected.includes("허용되지 않고")) && asked("보증금은 퇴실").includes("첫날로 세는지"), `${data("보증금은 퇴실")} | ${asked("보증금은 퇴실")}`);
  check("[셰어하우스] 수리비를 뺀 보증금을 470,000원처럼 계산한 값으로 확인한다", want("수리비를 뺀다", "수리비 30,000원").includes("470,000원") && want("수리비를 뺀다", "파손 없음").includes("500,000원") && want("수리비를 뺀다", "20,000원").includes("450,000원") && asked("수리비를 뺀다").includes("보증금보다 많으면"), `${data("수리비를 뺀다")} | ${asked("수리비를 뺀다")}`);
  // (셰어하우스 점검 끝)
}

async function healthCheck() {
  // ── 건강검진 예약: 금식·결과 규칙, 그리고 기획서가 도중에 바뀌었을 때 무엇이 바뀌었는지 ──
  const spec = "# 건강검진 센터 예약\n## 예약\n- 검진은 평일 오전 8시부터 11시까지 30분 단위로 예약할 수 있다.\n- 한 시간대에 6명까지 예약할 수 있다.\n- 만 40세 이상은 위내시경을 고를 수 있다.\n- 수면 내시경을 고르면 보호자 연락처를 적어야 한다.\n- 검진 3일 전까지 날짜를 바꿀 수 있다.\n## 준비\n- 검진 전날 밤 9시부터 금식해야 하고 저녁 6시에 알림을 보낸다.\n- 혈압약을 먹는 사람에게는 당일 아침에 약을 먹으라고 안내한다.\n- 문진표는 검진 전날까지 작성해야 한다.\n## 당일\n- 접수하면 번호표가 나오고 앞에 몇 명이 있는지 보인다.\n- 검사를 모두 마쳐야 귀가 안내가 나온다.\n## 결과\n- 결과는 검진일로부터 14일 뒤에 앱으로 볼 수 있다.\n- 정상 범위를 벗어난 수치는 빨간색으로 표시한다.\n- 작년 결과와 나란히 비교할 수 있다.\n- 결과지는 생년월일을 입력해야 열린다.\n- 공단 검진 대상자는 본인 부담금이 없다.";
  const p = await create({ name: "건강검진 시험", domain: "custom", domainName: "건강검진", platforms: ["iOS"], targetUrl: "", spec });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[건강검진] 금식은 앱이 막는 시간이 아니라 저녁 6시 알림으로 확인한다", want("금식", "18:00").includes("밤 9시부터 금식") && want("금식", "17:59").includes("오지 않는다") && !by("금식").some((x) => x.expected.includes("허용되지 않고")), `${data("금식")} | ${asked("금식")}`);
  check("[건강검진] 보호자 연락처를 비운 때와 수면 내시경을 골랐다가 취소한 때로 확인한다", want("수면 내시경", "고름, 보호자 연락처 비움").includes("넘어가지 않고") && want("수면 내시경", "골랐다가 취소").includes("적지 않아도") && asked("수면 내시경").includes("어떻게 확인"), `${data("수면 내시경")} | ${asked("수면 내시경")}`);
  check("[건강검진] 혈압약 안내를 먹지 않는 사람과 나중에 고친 사람으로 확인한다", want("혈압약", "혈압약을 먹는 사람, 당일").includes("약을 먹으라는 안내가 온다") && want("혈압약", "그렇지 않은 사람").includes("오지 않는다") && asked("혈압약").includes("어디서 알 수"), `${want("혈압약", "혈압약을 먹는 사람, 당일")} | ${data("혈압약")} | ${asked("혈압약")}`);
  check("[건강검진] 문진표를 전날 23:59와 당일 00:00, 날짜를 미룬 때로 확인한다", want("문진표", "23:59").startsWith("작성할 수 있다") && want("문진표", "일주일 뒤로").includes("바뀐 날의 전날까지") && asked("문진표").includes("작성하지 않고"), `${data("문진표")} | ${asked("문진표")}`);
  check("[건강검진] 번호표를 첫 번째 사람, 앞사람이 불리거나 취소한 때로 확인한다", want("번호표", "기다리는 사람이 없을").includes("0명") && want("번호표", "한 명이 취소").includes("1명으로 바뀐다") && want("번호표", "다시 접수").includes("하나 더 나오지") && asked("번호표").includes("자리에 없으면"), `${data("번호표")} | ${asked("번호표")}`);
  check("[건강검진] 귀가 안내를 하나 남은 때와 순서를 바꾼 때로 확인한다", want("귀가 안내", "4개를 마침").includes("나오지 않는다") && want("귀가 안내", "5개 중 5개").includes("나온다") && want("귀가 안내", "다른 순서").includes("나온다") && asked("귀가 안내").includes("못 받은"), `${data("귀가 안내")} | ${asked("귀가 안내")}`);
  check("[건강검진] '14일 뒤'를 3월 15일과 16일로 계산해 확인한다", want("14일 뒤에", "오늘 3월 15일").includes("없다") && want("14일 뒤에", "오늘 3월 16일").includes("있다") && asked("14일 뒤에").includes("늦어지면"), `${data("14일 뒤에")} | ${asked("14일 뒤에")}`);
  check("[건강검진] 정상 범위를 양쪽 끝(70, 99)과 바로 바깥(69, 100)으로 확인한다", want("정상 범위", "수치 99").includes("아니다") && want("정상 범위", "수치 100").includes("빨간색이다") && want("정상 범위", "수치 69").includes("빨간색이다") && asked("정상 범위").includes("성별·나이"), `${data("정상 범위")} | ${asked("정상 범위")}`);
  check("[건강검진] 작년 결과 비교를 작년 것이 없는 사람과 새 항목으로 확인한다", want("작년 결과와", "모두 있음").includes("같은 항목끼리") && want("작년 결과와", "새로 더한").includes("들어가지 않는다") && asked("작년 결과와").includes("없는 사람"), `${data("작년 결과와")} | ${asked("작년 결과와")}`);
  check("[건강검진] 결과지를 틀린 생년월일과 다른 사람의 결과지로 확인한다", want("생년월일을", "틀린").includes("열리지 않는다") && want("생년월일을", "다른 사람의").includes("열리지 않는다") && asked("생년월일을").includes("여러 번 틀리면"), `${data("생년월일을")} | ${asked("생년월일을")}`);
  check("[건강검진] 공단 검진을 대상자와 아닌 사람, 항목을 더한 때로 확인한다", want("공단 검진", "대상자가 돈을").includes("더한 항목") && want("공단 검진", "대상자 아님").includes("0원이 아니다") && asked("공단 검진").includes("어떻게 확인"), `${data("공단 검진")} | ${asked("공단 검진")}`);
  // (건강검진 점검 끝)
  // 7명도 예약되는 결함을 찾은 뒤, 6명이 4명으로 바뀌고 비교 기능이 빠진 기획서를 받는다
  await p.act("bulkTcs", { tcIds: project.tcs.map((t) => t.id), patch: { status: "reviewed" } });
  const run = (await p.act("startManualRun")).project.runs[0];
  for (const t of [by("6명까지").find((x) => x.testData === "7명"), by("작년 결과와")[0]]) await p.act("recordManual", { runId: run.id, tcId: t.id, status: "FAIL", message: "규칙과 다름" });
  await p.act("finishManualRun", { runId: run.id });
  await p.act("reviseSpec", { spec: spec.replace("6명까지", "4명까지").replace("- 작년 결과와 나란히 비교할 수 있다.\n", "").replace("## 결과", "## 결과\n- 결과를 가족에게 보낼 수 있다.") });
  await p.act("design");
  const later = (await p.act("generateTcs", { force: true })).project;
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await tab.goto(`${HUB}/projects/${p.id}`);
    await tab.getByRole("button", { name: /③ TC 생성/ }).click();
    const fresh = await tab.getByRole("row").filter({ hasText: "결과를 가족에게" }).first().innerText();
    await tab.getByRole("row").filter({ hasText: "4명까지 직후" }).first().click();
    const why = await tab.getByRole("dialog").getByLabel("근거", { exact: true }).innerText();
    check("[건강검진] 바뀐 TC를 열면 고치기 전 문장이 보이고, 새로 생긴 규칙은 따로 표시된다", fresh.includes("새 규칙") && why.includes("고치기 전: 한 시간대에 6명까지") && later.tcs.filter((t) => t.before === "").length === later.tcs.filter((t) => t.depth2.includes("가족에게")).length, why.replaceAll("\n", " ").slice(0, 160));
    await tab.keyboard.press("Escape");
    await tab.getByRole("button", { name: /⑤ 결함/ }).click();
    for (const b of await tab.getByRole("button", { name: "펼치기" }).all()) await b.click();
    const cards = await tab.locator("main").innerText();
    check("[건강검진] 기획서가 바뀌어 낡은 결함에 지금 규칙이 무엇인지 나온다", cards.includes("지금 기획서: 한 시간대에 4명까지") && cards.includes("지금 기획서에는 이 규칙이 없습니다"), later.defects.map((d) => `${d.nowRule}`).join(" / "));
    // (건강검진 화면 끝)
  } finally { await browser.close(); }
}

async function plants() {
  // ── 반려식물: 물 주기 규칙, 그리고 팀원이 손댄 엑셀을 다시 가져오기 ──
  const p = await create({ name: "식물 시험", domain: "custom", domainName: "반려식물", platforms: ["iOS"], targetUrl: "", spec: "# 반려식물 관리 앱\n## 등록\n- 식물은 30개까지 등록할 수 있다.\n- 사진을 찍으면 식물 이름을 세 가지 추천한다.\n- 같은 이름의 식물을 등록하면 뒤에 번호가 붙는다.\n## 물 주기\n- 물 주는 날 아침 9시에 알림을 보낸다.\n- 물을 주면 다음 물 주는 날이 7일 뒤로 바뀐다.\n- 물 주기를 미루면 다음 날 다시 알려 준다.\n- 비 오는 날에는 밖에 둔 식물의 알림을 보내지 않는다.\n- 겨울에는 물 주는 간격이 두 배가 된다.\n- 3일 넘게 물을 주지 않으면 식물이 시든 그림으로 바뀐다.\n## 기록\n- 사진을 매주 올리면 자란 모습을 이어서 보여 준다.\n- 키는 0.1cm 단위로 적을 수 있다.\n- 죽은 식물은 추억함으로 옮기고 알림을 끈다.\n## 나눔\n- 나눔 글은 같은 동네 사람에게만 보인다.\n- 나눔이 끝나면 글을 더 볼 수 없다.\n- 가족과 식물을 함께 돌보면 물 준 사람의 이름이 남는다." });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[식물] 사진으로 추천을 흐린 사진과 엉뚱한 사진으로 확인한다", want("세 가지 추천", "알아볼 수 있는").includes("3가지") && want("세 가지 추천", "고르지 않고").includes("저절로") && asked("세 가지 추천").includes("맞는 것이 없으면"), `${data("세 가지 추천")} | ${asked("세 가지 추천")}`);
  check("[식물] 같은 이름을 세 번째로 등록한 때와 가운데를 지운 뒤로 확인한다", want("같은 이름의", "세 번째로").includes("다른 번호") && want("같은 이름의", "두 번째를 지우고").includes("겹치지 않는다") && asked("같은 이름의").includes("띄어쓰기"), `${data("같은 이름의")} | ${asked("같은 이름의")}`);
  check("[식물] 물 주는 날 알림을 08:59, 09:00, 다른 날, 이미 준 때로 확인한다", want("아침 9시에", "08:59").includes("오지 않는다") && want("아침 9시에", "날 09:00").includes("한 번 온다") && want("아침 9시에", "아닌 날").includes("오지 않는다") && asked("아침 9시에").includes("여러 개"), `${data("아침 9시에")} | ${asked("아침 9시에")}`);
  check("[식물] 다음 물 주는 날을 일찍 준 때 3월 15일, 늦게 준 때 3월 19일로 계산한다", want("7일 뒤로", "3월 10일에 물을 줌").includes("3월 17일") && want("7일 뒤로", "3월 8일에").includes("3월 15일") && want("7일 뒤로", "3월 12일에").includes("3월 19일") && asked("7일 뒤로").includes("되돌릴"), `${data("7일 뒤로")} | ${asked("7일 뒤로")}`);
  check("[식물] 미루기를 이어서 미룬 때와 미룬 날 마친 때로 확인한다", want("미루면", "다음 날에도").includes("그다음 날") && want("미루면", "저녁에").includes("오지 않는다") && asked("미루면").includes("몇 번까지"), `${data("미루면")} | ${asked("미루면")}`);
  check("[식물] 비 오는 날 알림을 안에 둔 식물과 예보가 빗나간 날로 확인한다", want("비 오는 날", "아닌 것").includes("온다") && want("비 오는 날", "맑은 날").includes("온다") && want("비 오는 날", "오지 않은 날").includes("PM에게") && asked("비 오는 날").includes("어디 기준"), `${data("비 오는 날")} | ${asked("비 오는 날")}`);
  check("[식물] 겨울 간격을 7일에서 14일로 계산하고, 겨울이 언제인지 묻는다", want("두 배가", "7일, 겨울").includes("14일") && want("두 배가", "아닌 때").includes("7일이다") && asked("두 배가").includes("몇 월 며칠부터"), `${data("두 배가")} | ${asked("두 배가")}`);
  check("[식물] 0.1cm 단위를 12.3, 12.34, 글자, 음수로 확인한다", want("0.1cm", "12.3cm").includes("적은 그대로 저장") && want("0.1cm", "12.34cm").includes("반올림") && want("0.1cm", "-1cm").includes("저장되지 않는다") && asked("0.1cm").includes("가장 작은 값"), `${want("0.1cm", "12.3cm")} | ${data("0.1cm")} | ${asked("0.1cm")}`);
  check("[식물] 추억함으로 옮긴 뒤 알림과 다른 식물의 알림을 확인한다", want("추억함", "원래 알림이").includes("오지 않는다") && want("추억함", "옮기지 않은").includes("그대로 온다") && asked("추억함").includes("되돌릴"), `${data("추억함")} | ${asked("추억함")}`);
  check("[식물] 물 준 사람을 나, 가족, 거의 동시에 준 때로 확인한다", want("이름이 남는다", "내가 물 준 때").includes("내 이름") && want("이름이 남는다", "가족이 물 준").includes("가족의 이름") && asked("이름이 남는다").includes("나가면"), `${data("이름이 남는다")} | ${asked("이름이 남는다")}`);
  check("[식물] '추억함으에'처럼 깨진 조사가 없다", want("추억함", "표시").startsWith("추억함에 보이고") && !project.tcs.some((x) => /[가-힣]으(?:가|이|을|를|은|는|에|에서|의) /.test(`${x.expected} ${x.testData} `)), want("추억함", "표시"));
  check("[식물] 매주 올린 사진을 순서와 건너뛴 주, 한 장뿐인 때로 확인한다", want("매주 올리면", "3장").includes("날짜 순서대로") && want("매주 올리면", "한 주를 빼고").includes("빠진 자리") && asked("매주 올리면").includes("몇 장부터"), `${data("매주 올리면")} | ${asked("매주 올리면")}`);
  // (식물 점검 끝)
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    let told = "";
    tab.on("dialog", (d) => { told = d.message(); d.accept(); });
    await tab.goto(`${HUB}/projects/${p.id}`);
    await tab.getByRole("button", { name: /③ TC 생성/ }).click();
    const tcs = async () => (await p.get()).project.tcs;
    const line = (cells) => cells.map((c) => `"${c}"`).join(",");
    /** 고친 파일을 가져오고, 앱이 한 말을 돌려준다 */
    const bring = async (...lines) => {
      told = "";
      const saved = tab.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(p.id), { timeout: 20000 }).catch(() => {});
      await tab.getByLabel("엑셀에서 고친 파일").setInputFiles({ name: "tc.csv", mimeType: "text/csv", buffer: Buffer.from(lines.map(line).join("\r\n")) });
      for (let i = 0; i < 200 && !told; i++) await tab.waitForTimeout(100);
      if (told.includes("추가할까요")) await saved;
      await tab.waitForTimeout(300);
      return told;
    };
    const [one] = await tcs();
    const top = await bring(["식물 앱 TC 검토본"], ["12월 23일 회의용"], ["TC-ID", "기대 결과"], [one.id, "제목 줄 아래에서 고침"]);
    const kept = (await tcs())[0].expected;
    const which = await bring(["식물 앱 TC 검토본"], ["TC-ID", "기대 결과"], ["", "요구사항을 안 적음"]);
    check("[식물] 맨 위에 제목 줄을 넣은 엑셀도 가져오고, 틀린 줄 번호가 파일과 맞는다", kept === "제목 줄 아래에서 고침" && which.includes("3번째 줄의 REQ-ID"), `${top.slice(0, 40)} | ${which.split("\n")[2]}`);
    const lone = await bring(["TC-ID", "검토 의견"], [one.id, "겨울 기준이 궁금해요"]);
    const both = await bring(["TC-ID", "비고", "검토 의견", "담당"], [one.id, "다시 봄", "겨울 기준이 궁금해요", ""]);
    check("[식물] 팀원이 새로 만든 칸을 버릴 때 어느 칸인지 알려 준다", lone.includes("달라진 내용이 없습니다") && lone.includes("가져오지 않는 칸: 검토 의견.") && both.includes("※ 가져오지 않는 칸: 검토 의견."), both.replaceAll("\n", " ").slice(0, 160));
    const state = await bring(["TC-ID", "검수 상태"], [one.id, "검수 완료"]);
    check("[식물] 엑셀에서 바꾼 검수 상태는 반영하지 않는다고 알려 준다", state.includes("검수 상태를 바꾼 1건") && (await tcs())[0].status === "draft", state.replaceAll("\n", " "));
    const more = [["TC-ID", "REQ-ID", "소분류", "기대 결과"], ["", reqOf("두 배"), "봄이 됨", "간격이 원래대로 돌아온다"]];
    await bring(...more);
    const size = (await tcs()).length;
    const again = await bring(...more);
    check("[식물] 같은 엑셀을 두 번 가져와도 새 TC가 두 벌 생기지 않는다", size === project.tcs.length + 1 && (await tcs()).length === size && again.includes("똑같은 새 줄 1건"), `${project.tcs.length} → ${size} → ${(await tcs()).length} | ${again.replaceAll("\n", " ")}`);
    const plus = await bring(["TC-ID", "REQ-ID", "소분류", "기대 결과"], [one.id, one.reqId, one.depth3, one.expected], ["", reqOf("시든 그림"), "다시 물을 줌", "시들지 않은 그림으로 돌아온다"]);
    check("[식물] 가져오기 전에 새로 생길 TC와 파일에 없는 TC가 몇 건인지 보여 준다", plus.includes("다시 물을 줌") && plus.includes(`파일에 없는 TC ${size - 1}건은 지우지 않고`), plus.replaceAll("\n", " ").slice(0, 200));
    // (식물 화면 끝)
  } finally { await browser.close(); }
}

async function fanClub() {
  // ── 팬클럽: 선예매·응모 규칙, 그리고 창을 좁게 띄워 두고 쓰기 ──
  const p = await create({ name: "팬클럽 시험", domain: "custom", domainName: "팬클럽", platforms: ["iOS"], targetUrl: "", spec: "# 팬클럽 앱\n## 가입\n- 팬클럽은 1년 동안 유지되고 끝나기 30일 전에 연장할 수 있다.\n- 한 사람이 계정 하나만 만들 수 있다.\n- 회원 번호는 가입한 순서대로 정해진다.\n## 선예매\n- 선예매는 팬클럽 회원만 할 수 있고 한 사람이 두 장까지 살 수 있다.\n- 예매 대기 중에 새로고침하면 순서가 맨 뒤로 밀린다.\n- 결제를 5분 안에 하지 않으면 자리가 풀린다.\n## 응모\n- 앨범을 한 장 살 때마다 팬사인회 응모권이 한 장 생긴다.\n- 당첨자는 무작위로 50명을 뽑는다.\n- 당첨되고 이틀 안에 답하지 않으면 다음 사람에게 넘어간다.\n- 주문을 취소하면 응모권도 사라진다.\n## 소식\n- 아티스트가 글을 올리면 바로 알림이 온다.\n- 외국어 댓글은 번역해서 볼 수 있다.\n- 생방송은 끝나고 24시간 동안 다시 볼 수 있다.\n- 욕설이 들어간 댓글은 자동으로 가려진다.\n- 출석을 7일 이어서 하면 포인트 100점을 준다." });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[팬클럽] 연장을 끝나기 31일 전, 30일 전, 마지막 날, 끝난 다음 날로 확인한다", want("1년 동안", "오늘 3월 30일").includes("없다") && want("1년 동안", "오늘 3월 31일").includes("있다") && want("1년 동안", "오늘 5월 1일").includes("아니다") && asked("1년 동안").includes("언제부터"), `${data("1년 동안")} | ${asked("1년 동안")}`);
  check("[팬클럽] 계정 하나를 다른 이메일과 두 기기에서 동시에 만든 때로 확인한다", want("계정 하나만", "다른 이메일").includes("않는다") && want("계정 하나만", "동시에").includes("하나만") && asked("계정 하나만").includes("무엇으로"), `${data("계정 하나만")} | ${asked("계정 하나만")}`);
  check("[팬클럽] 회원 번호를 동시에 가입한 때와 가운데 회원이 빠진 때로 확인한다", want("회원 번호", "동시에").includes("서로 다르다") && want("회원 번호", "빠진 뒤").includes("바뀌지 않는다") && asked("회원 번호").includes("다시 쓸"), `${data("회원 번호")} | ${asked("회원 번호")}`);
  check("[팬클럽] 선예매를 나누어 산 때와 회원이 아닌 사람이 주소로 들어간 때로 확인한다", want("선예매는", "산 뒤 1장 더").includes("없다") && want("선예매는", "아님, 1장").includes("없다") && want("선예매는", "직접 엶").includes("없다") && asked("선예매는").includes("취소하면"), `${data("선예매는")} | ${asked("선예매는")}`);
  check("[팬클럽] 예매 대기를 새로고침, 다른 앱을 본 때, 두 창으로 확인한다", want("새로고침하면", "100명, 새로고침").includes("맨 뒤") && want("새로고침하면", "하지 않음").includes("앞으로만") && asked("새로고침하면").includes("끊긴"), `${data("새로고침하면")} | ${asked("새로고침하면")}`);
  check("[팬클럽] 응모권을 한 번에 5장, 나누어 5장, 결제 실패로 확인한다", want("살 때마다", "5장을 한 번에").includes("응모권 5장") && want("살 때마다", "나눔").includes("모두 5장") && want("살 때마다", "실패").includes("생기지 않는다") && asked("살 때마다").includes("몇 장까지"), `${data("살 때마다")} | ${asked("살 때마다")}`);
  check("[팬클럽] 당첨자 50명을 응모가 500명, 49명, 여러 장 낸 사람으로 확인한다", want("무작위로", "500명").includes("서로 다른 50명") && want("무작위로", "여러 장").includes("두 번 뽑히지") && asked("무작위로").includes("가능성"), `${data("무작위로")} | ${asked("무작위로")}`);
  check("[팬클럽] 주문 취소를 일부만 취소한 때와 다른 주문으로 확인한다", want("응모권도 사라진다", "하나만 취소").includes("2개가 남는다") && want("응모권도 사라진다", "다른 주문").includes("그대로다") && asked("응모권도 사라진다").includes("이미 쓴"), `${data("응모권도 사라진다")} | ${asked("응모권도 사라진다")}`);
  check("[팬클럽] 새 글 알림을 지운 글, 잇달아 올린 글, 알림을 끈 사람으로 확인한다", want("바로 알림이", "글을 올림").startsWith("알림이 온다") && want("바로 알림이", "끈 사람").includes("오지 않는다") && asked("바로 알림이").includes("한밤중"), `${data("바로 알림이")} | ${asked("바로 알림이")}`);
  check("[팬클럽] 욕설 댓글을 피해서 쓴 말, 겹치는 평범한 말, 고쳐 넣은 때로 확인한다", want("욕설이", "평범한 말").includes("그대로 보인다") && want("욕설이", "올린 뒤 고쳐서").includes("가려져") && asked("욕설이").includes("잘못 가려졌을"), `${data("욕설이")} | ${asked("욕설이")}`);
  check("[팬클럽] 출석 7일을 하루 빠진 때, 하루에 두 번, 자정 앞뒤로 확인한다", want("7일 이어서", "하루 빠진").includes("받지 않는다") && want("7일 이어서", "두 번").includes("하루로") && want("7일 이어서", "23:59").includes("이틀로") && asked("7일 이어서").includes("8일째"), `${data("7일 이어서")} | ${asked("7일 이어서")}`);
  // (팬클럽 점검 끝)
  const run = (await p.act("startManualRun")).project.runs[0];
  await p.act("recordManual", { runId: run.id, tcId: run.tcIds[0], status: "PASS" });
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await tab.goto(`${HUB}/projects/${p.id}`);
    await tab.locator(".step").nth(5).waitFor();
    const box = (sel) => tab.locator(sel).first().boundingBox();
    const tall = (await box(".stepper")).height;
    const wide = await tab.evaluate(() => document.documentElement.scrollWidth);
    check("[팬클럽] 휴대폰 폭에서 단계 카드가 화면의 5분의 1을 넘지 않는다", tall < 844 / 5 && wide <= 390, `${Math.round(tall)}px, 가로 ${wide}px`);
    const barTall = (await box(".topbar")).height;
    check("[팬클럽] 휴대폰 폭에서 늘 떠 있는 머리글이 한 줄이다", barTall < 60, `${Math.round(barTall)}px`);
    await tab.locator(".step").nth(4).click();
    const go = tab.getByRole("button", { name: /이어서 기록/ });
    const label = await go.innerText();
    await go.click();
    await tab.waitForFunction(() => { const y = document.getElementById("record").getBoundingClientRect().top; return y > 0 && y < 120; });
    const at = (await box("#record")).y;
    await tab.setViewportSize({ width: 1280, height: 844 });
    const hidden = !(await go.isVisible());
    check("[팬클럽] 좁은 창에서 돌아오면 [이어서 기록]으로 기록 칸에 바로 가고, 넓은 창에는 나오지 않는다", label.includes(`남은 ${run.tcIds.length - 1}건`) && at < 120 && hidden, `${label}, ${Math.round(at)}px`);
    // (팬클럽 화면 끝)
  } finally { await browser.close(); }
}

async function repairVisit() {
  // ── 가전 출장 수리: 방문·요금 규칙, 그리고 리포트를 종이로 내기 ──
  const p = await create({ name: '출장 "수리" <시험>', domain: "custom", domainName: "가전 수리", platforms: ["iOS"], targetUrl: "", spec: "# 가전 출장 수리\n## 접수\n- 제품 모델명을 모르면 사진으로 접수할 수 있다.\n- 방문 시간은 두 시간 단위로 고른다.\n- 같은 제품은 접수가 끝나기 전에 다시 접수할 수 없다.\n- 주말 방문은 추가 요금 2만원이 붙는다.\n## 방문\n- 기사가 출발하면 도착 예정 시간을 알려 준다.\n- 기사가 두 번 방문했는데 집에 없으면 접수가 취소된다.\n- 방문 하루 전까지 시간을 바꿀 수 있다.\n- 기사의 전화번호는 수리가 끝나면 보이지 않는다.\n## 요금\n- 구입한 지 1년 안이면 무상으로 수리한다.\n- 고객 잘못으로 고장 나면 보증 기간이어도 요금을 받는다.\n- 견적이 제품값의 절반을 넘으면 새 제품을 권한다.\n- 수리하지 않아도 출장비 18,000원은 낸다.\n- 부품이 없으면 들어오는 날을 알려 준다.\n## 수리 뒤\n- 같은 고장이 3개월 안에 다시 나면 무료로 고쳐 준다.\n- 수리 내역서는 5년 동안 내려받을 수 있다.\n- 별점은 수리가 끝난 다음 날 한 번만 물어본다." });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[출장수리] 새 제품을 권한다는 문장을 접근 권한으로 읽지 않는다", !by("권한다").some((x) => /권한/.test(x.depth3)) && project.design.requirements.find((r) => r.id === reqOf("권한다")).risk !== "R1", `${by("권한다").map((x) => x.depth3).join(", ")}, ${project.design.requirements.find((r) => r.id === reqOf("권한다")).risk}`);
  check("[출장수리] 모델명을 모를 때 사진으로 접수하는 것을 둘 다 없는 때와 흐린 사진으로 확인한다", want("모델명", "비우고 사진").includes("접수된다") && want("모델명", "도 사진도 없음").includes("되지 않고") && asked("모델명").includes("알아볼 수 없으면"), `${data("모델명")} | ${asked("모델명")}`);
  check("[출장수리] 두 시간 단위 방문 시간을 지난 칸과 다 찬 칸으로 확인한다", want("두 시간 단위", "12:30에").includes("고를 수 없다") && want("두 시간 단위", "10:00~12:00 칸을 고름").includes("10:00~12:00") && asked("두 시간 단위").includes("몇 시부터"), `${data("두 시간 단위")} | ${asked("두 시간 단위")}`);
  check("[출장수리] 같은 제품을 다시 접수하는 것을 끝난 뒤, 다른 제품, 연달아 누른 때로 확인한다", want("같은 제품", "진행 중인").includes("접수되지 않는다") && want("같은 제품", "끝난").includes("접수된다") && want("같은 제품", "두 번").includes("하나만") && asked("같은 제품").includes("취소하면"), `${data("같은 제품")} | ${asked("같은 제품")}`);
  check("[출장수리] 주말 추가 요금을 금·토·일·월요일과 평일로 바꾼 때로 확인한다", want("주말 방문은", "금요일").includes("없다") && want("주말 방문은", "토요일 방문").includes("2만원이 더 붙는다") && want("주말 방문은", "월요일로 바꿈").includes("빠진다") && asked("주말 방문은").includes("공휴일"), `${data("주말 방문은")} | ${asked("주말 방문은")}`);
  check("[출장수리] 출발 안내를 출발 전, 늦어진 때, 잘못 누른 때로 확인한다", want("출발하면", "아직").includes("않는다") && want("출발하면", "출발을 누름").includes("알려 준다") && asked("출발하면").includes("늦어지면"), `${data("출발하면")} | ${asked("출발하면")}`);
  check("[출장수리] 두 번 방문했는데 없는 때를 한 번, 두 번, 두 번째에 만난 때로 확인한다", want("집에 없으면", "1번 방문").includes("그대로") && want("집에 없으면", "2번 방문").includes("취소된다") && want("집에 없으면", "2번째에").includes("않는다") && asked("집에 없으면").includes("출장비"), `${data("집에 없으면")} | ${asked("집에 없으면")}`);
  check("[출장수리] 기사 전화번호를 수리 전후와 켜 둔 화면으로 확인한다", want("전화번호", "수리 진행 중").includes("보인다") && want("전화번호", "수리가 끝남").includes("보이지 않는다") && want("전화번호", "켜 둔").includes("보이지 않는다") && asked("전화번호").includes("연락하는지"), `${data("전화번호")} | ${asked("전화번호")}`);
  check("[출장수리] 무상 수리 1년을 하루 전, 지난 뒤, 접수 뒤 기간이 끝난 때로 확인한다", want("1년 안이면", "4월 9일").includes("무상으로 수리한다") && want("1년 안이면", "4월 11일").includes("않는다") && asked("1년 안이면").includes("무엇으로"), `${data("1년 안이면")} | ${asked("1년 안이면")}`);
  check("[출장수리] 고객 잘못 고장을 그냥 고장, 보증이 끝난 때와 견줘 확인한다", want("고객 잘못", "떨어뜨림").includes("요금을 받는다") && want("고객 잘못", "보증 기간, 평소대로").includes("받지 않는다") && asked("고객 잘못").includes("누가"), `${data("고객 잘못")} | ${asked("고객 잘못")}`);
  check("[출장수리] 견적이 제품값의 절반인 때를 299,000원, 300,000원, 301,000원으로 확인한다", want("절반을 넘으면", "299,000원").includes("않는다") && want("절반을 넘으면", "300,000원").includes("않는다") && want("절반을 넘으면", "301,000원").includes("권한다") && asked("절반을 넘으면").includes("산 값"), `${data("절반을 넘으면")} | ${asked("절반을 넘으면")}`);
  check("[출장수리] 출장비를 수리받은 때, 받지 않은 때, 고장이 아닌 때로 확인한다", want("출장비", "수리를 받음").includes("한 번만") && want("출장비", "받지 않음").includes("18,000원만 낸다") && want("출장비", "고장이 아님").includes("18,000원만") && asked("출장비").includes("방문하기 전에"), `${data("출장비")} | ${asked("출장비")}`);
  check("[출장수리] 부품이 들어오는 날을 하나만 있는 때와 날짜를 모르는 때로 확인한다", want("들어오는 날", "하나도 없음").includes("도착 예정일이 날짜로") && want("들어오는 날", "아직 모르는").includes("PM에게") && asked("들어오는 날").includes("늦어지면"), `${data("들어오는 날")} | ${asked("들어오는 날")}`);
  check("[출장수리] 별점을 끝난 날, 다음 날, 답하지 않은 때로 확인한다", want("별점은", "오늘 끝남").includes("묻지 않는다") && want("별점은", "어제 끝남").includes("한 번 묻는다") && want("별점은", "답하지 않음").includes("다시 묻지") && asked("별점은").includes("몇 시에"), `${data("별점은")} | ${asked("별점은")}`);
  // (출장수리 점검 끝)
  const run = (await p.act("startManualRun")).project.runs[0];
  for (const [i, tcId] of run.tcIds.entries()) await p.act("recordManual", { runId: run.id, tcId, status: i ? "PASS" : "FAIL", message: i ? "" : "단추가 눌리지 않음" });
  const report = async () => (await fetch(`${HUB}/api/projects/${p.id}/export?type=report-html&runId=${run.id}`)).text();
  const browser = await chromium.launch();
  try {
    const paper = await browser.newPage({ viewport: { width: 800, height: 1000 } });
    await paper.setContent(await report());
    await paper.emulateMedia({ media: "print" });
    check("[출장수리] 인쇄한 표가 다음 쪽으로 넘어가도 제목줄이 다시 나온다", await paper.evaluate(() => [...document.querySelectorAll("table.t")].every((t) => t.tHead && getComputedStyle(t.tHead).display === "table-header-group")), `표 ${await paper.locator("table.t").count()}개`);
    const foot = await paper.evaluate(() => [...document.styleSheets[0].cssRules].filter((r) => r.type === 6).map((r) => r.cssText).join(""));
    check("[출장수리] 인쇄한 종이마다 과제 이름과 쪽 번호가 있다", foot.includes("counter(pages)") && foot.includes("출장  수리   시험") && !foot.includes("<"), foot.slice(0, 160));
    check("[출장수리] 리포트의 글이 낱말 중간에서 끊기지 않는다", (await paper.evaluate(() => getComputedStyle(document.querySelector("table.t td")).wordBreak)) === "keep-all", "keep-all");
    const early = await paper.locator(".now").innerText();
    await p.act("finishManualRun", { runId: run.id });
    await paper.setContent(await report());
    check("[출장수리] 다 적고 마무리하지 않은 리포트는 결함이 빠졌다고 알리고, 마무리하면 결함이 실린다", early.includes("모두 기록했지만") && early.includes("[수동 실행 마무리]") && !(await paper.locator(".now").count()) && (await paper.locator("article").count()) === 1, early);
    await paper.evaluate(() => { window.print = () => { window.printed = true; }; });
    const onPaper = await paper.locator(".print").isVisible();
    await paper.emulateMedia({ media: "screen" });
    await paper.locator(".print").click();
    check("[출장수리] 리포트에서 바로 인쇄할 수 있고, 그 단추는 종이에 나오지 않는다", !onPaper && await paper.evaluate(() => window.printed === true), "인쇄 창");
    const roomy = (await paper.locator("article").boundingBox()).height;
    await paper.emulateMedia({ media: "print" });
    const tight = (await paper.locator("article").boundingBox()).height;
    check("[출장수리] 인쇄할 때는 결함을 촘촘히 담아 종이를 아낀다", tight < 260 && tight < roomy * 0.8, `화면 ${Math.round(roomy)}px → 종이 ${Math.round(tight)}px`);
    // (출장수리 화면 끝)
  } finally { await browser.close(); }
}

async function careHome() {
  // ── 요양원 보호자 앱: 면회·이용료 규칙, 그리고 주소와 뒤로 가기로 오가기 ──
  const p = await create({ name: "요양원 시험", domain: "custom", domainName: "요양원", platforms: ["iOS"], targetUrl: "", spec: "# 요양원 보호자 앱\n## 면회\n- 면회는 하루 전까지 예약해야 한다.\n- 한 번에 보호자 네 명까지 들어갈 수 있다.\n- 면회 시간은 30분이고 끝나기 5분 전에 알려 준다.\n- 열이 37.5도 이상이면 면회할 수 없다.\n- 같은 날 한 어르신에게 면회는 한 번만 잡을 수 있다.\n## 소식\n- 식사량은 끼니마다 전부, 절반, 거의 못 드심 가운데 하나로 적는다.\n- 어르신이 넘어지면 보호자에게 바로 전화한다.\n- 사진은 등록된 보호자만 볼 수 있다.\n- 하루 소식은 저녁 7시에 한 번에 보낸다.\n- 담당 요양보호사가 바뀌면 보호자에게 알린다.\n## 돈\n- 이용료는 매달 25일에 청구한다.\n- 외박한 날은 식비를 빼 준다.\n- 보호자가 여러 명이면 이용료를 나누어 낼 수 있다.\n## 보호자\n- 대표 보호자는 한 명이고 바꾸려면 지금 대표가 동의해야 한다.\n- 외출은 대표 보호자가 신청하고 시설이 승인해야 한다.\n- 돌아오기로 한 시간보다 30분 늦으면 보호자에게 전화한다." });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[요양원] 하루 전까지 하는 예약을 전날 23:59와 당일 00:00으로 확인한다", want("하루 전까지", "19일 23:59").includes("예약된다") && want("하루 전까지", "20일 00:00").includes("되지 않고") && asked("하루 전까지").includes("늦게 예약할"), `${data("하루 전까지")} | ${asked("하루 전까지")}`);
  check("[요양원] 면회 30분을 24분, 25분, 30분, 일찍 끝낸 때로 확인한다", want("끝나기 5분", "14:24").includes("아직") && want("끝나기 5분", "14:25").includes("한 번 알린다") && want("끝나기 5분", "일찍").length > 0 && want("끝나기 5분", "14:20에 끝냄").includes("알리지 않는다") && asked("끝나기 5분").includes("늦게 시작"), `${data("끝나기 5분")} | ${asked("끝나기 5분")}`);
  check("[요양원] 식사량을 하나씩, 둘을 함께, 고르지 않은 때로 확인한다", want("식사량", "차례로").includes("하나만 저장") && want("식사량", "함께").includes("하나만 남는다") && want("식사량", "아무것도").includes("저장되지 않고") && asked("식사량").includes("나중에 고칠"), `${data("식사량")} | ${asked("식사량")}`);
  check("[요양원] 넘어졌을 때 전화를 한밤중, 받지 않은 때, 다른 어르신으로 확인한다", want("넘어지면", "새벽 3시").includes("전화한다") && want("넘어지면", "다른 어르신").includes("하지 않는다") && asked("넘어지면").includes("몇 분 안에"), `${data("넘어지면")} | ${asked("넘어지면")}`);
  check("[요양원] 하루 소식을 여러 개 적은 날, 보내기 전, 없는 날로 확인한다", want("하루 소식", "3개를 적음, 19:00").includes("모두 들어") && want("하루 소식", "18:59").includes("아직") && want("하루 소식", "하나도").includes("빈 알림") && asked("하루 소식").includes("급한 소식은"), `${data("하루 소식")} | ${asked("하루 소식")}`);
  check("[요양원] 외박한 날 식비를 외박이 없는 달, 이틀, 달이 바뀐 때로 확인한다", want("외박한 날", "하지 않음").includes("그대로") && want("외박한 날", "이틀").includes("이틀 치 식비가 빠진다") && asked("외박한 날").includes("돌아온 날"), `${data("외박한 날")} | ${asked("외박한 날")}`);
  check("[요양원] 이용료를 한 명, 두 명, 세 명이 나눈 때와 한 사람만 낸 때로 확인한다", want("여러 명이면", "3명").includes("1원도") && want("여러 명이면", "1명만 냄").includes("덜 낸") && asked("여러 명이면").includes("누구에게 다시"), `${data("여러 명이면")} | ${asked("여러 명이면")}`);
  check("[요양원] 대표 보호자를 동의, 거절, 답 없음, 둘이 요청한 때로 확인한다", want("한 명이고", "대표가 동의함").includes("한 명뿐") && want("한 명이고", "거절함").includes("바뀌지 않는다") && want("한 명이고", "함께 요청").includes("두 명이 되지") && asked("한 명이고").includes("닿지 않으면"), `${data("한 명이고")} | ${asked("한 명이고")}`);
  check("[요양원] 외출을 승인 전, 거절, 대표가 아닌 사람이 신청한 때로 확인한다", want("외출은", "아직").includes("할 수 없다") && want("외출은", "아닌 사람").includes("신청되지 않는다") && asked("외출은").includes("시각을 바꾸면"), `${data("외출은")} | ${asked("외출은")}`);
  // (요양원 점검 끝)
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage({ viewport: { width: 1280, height: 850 } });
    const on = (t) => tab.locator("[aria-current=step] .t", { hasText: t }).waitFor({ timeout: 8000 }).then(() => true, () => false);
    const step = (i) => tab.locator(".step").nth(i).click();
    const at = () => new URL(tab.url()).hash;
    await tab.goto(`${HUB}/projects/${p.id}`);
    await on("④ 실행");
    await step(1); await step(2);
    await tab.goBack();
    const back = await on("① 요구사항 분석");
    await tab.goForward();
    const forth = await on("② 테스트 설계");
    await tab.reload();
    const again = await on("② 테스트 설계");
    check("[요양원] 뒤로·앞으로 가기와 새로고침이 보던 단계로 간다", back && forth && again && at() === "#design", `${back} ${forth} ${again} ${at()}`);
    await step(0);
    await tab.getByRole("button", { name: "기획서 수정" }).click();
    await tab.locator("textarea").first().fill("# 고치던 글");
    tab.once("dialog", (d) => d.dismiss());
    await tab.goBack();
    await tab.waitForTimeout(300);
    const stay = (await on("기획서")) && (await tab.locator("textarea").first().inputValue()) === "# 고치던 글" && at() === "#spec";
    tab.once("dialog", (d) => d.accept());
    await tab.goBack();
    const left = await on("② 테스트 설계");
    check("[요양원] 고치던 글이 있으면 뒤로 가기 전에 묻고, 취소하면 그대로 남는다", stay && left, `${stay} ${left}`);
    await step(3);
    await tab.locator("tbody tr").nth(6).click();
    const opened = at();
    await tab.reload();
    const kept = await tab.locator(".drawer").getByText(opened.slice(4), { exact: true }).first().waitFor({ timeout: 8000 }).then(() => true, () => false);
    await tab.evaluate(() => { location.hash = "#tc/TC-002"; });
    const linked = await tab.locator(".drawer").getByText("TC-002", { exact: true }).first().waitFor({ timeout: 8000 }).then(() => true, () => false);
    await tab.keyboard.press("Escape");
    await tab.locator(".drawer").waitFor({ state: "detached" });
    check("[요양원] 연 TC가 주소에 담겨 새로고침해도 이어 보고, 주소로 바로 연다", /^#tc.TC-/.test(opened) && kept && linked && at() === "#tc", `${opened} ${kept} ${linked} ${at()}`);
    await step(0);
    const map = tab.locator("textarea").first();
    await map.fill("save  저장 단추");
    let words = "";
    tab.once("dialog", (d) => { words = d.message(); d.dismiss(); });
    await step(1);
    const held = (await map.inputValue()) === "save  저장 단추" && at() === "#spec";
    await tab.getByRole("button", { name: "저장", exact: true }).click();
    await tab.getByText("저장했습니다").waitFor();
    await step(1);
    const free = await on("① 요구사항 분석");
    await step(0);
    check("[요양원] 실행 설정을 고치고 저장하지 않았으면 옮기기 전에 묻고, 저장하면 묻지 않는다", words.includes("저장하지 않은") && held && free, `${words} ${held} ${free}`);
    await tab.getByRole("button", { name: "기획서 수정" }).click();
    await tab.locator("textarea").first().fill("# 고치던 글");
    await tab.waitForTimeout(200);
    let kind = "";
    tab.once("dialog", (d) => { kind = d.type(); d.dismiss(); });
    await tab.evaluate(() => { setTimeout(() => location.reload(), 0); });
    await tab.waitForTimeout(600);
    const safe = await tab.locator("textarea").first().inputValue();
    tab.once("dialog", (d) => d.accept());
    await tab.reload();
    await on("기획서");
    check("[요양원] 고치던 글이 있으면 새로고침하기 전에 묻는다", kind === "beforeunload" && safe === "# 고치던 글", `${kind} ${safe}`);
    await p.act("startManualRun");
    await tab.reload();
    await step(4);
    await tab.locator("tbody tr").nth(9).click();
    const held9 = await tab.locator("#record h3").innerText();
    await tab.locator("#record textarea").fill("적다 만 글");
    await tab.reload();
    await tab.locator("#record").waitFor();
    const same9 = await tab.locator("#record h3").innerText();
    const memo9 = await tab.locator("#record textarea").inputValue();
    check("[요양원] 수동 실행을 새로고침해도 적던 TC와 글로 돌아온다", same9 === held9 && memo9 === "적다 만 글" && /^#run.+.TC-010$/.test(at()), `${same9} / ${memo9} / ${at()}`);
    await step(3);
    const find = tab.getByLabel("TC 검색");
    await find.fill("면회");
    const few = await tab.locator("tbody tr").count();
    await step(4); await step(3);
    const still = (await find.inputValue()) === "면회" && (await tab.locator("tbody tr").count()) === few;
    await find.fill("");
    check("[요양원] 다른 단계에 다녀와도 TC 검색 조건이 남는다", still && few < project.tcs.length, `면회 ${few}건`);
    await tab.goto(`${HUB}/projects/PRJ-none`);
    await tab.getByRole("button", { name: "과제 목록으로" }).click();
    const home = await tab.getByText("+ 새 기획서 등록").first().waitFor({ timeout: 8000 }).then(() => true, () => false);
    check("[요양원] 지운 과제의 주소로 들어오면 목록으로 갈 수 있다", home && new URL(tab.url()).pathname === "/", tab.url());
    // (요양원 화면 끝)
  } finally { await browser.close(); }
}

async function skiResort() {
  // ── 스키장: 리프트·장비·강습 규칙, 그리고 요구사항이 300개쯤 되는 긴 기획서 ──
  const spec = "# 스키장 앱\n## 리프트\n- 오전권은 9시부터 13시까지 쓸 수 있다.\n- 리프트권을 산 날이 아니면 쓸 수 없다.\n- 바람이 초속 15m를 넘으면 리프트를 멈춘다.\n- 리프트가 30분 넘게 멈추면 이용권을 환불한다.\n- 리프트권을 잃어버리면 한 번 다시 발급한다.\n## 슬로프\n- 상급 코스에 들어가면 경고가 뜬다.\n- 슬로프마다 열림과 닫힘을 보여 준다.\n- 눈이 오면 슬로프 정보를 10분마다 새로 고친다.\n## 장비\n- 키와 몸무게를 적으면 스키 길이를 추천한다.\n- 장비를 늦게 반납하면 1시간마다 5,000원을 받는다.\n- 부츠가 맞지 않으면 한 번 무료로 바꿔 준다.\n- 헬멧은 어린이에게 무료로 빌려준다.\n## 강습\n- 강습은 최소 세 명이 모여야 열린다.\n- 강사가 아프면 다른 강사로 바꾸고 미리 알린다.\n- 강습생이 10분 넘게 늦으면 기다리지 않고 시작한다.\n## 안전\n- 다친 사람이 구조를 부르면 위치가 구조대에 전달된다.\n- 폐장 30분 전에 안내 방송 알림을 보낸다.";
  const p = await create({ name: "스키장 시험", domain: "custom", domainName: "스키장", platforms: ["iOS"], targetUrl: "", spec });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[스키장] 산 날만 쓰는 리프트권을 산 날, 다음 날, 자정을 넘긴 때로 확인한다", want("산 날이", "5월 20일에 씀").includes("쓸 수 있다") && want("산 날이", "5월 21일에 씀").includes("없다") && want("산 날이", "00:01").includes("PM에게") && asked("산 날이").includes("미리 산"), `${data("산 날이")} | ${asked("산 날이")}`);
  check("[스키장] 잃어버린 리프트권을 두 번째 분실과 되찾은 표로 확인한다", want("잃어버리면", "1번째").includes("다시 발급된다") && want("잃어버리면", "2번째").includes("않는다") && want("잃어버리면", "잃어버렸던").includes("쓸 수 없다") && asked("잃어버리면").includes("무엇으로"), `${data("잃어버리면")} | ${asked("잃어버리면")}`);
  check("[스키장] 상급 코스 경고를 다른 코스, 경계, 화면이 꺼진 때로 확인한다", want("상급 코스", "코스에 들어감").includes("뜬다") && want("상급 코스", "아닌 곳").includes("뜨지 않는다") && asked("상급 코스").includes("확인해야"), `${data("상급 코스")} | ${asked("상급 코스")}`);
  check("[스키장] 슬로프 열림과 닫힘을 보는 중에 바뀐 때와 연결이 끊긴 때로 확인한다", want("슬로프마다", "바뀜").includes("닫힘") && want("슬로프마다", "끊김").includes("PM에게") && want("슬로프마다", "흑백").includes("구별") && asked("슬로프마다").includes("몇 분 안에"), `${data("슬로프마다")} | ${asked("슬로프마다")}`);
  check("[스키장] 눈 올 때 10분마다 고치는 정보를 9분, 10분, 그친 뒤로 확인한다", want("눈이 오면", "고친 지 9분").includes("아직") && want("눈이 오면", "고친 지 10분").includes("새로 고쳐진다") && asked("눈이 오면").includes("오지 않을 때"), `${data("눈이 오면")} | ${asked("눈이 오면")}`);
  check("[스키장] 키와 몸무게 추천을 하나만 적은 때, 0cm, 고친 때로 확인한다", want("몸무게", "빈칸").includes("추천하지 않고") && want("몸무게", "0cm, 몸무게").length > 0 && want("몸무게", "180cm로").includes("고친 키") && asked("몸무게").includes("어느 범위"), `${data("몸무게")} | ${asked("몸무게")}`);
  check("[스키장] 늦은 반납을 제시간, 1시간, 3시간, 10분으로 확인한다", want("늦게 반납", "18:00에 반납").includes("더 받지 않는다") && want("늦게 반납", "19:00").includes("5,000원") && want("늦게 반납", "21:00").includes("15,000원") && asked("늦게 반납").includes("다 채우지"), `${data("늦게 반납")} | ${asked("늦게 반납")}`);
  check("[스키장] 맞지 않는 부츠를 두 번째 바꾼 때와 맞는 것이 없는 때로 확인한다", want("맞지 않으면", "1번째").includes("무료로 바꿔") && want("맞지 않으면", "2번째").includes("무료가 아니다") && asked("맞지 않으면").includes("2번째부터"), `${data("맞지 않으면")} | ${asked("맞지 않으면")}`);
  check("[스키장] 헬멧 무료를 어린이가 아닌 사람과 함께 빌린 때로 확인한다", want("헬멧은", "아닌 사람이").includes("무료가 아니다") && want("헬멧은", "하나씩").includes("어린이 것만") && asked("헬멧은").includes("몇 살까지"), `${data("헬멧은")} | ${asked("헬멧은")}`);
  check("[스키장] 강습 최소 인원을 두 명, 세 명, 모인 뒤 빠진 때로 확인한다", want("최소 세 명", "신청 2명").includes("열리지 않는다") && want("최소 세 명", "신청 3명").includes("열린다") && asked("최소 세 명").includes("언제까지"), `${data("최소 세 명")} | ${asked("최소 세 명")}`);
  check("[스키장] 아픈 강사를 대신할 사람이 있을 때와 없을 때로 확인한다", want("강사가 아프면", "강사가 있음").includes("바뀌고") && want("강사가 아프면", "강사가 없음").includes("PM에게") && want("강사가 아프면", "다른 강사에게").includes("가지 않는다") && asked("강사가 아프면").includes("돌려받을"), `${data("강사가 아프면")} | ${asked("강사가 아프면")}`);
  check("[스키장] 구조 요청을 신호가 약한 곳, 위치를 끈 때, 잘못 누른 때로 확인한다", want("구조를", "사람이 구조를 부름").includes("구조대에 전달된다") && data("구조를").includes("끊긴 곳") && data("구조를").includes("취소함") && asked("구조를").includes("받지 못하면"), `${data("구조를")} | ${asked("구조를")}`);
  // (스키장 점검 끝)
  const rules = spec.split("\n").filter((l) => l.startsWith("- "));
  const long = Array.from({ length: 18 }, (_, k) => `## ${k + 1}구역\n${rules.map((l) => l.replace("- ", `- ${k + 1}구역에서 `)).join("\n")}`).join("\n");
  const big = await create({ name: "긴 스키장 기획서", domain: "custom", domainName: "스키장", platforms: ["iOS", "Android"], targetUrl: "", spec: long });
  await big.act("analyze");
  await big.act("design");
  await big.act("generateTcs", { force: true });
  const all = (await big.act("startManualRun")).project;
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage({ viewport: { width: 1280, height: 850 } });
    tab.on("dialog", (d) => d.accept());
    await tab.goto(`${HUB}/projects/${big.id}#run`);
    const note = tab.locator("#record textarea");
    await note.waitFor();
    const began = Date.now();
    await note.pressSequentially("리프트가 멈추지 않고 계속 움직임");
    await tab.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const pace = Math.round((Date.now() - began) / 18);
    check("[스키장] TC가 천 건인 실행에서도 글을 쓸 때 밀리지 않는다", all.tcs.length > 1000 && pace < 400, `TC ${all.tcs.length}건, 글자당 ${pace}ms`);
    const seek = tab.getByLabel("실행할 TC 찾기");
    await seek.fill("환불 android");
    const rows = tab.locator("#record").locator("xpath=..").locator("tbody tr");
    const hits = await rows.count();
    await rows.first().click();
    const first = await tab.locator("#record h3").innerText();
    await note.fill("");
    await tab.getByRole("button", { name: "PASS", exact: true }).click();
    await tab.waitForFunction((t) => document.querySelector("#record h3").innerText !== t, first);
    const second = await tab.locator("#record h3").innerText();
    const rest = await tab.getByRole("button", { name: /^남은 .*BLOCKED/ }).innerText();
    await seek.fill("없는말");
    const none = await tab.getByText("찾는 TC가 없습니다").isVisible();
    await seek.fill("");
    check("[스키장] 긴 실행에서 TC를 찾아, 찾은 것만 이어서 기록한다", hits > 10 && hits < 200 && first.includes("멈추면") && second.includes("멈추면") && rest.includes(`남은 ${hits - 1}건`) && none, `${hits}건, ${second}, ${rest}`);
    await tab.locator(".step").nth(1).click();
    const box = tab.getByLabel("문의 찾기");
    await box.fill("3구역 환불");
    const table = tab.locator(".table-wrap.cards tbody tr");
    const some = await table.count();
    await box.fill("");
    await tab.getByLabel("문의 고르기").selectOption("P0");
    const urgent = await table.count();
    const p0 = all.analysis.questions.filter((q) => q.priority === "P0").length;
    check("[스키장] 문의가 많으면 찾거나 급한 것(P0)만 골라 본다", some > 0 && some < 5 && urgent === p0 && p0 < all.analysis.questions.length, `3구역 환불 ${some}건, P0 ${urgent}건`);
    // (스키장 화면 끝)
  } finally { await browser.close(); }
}

async function weddingHall() {
  // ── 결혼식장: 예약·식대·하객 규칙, 그리고 같은 과제를 두 창에서 함께 고칠 때 ──
  const spec = "# 결혼식장 앱\n## 예약\n- 예식은 하루에 홀마다 다섯 번까지 받는다.\n- 예식 사이에는 30분을 비워 둔다.\n- 계약하고 7일 안에 취소하면 계약금을 모두 돌려준다.\n- 예식 90일 전부터는 날짜를 바꿀 수 없다.\n- 성수기에는 대관료가 20% 비싸다.\n## 식사\n- 보증 인원보다 적게 와도 보증 인원만큼 식대를 낸다.\n- 보증 인원은 예식 7일 전까지 바꿀 수 있다.\n- 식권은 한 장으로 한 번만 쓸 수 있다.\n- 초등학생은 식대를 반만 받는다.\n## 준비\n- 신랑과 신부가 모두 동의해야 계약이 끝난다.\n- 식순은 끌어서 순서를 바꿀 수 있다.\n- 배경 음악은 곡마다 10MB까지 올릴 수 있다.\n- 준비할 일을 마치면 줄이 그어진다.\n## 하객\n- 주차는 두 시간까지 무료다.\n- 하객이 QR 코드를 찍으면 좌석을 알려 준다.\n- 축하 글은 신랑과 신부가 승인해야 보인다.\n- 예식이 끝나면 다음 날 사진을 받을 수 있다.";
  const p = await create({ name: "결혼식장 시험", domain: "custom", domainName: "결혼식장", platforms: ["iOS"], targetUrl: "", spec });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[결혼식장] '두 시간까지 무료'를 넘기면 막힌다고 단정하지 않는다", want("주차는", "2시간") === want("주차는", "1시간") && want("주차는", "3시간").includes("무료가 아니다") && !want("주차는", "3시간").includes("허용되지") && asked("주차는").includes("요금을"), `${want("주차는", "3시간")} | ${asked("주차는")}`);
  check("[결혼식장] '하루에 홀마다 다섯 번'을 다른 홀, 취소한 뒤, 동시 예약으로 확인한다", want("홀마다", "5번째").includes("받는다") && want("홀마다", "6번째").includes("받지 않는다") && data("홀마다").includes("다른 홀") && want("홀마다", "동시에").includes("한 사람만") && asked("홀마다").includes("기다릴"), `${data("홀마다")} | ${asked("홀마다")}`);
  check("[결혼식장] 비워 둘 30분을 29분, 30분, 앞에 넣은 때로 확인한다", want("사이에는", "13:29 시작").includes("없다") && want("사이에는", "13:30 시작").includes("있다") && want("사이에는", "13:01에 끝나는").includes("없다") && asked("사이에는").includes("늦게 끝나면"), `${data("사이에는")} | ${asked("사이에는")}`);
  check("[결혼식장] 성수기 대관료를 금액으로, 계약한 날과 쓰는 날이 다른 때로 확인한다", want("성수기", "성수기, 원래").includes("120,000원") && want("성수기", "아닌 날").includes("100,000원") && asked("성수기").includes("언제부터"), `${data("성수기")} | ${asked("성수기")}`);
  check("[결혼식장] 보증 인원을 적게, 꼭 맞게, 넘게 온 때로 확인한다", want("적게 와도", "150명").includes("200명 식대") && want("적게 와도", "201명").includes("PM에게") && asked("적게 와도").includes("넘게 오면"), `${data("적게 와도")} | ${asked("적게 와도")}`);
  check("[결혼식장] 식권을 계정이 아니라 식권 한 장으로, 두 번째와 동시에 찍은 때로 확인한다", want("식권은", "이미 쓴 식권").includes("쓸 수 없고") && want("식권은", "두 곳에서").includes("한 곳") && !data("식권은").includes("계정") && asked("식권은").includes("되돌릴"), `${data("식권은")} | ${asked("식권은")}`);
  check("[결혼식장] 초등학생 식대 반을 금액과 나누어지지 않는 값으로 확인한다", want("초등학생은", "초등학생 1명, 원래 식대 50,000원").length > 0 && data("초등학생은").includes("45,001원") && want("초등학생은", "어른 2명").includes("125,000원") && asked("초등학생은").includes("더 어린"), `${data("초등학생은")} | ${asked("초등학생은")}`);
  check("[결혼식장] 마친 일의 줄을 되돌린 때와 다시 켠 때로 확인한다", want("줄이 그어진다", "다시 누름").includes("없어진다") && want("줄이 그어진다", "껐다 켬").includes("그대로") && asked("줄이 그어진다").includes("아래로"), `${data("줄이 그어진다")} | ${asked("줄이 그어진다")}`);
  check("[결혼식장] QR 코드 좌석 안내를 바뀐 뒤, 다른 코드, 앱이 없는 하객으로 확인한다", want("QR 코드", "바꾼 뒤").includes("바뀐 좌석") && want("QR 코드", "관계없는").includes("읽을 수 없는") && data("QR 코드").includes("앱을 깔지 않은") && asked("QR 코드").includes("정해지지"), `${data("QR 코드")} | ${asked("QR 코드")}`);
  check("[결혼식장] 둘이 승인하는 축하 글을 승인 전, 한 사람만, 고친 뒤로 확인한다", want("축하 글은", "아무도").includes("보이지 않는다") && want("축하 글은", "신랑과 신부가 모두").startsWith("보인다") && data("축하 글은").includes("신랑만") && asked("축하 글은").includes("한 사람만"), `${data("축하 글은")} | ${asked("축하 글은")}`);
  check("[결혼식장] 다음 날 사진을 당일 23:59, 다음 날, 준비가 늦은 때로 확인한다", want("끝나면 다음 날", "23:59").includes("없다") && want("끝나면 다음 날", "5월 21일").includes("있다") && asked("끝나면 다음 날").includes("몇 시부터"), `${data("끝나면 다음 날")} | ${asked("끝나면 다음 날")}`);
  // (결혼식장 점검 끝)
  const browser = await chromium.launch();
  try {
    const [a, b] = await Promise.all([0, 1].map(async () => {
      const tab = await (await browser.newContext({ viewport: { width: 1280, height: 850 } })).newPage();
      tab.on("dialog", (d) => d.accept());
      await tab.goto(`${HUB}/projects/${p.id}#tc`);
      await tab.locator("tbody tr").nth(2).click();
      return tab;
    }));
    const wanted = (t) => t.locator(".drawer").getByRole("textbox", { name: "기대 결과", exact: true });
    const save = async (t) => { const got = t.waitForResponse((r) => r.request().method() === "POST"); await t.locator(".drawer").getByRole("button", { name: "저장", exact: true }).click(); return (await got).status(); };
    const kept = async () => (await p.get()).project.tcs[2].expected;
    await wanted(b).fill("둘째 창에서 쓰던 글");
    await wanted(a).fill("첫째 창에서 저장한 글");
    await save(a);
    const fresh = b.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(p.id));
    await b.evaluate(() => window.dispatchEvent(new Event("focus")));
    await fresh;
    await b.waitForTimeout(300);
    const first = [await save(b), await kept(), await wanted(b).inputValue()];
    await b.waitForTimeout(600);
    const again = [await save(b), await kept()];
    check("[결혼식장] 고치는 사이에 다른 창이 바꾼 칸은, 화면이 새로 고쳐진 뒤에도 말없이 덮어쓰지 않는다", first[0] === 409 && first[1] === "첫째 창에서 저장한 글" && first[2] === "둘째 창에서 쓰던 글" && again[0] === 200 && again[1] === "둘째 창에서 쓰던 글", JSON.stringify([first, again]));
    const run = (await p.act("startManualRun")).project.runs[0];
    await p.act("commentRun", { runId: run.id, message: "먼저 적은 의견" });
    const lost = await refused(() => p.act("commentRun", { runId: run.id, message: "나중 의견", was: { message: "" } }));
    const seenIt = (await p.act("commentRun", { runId: run.id, message: "합친 의견", was: { message: "먼저 적은 의견" } })).project.runs[0].comment;
    check("[결혼식장] 리포트에 실을 말도 다른 사람이 먼저 적었으면 알려 준다", lost?.includes("먼저 적은 의견") && seenIt === "합친 의견", lost);
    const tcId = run.tcIds[0];
    await p.act("recordManual", { runId: run.id, tcId, status: "PASS" });
    const seen = (await p.get()).project.runs[0].results[0];
    await p.act("recordManual", { runId: run.id, tcId, status: "FAIL", message: "다시 보니 안 됨" });
    const notCleared = await refused(() => p.act("clearManual", { runId: run.id, tcId, was: { status: seen.status, message: seen.message } }));
    const still = (await p.get()).project.runs[0].results.length;
    check("[결혼식장] 기록을 지우려는 사이에 다른 사람이 FAIL로 바꿨으면 지우지 않는다", notCleared?.includes("다시 보니 안 됨") && still === 1, notCleared);
    // (결혼식장 화면 끝)
  } finally { await browser.close(); }
}

async function farmMarket() {
  // ── 농산물 직거래: 번호·글머리 기호를 섞어 쓴 기획서 ──
  const spec = "[농산물 직거래 앱 기획서 v0.3]\n작성: 기획팀 / 2026-12-20\n\n1. 상품 올리기\n 1) 농부는 사진을 최소 3장 올려야 한다.\n 2) 수확한 날을 적지 않으면 상품을 올릴 수 없다.\n 3) 못난이 농산물은 30% 싸게 판다.\n 가. 가격은 kg당으로 적는다.\n 나. 다 팔리면 \"품절\"로 바뀐다.\n\n2. 주문\n ① 오후 2시 전에 주문하면 그날 보낸다.\n ② 산지가 다르면 배송비를 따로 받는다.\n ③ 비가 많이 와서 수확을 못 하면 주문을 취소하고 환불한다.\n - 예약 주문은 수확하는 날 결제된다\n   · 결제가 안 되면 하루 뒤에 다시 한다\n   · 두 번 안 되면 주문이 취소된다\n\n■ 받은 뒤\n▶ 상한 것이 오면 사진을 찍어 24시간 안에 신고한다.\n▶ 신고하면 농부가 이틀 안에 답해야 한다.\n※ 단순 변심은 환불하지 않는다.\n✅ 한 상자에 5kg까지 담는다\n☑️ 후기를 쓰면 다음 주문에서 1,000원을 깎아 준다\n\nⅢ. 농부\n(1) 농부는 매주 월요일에 지난주 판매 금액을 받는다.\n(2) 판매 수수료는 5%다.\n(3) 농부가 쉬는 날을 정하면 그날은 주문을 받지 않는다.\n\n[미정]\n- 해외 배송은 나중에 정한다\nQ) 선물 포장은 할 건가요?\nTODO: 농부 인증 방법\n~~쿠폰은 하루 한 장~~\n";
  const p = await create({ name: "직거래 시험", domain: "custom", domainName: "농산물 직거래", platforms: ["iOS"], targetUrl: "", spec });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  const read = async (text) => (await pipeline(await create({ name: "직거래 형식", domain: "custom", domainName: "농산물 직거래", platforms: ["iOS"], targetUrl: "", spec: text }))).project;
  const plainOnes = ["초등학생은 식대를 반만 받는다.", "식권은 한 장으로 한 번만 쓸 수 있다.", "하객이 QR 코드를 찍으면 좌석을 알려 준다."];
  const [bulleted, titled] = [await read(plainOnes.map((x) => `- ${x}`).join("\n")), await read(`1. 하객\n${plainOnes.map((x, i) => ` ${i + 1}) ${x}`).join("\n")}`)];
  check("[직거래] 번호를 붙인 제목 아래의 문장도 글머리 목록과 똑같이 나눠 확인한다", titled.tcs.length > 8 && titled.tcs.length === bulleted.tcs.length, `글머리 ${bulleted.tcs.length}건, 번호 제목 ${titled.tcs.length}건`);
  const numbered = await read("1. 하객\n1.1 초등학생은 식대를 반만 받는다.\n1.2 식권은 한 장으로 한 번만 쓸 수 있다.");
  const speed = await read("- 영상은 끊기지 않는다.\n1.5 배속으로 볼 수 있다.");
  check("[직거래] '1.1 문장'의 번호는 떼고 읽는다. '1.5 배속'은 그대로 둔다", numbered.design.requirements[0].description === "초등학생은 식대를 반만 받는다." && numbered.tcs.length > 6 && speed.design.requirements.some((r) => r.description.startsWith("1.5 배속")), numbered.design.requirements.map((r) => r.description).join(" | "));
  const echoed = (await read("1. 주차\n 1) 주차는 두 시간까지 무료다.\n 2) 차 번호를 미리 적을 수 있다.")).design.requirements.map((r) => r.description);
  check("[직거래] 문장이 제목으로 시작하면 제목을 또 붙이지 않는다", echoed[0] === "주차는 두 시간까지 무료다." && echoed[1].startsWith("주차: "), echoed.join(" | "));
  check("[직거래] 테스트 데이터의 상황에 목록 제목이 끼어들지 않는다", data("수확한 날을").includes(`"수확한 날을 적지 않으면"`) && !project.tcs.some((x) => /(?:상황: |")(?:상품 올리기|주문): /.test(x.testData)), data("수확한 날을"));
  check("[직거래] '나중에 정한다'는 TC를 만들지 않고 보류로 두고 묻는다", project.design.requirements.find((r) => r.description.includes("해외 배송")).scope === "보류" && !by("해외 배송").length && asked("해외 배송").includes("미정 부분"), asked("해외 배송"));
  check("[직거래] TODO로 남긴 메모를 버리지 않고 문의로 올린다", project.analysis.questions.some((q) => q.question.includes("농부 인증 방법")) && !reqOf("농부 인증 방법"), project.analysis.questions.filter((q) => !q.reqRef).map((q) => q.question).join(" | "));
  check("[직거래] '이틀 안에 답해야 한다'를 넘긴 때 막힌다고 단정하지 않는다", want("답해야", "48시간 되기 1분 전").includes("제때") && want("답해야", "지나도록").includes("PM에게") && !by("답해야").some((x) => x.expected.includes("허용되지")) && asked("답해야").includes("답하지 않으면"), `${data("답해야")} | ${asked("답해야")}`);
  check("[직거래] 환불하지 않는 경우를 상품 잘못, 보내기 전, 이유를 바꾼 때로 확인한다", want("단순 변심", "단순 변심으로 환불").includes("환불되지 않고") && want("단순 변심", "상한 상품").includes("환불된다") && asked("단순 변심").includes("받기 전"), `${data("단순 변심")} | ${asked("단순 변심")}`);
  check("[직거래] 품절을 하나 남은 때, 마지막 하나를 동시에 산 때, 취소한 때로 확인한다", want("다 팔리면", "1개를 삼").includes("품절") && want("다 팔리면", "동시에").includes("한 사람만") && data("다 팔리면").includes("취소"), data("다 팔리면"));
  check("[직거래] 못난이 농산물 할인을 금액으로, 여러 개와 나누어지지 않는 값으로 확인한다", want("못난이", "못난이 농산물, 원래 값 10,000원").includes("7,000원") && want("못난이", "3개").includes("21,000원") && want("못난이", "9,999원").includes("6999.30원"), `${data("못난이")} | ${want("못난이", "9,999원")}`);
  check("[직거래] 산지별 배송비를 같은 산지, 다른 산지, 섞인 때 금액으로 확인한다", want("산지가 다르면", "같은 상품").includes("3,000원을 한 번") && want("산지가 다르면", "다른 상품 2개, ").includes("6,000원") && asked("산지가 다르면").includes("한 곳만"), `${data("산지가 다르면")} | ${asked("산지가 다르면")}`);
  check("[직거래] 다시 하는 결제를 그사이 직접 결제한 때와 취소한 때로 확인한다", want("다시 한다", "직접 결제").includes("또 결제되지") && want("다시 한다", "주문을 취소").includes("다시 결제하지") && asked("다시 한다").includes("알리는지"), `${data("다시 한다")} | ${asked("다시 한다")}`);
  check("[직거래] 후기 할인을 그다음 주문, 후기를 지운 때, 더 싼 주문으로 확인한다", want("후기를 쓰면", "첫 주문").includes("1,000원을 깎는다") && want("후기를 쓰면", "두 번째 주문").includes("깎지 않는다") && want("후기를 쓰면", "싼 것").includes("0원 아래") && asked("후기를 쓰면").includes("언제까지"), `${data("후기를 쓰면")} | ${asked("후기를 쓰면")}`);
  check("[직거래] 수수료를 금액, 환불, 배송비로 확인한다", want("수수료는", "판매 금액 10,000원").includes("9,500원") && want("수수료는", "9,990원").includes("499.5원") && asked("수수료는").includes("배송비"), `${want("수수료는", "판매 금액 10,000원")} | ${asked("수수료는")}`);
  check("[직거래] 쉬는 날을 앞뒤 날, 이미 받은 주문, 다른 농부로 확인한다", want("쉬는 날을", "5월 20일에").includes("받지 않고") && want("쉬는 날을", "19일과").includes("받는다") && want("쉬는 날을", "있는 날을").includes("PM에게") && asked("쉬는 날을").includes("보내는 것도"), `${data("쉬는 날을")} | ${asked("쉬는 날을")}`);
  // (직거래 점검 끝)
}

async function karaoke() {
  // ── 코인 노래방: 방·곡 수·녹음 규칙, 그리고 Windows 고대비 화면 ──
  const spec = "# 코인 노래방 앱\n## 방\n- 빈 방은 초록색, 쓰는 방은 빨간색으로 보인다.\n- 방을 고르면 5분 동안 다른 사람이 고를 수 없다.\n- 밤 10시부터는 청소년이 들어갈 수 없다.\n- 방에 사람이 없으면 10분 뒤 불이 꺼진다.\n## 노래\n- 1,000원에 세 곡을 부를 수 있다.\n- 남은 곡은 다음에 와서 쓸 수 있다.\n- 반주가 시작되고 30초 안에 끄면 곡 수가 줄지 않는다.\n- 예약한 노래는 순서를 바꿀 수 있다.\n- 점수는 0점부터 100점까지 나온다.\n- 100점이 나오면 한 곡을 더 준다.\n- 노래 제목의 첫 글자만 적어도 찾을 수 있다.\n## 녹음\n- 녹음한 노래는 30일 뒤에 지워진다.\n- 녹음은 본인만 들을 수 있다.\n- 녹음을 공유하면 링크가 만들어진다.\n## 고장\n- 마이크가 고장 나면 직원을 부를 수 있다.\n- 기계가 멈추면 쓰던 곡 수를 돌려준다.\n- 기계가 돈을 먹으면 신고한 뒤 돌려받는다.";
  const p = await create({ name: "노래방 시험", domain: "custom", domainName: "코인 노래방", platforms: ["iOS", "Android"], targetUrl: "", spec });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s) && x.platform === "iOS");
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[노래방] '0점부터 100점까지 나온다'를 입력 제한처럼 다루지 않는다", !by("0점부터").some((x) => /허용|실패 안내/.test(x.expected)) && want("0점부터", "가장 높게").includes("100점을 넘지 않는다") && asked("0점부터").includes("어떤 때"), `${data("0점부터")} | ${asked("0점부터")}`);
  check("[노래방] 100점 덤을 99점, 100점, 마지막 곡으로 확인한다", want("100점이 나오면", "99점").includes("주지 않는다") && by("100점이 나오면").some((x) => x.expected.startsWith("남은 곡 수가 1 늘어난다")) && data("100점이 나오면").includes("마지막 곡") && asked("100점이 나오면").includes("또 100점"), `${data("100점이 나오면")} | ${asked("100점이 나오면")}`);
  check("[노래방] 1,000원에 세 곡을 500원, 2,000원, 부르다 더 넣은 때로 확인한다", want("세 곡을", "2,000원").includes("6곡") && want("세 곡을", "500원").includes("아직") && want("세 곡을", "1곡 남았을").includes("4곡") && asked("세 곡을").includes("모아 두는지"), `${data("세 곡을")} | ${asked("세 곡을")}`);
  check("[노래방] 남은 곡을 다음 날, 다른 지점, 다음 사람으로 확인한다", want("남은 곡은", "다음 날").includes("그대로") && want("남은 곡은", "다른 사람이").includes("쓸 수 없다") && asked("남은 곡은").includes("언제까지"), `${data("남은 곡은")} | ${asked("남은 곡은")}`);
  check("[노래방] 빈 방의 불을 9분, 10분, 그사이 들어온 때로 확인한다", want("불이 꺼진다", "지 9분").includes("켜져") && want("불이 꺼진다", "지 10분").includes("꺼진다") && want("불이 꺼진다", "들어옴").includes("다시 센다") && asked("불이 꺼진다").includes("무엇으로"), `${data("불이 꺼진다")} | ${asked("불이 꺼진다")}`);
  check("[노래방] 예약한 노래 순서를 나오는 중인 것과 옮기는 도중 시작된 때로 확인한다", want("순서를 바꿀", "셋째를").includes("다음에 나오고") && want("순서를 바꿀", "지금 나오는").includes("끊기지") && want("순서를 바꿀", "그 차례가").includes("두 번") && asked("순서를 바꿀").includes("다른 사람"), `${data("순서를 바꿀")} | ${asked("순서를 바꿀")}`);
  check("[노래방] 첫 글자 찾기를 초성, 영어 대소문자, 없는 글자로 확인한다", want("첫 글자만", "사").includes("시작하는") && data("첫 글자만").includes("ㅅㄹ") && data("첫 글자만").includes("Love Song") && asked("첫 글자만").includes("무엇부터"), `${data("첫 글자만")} | ${asked("첫 글자만")}`);
  check("[노래방] 본인만 듣는 녹음을 다른 계정, 로그아웃, 같은 기기의 다음 사람으로 확인한다", want("본인만", "만든 계정").includes("들을 수 있다") && want("본인만", "다른 계정으로 로그인해").includes("들을 수 없고") && want("본인만", "바꿔 로그인").includes("남지 않는다") && asked("본인만").includes("보내면"), `${data("본인만")} | ${asked("본인만")}`);
  check("[노래방] 공유 링크를 지운 뒤, 주소를 고친 때, 두 번 공유한 때로 확인한다", want("공유하면", "지운 뒤").includes("열리지 않고") && want("공유하면", "끝 글자").includes("다른 사람의") && asked("공유하면").includes("다시 막을"), `${data("공유하면")} | ${asked("공유하면")}`);
  check("[노래방] 직원 부르기를 여러 번 누른 때, 오지 않은 때, 취소한 때로 확인한다", want("고장 나면", "5번").includes("한 번만") && want("고장 나면", "오지 않음").includes("PM에게") && want("고장 나면", "취소").includes("직원에게도") && asked("고장 나면").includes("없는 시간"), `${data("고장 나면")} | ${asked("고장 나면")}`);
  check("[노래방] 멈춘 기계의 곡 수를 도중, 시작 전, 두 번 멈춘 때로 확인한다", want("기계가 멈추면", "시작하기 전에").includes("3개를 모두") && want("기계가 멈추면", "또 멈춤").includes("두 번 돌려주지") && asked("기계가 멈추면").includes("도중"), `${data("기계가 멈추면")} | ${asked("기계가 멈추면")}`);
  check("[노래방] 돈을 먹은 신고를 기록이 없는 때와 두 번 신고한 때로 확인한다", want("돈을 먹으면", "기록이 있고").includes("1,000원을 돌려받는다") && want("돈을 먹으면", "두 번 신고").includes("한 번만") && asked("돈을 먹으면").includes("며칠 안에"), `${data("돈을 먹으면")} | ${asked("돈을 먹으면")}`);
  // (노래방 점검 끝)
  const first = (await p.act("startManualRun")).project.runs[0];
  await p.act("recordManual", { runId: first.id, tcId: first.tcIds[0], status: "PASS" });
  const browser = await chromium.launch();
  try {
    const tab = await (await browser.newContext({ viewport: { width: 1280, height: 850 }, forcedColors: "active" })).newPage();
    await tab.goto(`${HUB}/projects/${p.id}#run`);
    await tab.locator("#record").waitFor();
    const line = (sel) => tab.locator(sel).first().evaluate((e) => { const c = getComputedStyle(e); return `${c.outlineStyle} ${c.outlineWidth}`; });
    const steps = [await line(".step.active"), await line(".step:not(.active)")];
    check("[노래방] 고대비 화면에서도 지금 보는 단계를 알 수 있다", steps[0] === "solid 3px" && steps[1].startsWith("none"), steps.join(" / "));
    const picked = [await line("tr.selected"), await line("tr.clickable:not(.selected)")];
    check("[노래방] 고대비 화면에서도 고른 줄을 알 수 있다", picked[0] === "solid 3px" && picked[1].startsWith("none"), picked.join(" / "));
    const pressed = [await line('.btn[aria-pressed="true"]'), await line('.btn[aria-pressed="false"]')];
    check("[노래방] 고대비 화면에서도 눌린 단추를 알 수 있다", pressed[0] === "solid 3px" && pressed[1].startsWith("none"), pressed.join(" / "));
    const fill = await tab.locator(".bar").first().evaluate((e) => [getComputedStyle(e).borderTopWidth, getComputedStyle(e.firstElementChild).backgroundColor !== getComputedStyle(e).backgroundColor]);
    check("[노래방] 고대비 화면에서도 진행 막대가 보인다", fill[0] === "1px" && fill[1], fill.join(" / "));
    // (노래방 화면 끝)
  } finally { await browser.close(); }
}

async function toolRental() {
  // ── 공구 대여소: 다른 프로그램으로 저장한 엑셀, 기한까지 하지 않았을 때 ──
  const p = await create({ name: "공구 시험", domain: "custom", domainName: "공구 대여소", platforms: ["Android"], targetUrl: "", spec: "# 공구 대여소 앱\n## 빌리기\n- 공구는 한 사람이 세 개까지 빌릴 수 있다.\n- 예약한 공구를 저녁 7시까지 찾아가지 않으면 예약이 취소된다.\n- 토요일까지 돌려주지 않으면 하루에 500원씩 연체료가 붙는다.\n- 3일 안에 결제하지 않으면 예약이 사라진다.\n- 전동 공구는 안전 영상을 끝까지 봐야 빌릴 수 있다.\n## 돌려주기\n- 돌려줄 때 사진을 찍어 올려야 한다.\n- 고장 난 채로 돌려주면 수리비를 청구한다.\n- 부품이 빠졌으면 빠진 부품만 따로 낼 수 있다.\n- 무인 반납함에 넣으면 문이 닫힐 때 반납이 끝난다.\n- 같은 공구를 이어서 빌리려면 다음 예약이 없어야 한다.\n- 빌린 공구를 다른 사람에게 넘길 수 없다." });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  const late = await create({ name: "공구 시험 2", domain: "custom", domainName: "공구", platforms: ["Android"], targetUrl: "", spec: "# 공구\n- 12월 24일까지 결제하지 않으면 주문이 취소된다.\n- 금요일 오후 6시까지 안 찾아가면 보관료가 붙는다.\n- 저녁 7시까지 오면 바로 받을 수 있다." });
  const said2 = (await pipeline(late)).project;
  const at = (n) => said2.tcs.filter((x) => x.reqId === `REQ-00${n}`).map((x) => `${x.testData}: ${x.expected}`).join(" / ");
  check("[공구] 저녁 7시까지 찾아가지 않으면 취소면, 7시를 넘겼을 때 취소된다", want("찾아가지 않으면", "18:59").includes("일어나지 않는다") && want("찾아가지 않으면", "19:00").includes("일어나지 않는다") && want("찾아가지 않으면", "19:01").startsWith("조건에 해당한다"), by("찾아가지 않으면").map((x) => `${x.testData}: ${x.expected}`).join(" / "));
  check("[공구] 날짜와 요일로 적은 기한도 넘겼을 때 일어나고, 오면은 그대로 둔다", /25일[^/]*: 조건에 해당한다/.test(at(1)) && /24일[^/]*일어나지 않는다/.test(at(1)) && at(2).includes("목요일 19:00: 아직 기한 전") && at(2).includes("금요일 18:01: 조건에 해당한다") && at(3).includes("19:00: 조건에 해당한다") && at(3).includes("19:01: 조건"), `${at(1)} | ${at(2)} | ${at(3)}`);
  check("[공구] 토요일까지 돌려주지 않으면을 그날 끝, 다음 날, 뒤늦게 돌려준 때로 확인한다", want("토요일까지", "밤 11시 59분").includes("기한 안") && want("토요일까지", "일요일 0시 1분").includes("일어나고") && want("토요일까지", "뒤늦게").includes("늘어나지는") && asked("토요일까지").includes("몇 시까지"), `${data("토요일까지")} | ${asked("토요일까지")}`);
  check("[공구] 영상을 끝까지 봐야 하는 규칙을 넘김, 중간에 나감, 다른 앱으로 확인한다", want("끝까지 봐야", "끌어다").includes("치지 않고") && want("끝까지 봐야", "절반쯤").includes("이어서") && want("끝까지 봐야", "처음부터").includes("빌릴 수 있다") && asked("끝까지 봐야").includes("한 번 보면"), `${data("끝까지 봐야")} | ${asked("끝까지 봐야")}`);
  check("[공구] 고장 난 채 돌려준 때를 멀쩡함, 뒤늦게 앎, 내지 않음으로 확인한다", want("고장 난", "멀쩡한").includes("수리비가 없다") && want("고장 난", "채로 돌려줌").length > 5 && want("고장 난", "다음 날").includes("PM에게") && want("고장 난", "또 빌리려").includes("먼저 내야") && asked("고장 난").includes("누가"), `${data("고장 난")} | ${asked("고장 난")}`);
  check("[공구] 무인 반납함을 문을 닫지 않음, 빈 채로 닫음, 인터넷 끊김으로 확인한다", want("반납함에", "열어 둔 채").includes("닫으라고") && want("반납함에", "아무것도").includes("PM에게") && want("반납함에", "끊김").includes("닫은 시각") && asked("반납함에").includes("비어 있으면"), `${data("반납함에")} | ${asked("반납함에")}`);
  check("[공구] 넘길 수 없는 것을 버튼, 캡처, 이름 바꿈, 본인으로 확인한다", want("넘길 수 없다", "상세 화면").includes("버튼이 없다") && want("넘길 수 없다", "캡처").includes("본인이 아니라고") && want("넘길 수 없다", "직접").includes("그대로") && asked("넘길 수 없다").includes("가족"), `${data("넘길 수 없다")} | ${asked("넘길 수 없다")}`);
  const words = await create({ name: "공구 시험 3", domain: "custom", domainName: "공구", platforms: ["Android"], targetUrl: "", spec: "# 공구\n- 저녁 7시까지 신청하지 않은 사람은 갈 수 없다.\n- 오후 5시까지 답하지 않아도 예약은 남는다.\n- 공지는 저녁 8시까지 올리지 않으면 안 된다." });
  const said3 = (await pipeline(words)).project;
  const on = (n) => said3.tcs.filter((x) => x.reqId === `REQ-00${n}`).map((x) => `${x.testData}: ${x.expected}`).join(" / ");
  check("[공구] 하지 않은 사람, 하지 않아도, 하지 않으면 안 된다를 뜻대로 읽는다", on(1).includes("19:01: 조건에 해당한다") && on(1).includes("19:00: 조건(") && on(2).includes("17:01: 다음 규칙이 적용된다: 예약은 남는다") && on(3).includes("20:00: 허용된다") && /20:01: 조건.*벗어나/.test(on(3)), [1, 2, 3].map(on).join(" | "));
  // (공구 점검 끝)
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const said = [];
    page.on("dialog", (d) => { said.push(d.message()); d.accept(); });
    await page.goto(`${HUB}/projects/${p.id}`);
    await page.locator(".step").nth(3).click();
    // 같은 표를 다른 프로그램이 저장하는 모양으로 만든다. x는 태그 앞에 붙는 이름
    const book = (x, state, note) => zip({
      "xl/workbook.xml": `<${x}workbook xmlns${x ? ":x" : ""}="m" xmlns:r="r"><${x}sheets><${x}sheet name="안 보임" sheetId="2" state="hidden" r:id="rId2"/><${x}sheet name="TC" sheetId="1"${state} r:id="rId1"/></${x}sheets></${x}workbook>`,
      "xl/_rels/workbook.xml.rels": '<Relationships xmlns="p"><Relationship Id="rId1" Type="w" Target="/xl/worksheets/sheet1.xml"/><Relationship Id="rId2" Type="w" Target="worksheets/sheet2.xml"/></Relationships>',
      ...Object.fromEntries([["sheet1", note], ["sheet2", "숨긴 시트의 값"]].map(([name, text]) => [`xl/worksheets/${name}.xml`, `<${x}worksheet xmlns${x ? ":x" : ""}="m"><${x}sheetData>${[["TC-ID", "비고"], ["TC-001", text]].map((r, i) => `<${x}row r="${i + 1}">${r.map((v, k) => `<${x}c r="${"AB"[k]}${i + 1}" t="inlineStr"><${x}is><${x}t>${v}</${x}t></${x}is></${x}c>`).join("")}<${x}c r="C${i + 1}" t="inlineStr"/></${x}row>`).join("")}</${x}sheetData></${x}worksheet>`])),
    });
    const put = async (buffer) => {
      const n = said.length;
      await page.getByLabel("엑셀에서 고친 파일").setInputFiles({ name: "검토.xlsx", mimeType: "", buffer });
      for (let i = 0; i < 40 && said.length === n; i++) await new Promise((r) => setTimeout(r, 100));
      await new Promise((r) => setTimeout(r, 800));
      return `${(await p.get()).project.tcs[0].note} | ${said.at(-1)?.split("\n")[0]}`;
    };
    const seen = await put(book("", ' state="visible"', "파이썬으로 저장"));
    check("[공구] 보이는 시트라고 적어 저장한 엑셀도 읽고, 숨긴 시트는 읽지 않는다", seen.startsWith("파이썬으로 저장"), seen);
    const named = await put(book("x:", "", "닷넷으로 저장"));
    check("[공구] 태그 앞에 이름이 붙은 엑셀도 읽는다", named.startsWith("닷넷으로 저장"), named);
    const empty = await put(book("", "", "빈칸이 섞임"));
    check("[공구] 글 칸이라고 적었지만 비어 있는 칸이 있어도 읽는다", empty.startsWith("빈칸이 섞임"), empty);
    const file = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=project-json`)).json();
    file.project.design.requirements.find((r) => r.id === reqOf("찾아가지 않으면")).conditions = ["저녁 7시까지"];
    const x = await create({ file });
    await page.goto(`${HUB}/projects/${x.id}`);
    await page.locator(".step").nth(3).click();
    const warn = page.getByLabel("잘못 읽은 값");
    await warn.locator("summary").click();
    const told = await warn.innerText();
    check("[공구] 기한을 거꾸로 읽던 버전의 과제를 열면 알려 준다", told.includes("1개") && told.includes("찾아가지 않으면"), told.replace(/\n/g, " / "));
    // (공구 화면 끝)
  } finally {
    await browser.close();
  }
}

async function optician() {
  // ── 안경점: 기한과 요일을 말로 적은 기획서 ──
  const p = await create({ name: "안경점 시험", domain: "custom", domainName: "안경점", platforms: ["Android"], targetUrl: "", spec: "# 동네 안경점 앱\n## 안경 맞추기\n- 맞춘 안경은 한 달 안에 찾아가야 한다.\n- 안경테는 산 날부터 일주일 안에 바꿀 수 있다.\n- 렌즈는 반년 안에 한 번 무료로 바꿔 준다.\n- 이번 주 할인은 토요일까지 받을 수 있다.\n- 시력 검사는 평일에만 예약할 수 있다.\n- 안경테는 서너 개까지 집으로 빌려 갈 수 있다.\n## 알림\n- 안경이 다 되면 문자로 알려 준다.\n- 시력을 잰 지 1년이 지나면 다시 재라고 알려 준다.\n- 지난번 도수와 많이 다르면 직원이 한 번 더 확인한다.\n- 콘택트렌즈는 도수가 없어도 처음에는 상담을 받아야 살 수 있다.\n- 부러진 안경은 사진을 올리면 고칠 수 있는지 알려 준다.\n- 가족의 도수도 함께 저장할 수 있다." });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[안경점] 반년 안에를 6개월로 읽어 하루 차이로 나눈다", data("반년 안에") === "6개월이 되기 하루 전 / 6개월이 되는 날 / 6개월이 지난 다음 날", `${data("반년 안에")} | ${asked("반년 안에")}`);
  check("[안경점] 1년이 지나면을 0년, 2년이 아니라 하루 차이로 나눈다", want("1년이 지나면", "하루 전").includes("해당하지 않아") && want("1년이 지나면", "지난 다음 날").includes("해당한다") && !data("1년이 지나면").includes("0년"), `${data("1년이 지나면")} | ${asked("1년이 지나면")}`);
  check("[안경점] 토요일까지를 마지막 날 끝, 다음 날, 열어 둔 채 넘긴 때로 확인한다", want("토요일까지", "일요일 0시 1분").includes("끝났다고") && want("토요일까지", "토요일 밤 11시 59분").includes("할 수 있다") && want("토요일까지", "열어 두고").includes("처리되지 않는다") && data("토요일까지").startsWith("금요일") && asked("토요일까지").includes("몇 시에"), `${data("토요일까지")} | ${asked("토요일까지")}`);
  check("[안경점] 평일에만 되는 것을 되는 날, 안 되는 날, 쉬는 날, 토요일에 신청한 때로 확인한다", want("평일에만", "월요일과 금요일").includes("할 수 있다") && want("평일에만", "토요일과 일요일").includes("언제 되는지") && want("평일에만", "토요일에 앱을").includes("고른 날을 본다") && asked("평일에만").includes("쉬는 날이면"), `${data("평일에만")} | ${asked("평일에만")}`);
  check("[안경점] 서너 개까지, 많이 다르면처럼 정해지지 않은 정도를 물어본다", asked("서너 개까지").includes("서너 개") && asked("많이 다르면").includes("많이 다르면"), `${asked("서너 개까지")} | ${asked("많이 다르면")}`);
  check("[안경점] 처음에 상담을 받아야 하는 물건을 받기 전, 받은 뒤, 두 번째, 신청만 한 때로 확인한다", want("처음에는 상담", "기록이 없는").includes("어디서") && want("처음에는 상담", "마친 뒤").startsWith("살 수 있다") && want("처음에는 상담", "두 번째").includes("바로 살") && want("처음에는 상담", "날짜만").includes("아직") && asked("처음에는 상담").includes("다른 곳"), `${data("처음에는 상담")} | ${asked("처음에는 상담")}`);
  check("[안경점] 사진으로 물어보기를 흐린 사진, 다른 파일, 사진을 바꾼 때로 확인한다", want("사진을 올리면", "어두운").includes("다시 찍어") && want("사진을 올리면", "PDF").includes("어떤 파일") && want("사진을 올리면", "바꿈").includes("섞이지") && asked("사진을 올리면").includes("얼마 안에"), `${data("사진을 올리면")} | ${asked("사진을 올리면")}`);
  check("[안경점] 가족의 도수를 두 사람, 같은 이름, 하나만 고침, 지움으로 확인한다", want("가족의 도수", "가족 한 명의").includes("섞이지") && want("가족의 도수", "이름이 같은").includes("가려") && want("가족의 도수", "고침").includes("내 것은 그대로") && data("가족의 도수").includes("도수를 고침") && asked("가족의 도수").includes("몇 명"), `${data("가족의 도수")} | ${asked("가족의 도수")}`);
  const other = await create({ name: "안경점 시험 2", domain: "custom", domainName: "안경점", platforms: ["Android"], targetUrl: "", spec: "# 안경점\n- 매장은 주말에만 문을 연다.\n- 상담원 연결은 평일에만 가능하다.\n- 고객센터는 평일에만 9시부터 18시까지 운영한다.\n- 주문은 토요일 오후 6시까지 할 수 있다.\n- 매장은 토요일에 오후 4시까지 운영한다." });
  const said = (await pipeline(other)).project;
  const seen = (n) => said.tcs.filter((x) => x.reqId === `REQ-00${n}`).map((x) => `${x.testData}: ${x.expected}`).join(" / ");
  check("[안경점] 주말에만 연다, 평일에만 가능하다처럼 끝나도 읽는다", seen(1).includes("월요일과 금요일을 고름") && seen(2).includes("토요일과 일요일을 고름"), `${seen(1)} | ${seen(2)}`);
  check("[안경점] 평일에만 9시부터 18시까지면 토요일 같은 시각도 확인한다", seen(3).includes("토요일 10:00: 평일이 아니므로") && seen(3).includes("18:01"), seen(3));
  check("[안경점] 토요일 오후 6시까지는 금요일 저녁과 일요일 낮도 확인하고, 되풀이되는 영업시간은 그대로 둔다", seen(4).includes("토요일 18:00") && seen(4).includes("금요일 19:00: 시각이 더 늦어도") && seen(4).includes("일요일 17:00: 시각이 더 일러도") && !seen(5).includes("일요일"), `${seen(4)} | ${seen(5)}`);
  // (안경점 점검 끝)
}

async function bathhouse() {
  // ── 목욕탕: 값을 잘못 읽던 버전에서 만든 과제 ──
  const spec = "# 동네 목욕탕 앱\n## 이용\n- 목욕탕은 새벽 5시부터 저녁 8시까지 이용할 수 있다.\n- 이용권은 1만 5천원까지 할인받을 수 있다.\n- 한 번 들어가면 1시간 30분까지 머물 수 있다.\n- 열네 살 이상만 혼자 들어갈 수 있다.\n- 수건은 두 장까지 빌릴 수 있다.\n## 때밀이\n- 때밀이는 순서대로 부른다.\n- 불러도 오지 않으면 다음 사람으로 넘어간다.\n- 때밀이 요금은 직원에게 바로 낸다.\n## 정기권\n- 정기권은 하루에 한 번만 쓸 수 있다.\n- 정기권을 잃어버리면 다시 만들어 준다.\n- 쉬는 날만큼 정기권 날짜를 늘려 준다.";
  const start = (text) => create({ name: "목욕탕 시험", domain: "custom", domainName: "목욕탕", platforms: ["iOS"], targetUrl: "", spec: text });
  const p = await start(spec);
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");

  // 0.25.0이 "저녁 8시까지"를 08:00으로, "1만 5천원까지"를 5,000원으로 읽어 만든 과제 파일
  const q = project.analysis.questions.find((x) => x.reqRef === "REQ-001" && x.category === "경계값");
  await p.act("answerQuestion", { qid: q.id, answer: "입구에서 막고 직원을 부릅니다" });
  const file = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=project-json`)).json();
  const swap = { "REQ-001": [/(19|20):/g, (_, h) => (h === "19" ? "07:" : "08:"), ["5시부터", "8시까지"]], "REQ-002": [/1([45]),(\d{3})/g, "$1,$2", ["5천원까지"]] };
  for (const [id, [from, to, conditions]] of Object.entries(swap)) {
    file.project.design.requirements.find((r) => r.id === id).conditions = conditions;
    for (const t of file.project.tcs.filter((t) => t.reqId === id)) {
      for (const k of ["testData", "steps", "depth3"]) t[k] = t[k].replace(from, to);
      delete t.aiSnapshot; // QA가 고친 것이 아니다
    }
  }
  // 문의에도 예전 값이 적혀 있다
  const asks = file.project.analysis.questions.find((y) => y.id === q.id);
  asks.question = '"5시부터, 8시까지" 조건을 벗어나면(예: 04:59, 08:01) 어떤 동작을 하고 어떤 문구를 보여 주나요?';
  const x = await create({ file });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on("dialog", (d) => d.accept());
    const box = page.getByLabel("잘못 읽은 값");
    await page.goto(`${HUB}/projects/${p.id}`);
    await page.locator(".step").nth(3).click();
    await page.getByText("TC-001").first().waitFor();
    const quiet = (await box.count()) === 0;
    await page.goto(`${HUB}/projects/${x.id}`);
    await page.locator(".step").nth(3).click();
    await box.locator("summary").click();
    const seen = await box.innerText();
    await box.getByRole("button", { name: "바르게 다시 분석" }).click();
    await box.waitFor({ state: "detached" });
    await x.act("design");
    const v = (await x.act("generateTcs")).project;
    await page.reload();
    await page.locator(".step").nth(3).click();
    await page.getByText("TC-001").first().waitFor();
    const fixed = v.tcs.filter((t) => ["REQ-001", "REQ-002"].includes(t.reqId)).map((t) => t.testData).join(" ");
    check("[목욕탕] 값을 잘못 읽던 버전의 과제를 열면 어느 요구사항인지 알리고, 다시 만들면 바른 값이 된다", quiet && seen.includes("2개") && seen.includes("20:00") && seen.includes("15,000원까지") && fixed.includes("20:00") && fixed.includes("15,000원") && !fixed.includes("08:00") && (await box.count()) === 0, `${seen.split("\n").slice(0, 4).join(" / ")} | ${fixed}`);
    check("[목욕탕] 물음 속의 값이 바르게 바뀌어도 PM 답변은 같은 요구사항에 남는다", !v.analysis.parkedAnswers?.length && v.analysis.questions.some((y) => y.reqRef === "REQ-001" && y.answer?.startsWith("입구에서")) && v.design.requirements[0].outside.startsWith("입구에서"), v.design.requirements[0].outside);
  } finally {
    await browser.close();
  }
  check("[목욕탕] 순서대로 부르기를 세 명, 동시 신청, 취소, 두 번 신청으로 확인한다", want("순서대로", "차례로").includes("몇 명") && want("순서대로", "같은 때").includes("겹치지") && want("순서대로", "취소").includes("당겨") && want("순서대로", "또 신청").includes("더 주지"), `${data("순서대로")} | ${asked("순서대로")}`);
  check("[목욕탕] 불러도 오지 않는 사람을 바로 온 때, 끝내 오지 않은 때, 늦게 온 때로 확인한다", want("불러도 오지", "1분 안에").includes("그대로") && want("불러도 오지", "정한 시간이").includes("두 사람") && want("불러도 오지", "부른 뒤에 옴").includes("PM에게") && asked("불러도 오지").includes("몇 분"), `${data("불러도 오지")} | ${asked("불러도 오지")}`);
  check("[목욕탕] 쉰 날만큼 늘리기를 이틀, 쉰 뒤에 산 때, 쉬는 날에 끝나는 때로 확인한다", want("쉬는 날만큼", "이틀 쉼").includes("11월 2일") && want("쉬는 날만큼", "뒤에 산").includes("늘지 않는다") && want("쉬는 날만큼", "취소하고").includes("PM에게") && asked("쉬는 날만큼").includes("이미 끝난"), `${data("쉬는 날만큼")} | ${asked("쉬는 날만큼")}`);
  // (목욕탕 점검 끝)
}

async function foodTruck() {
  // ── 푸드트럭: 말로 적은 금액, 나이, 날짜 ──
  const spec = "# 푸드트럭 앱\n## 트럭 찾기\n- 지금 여는 트럭을 내 위치에서 가까운 순으로 보여 준다.\n- 트럭이 자리를 옮기면 지도에서 바로 바뀐다.\n- 비가 많이 오면 사장님이 쉰다고 알릴 수 있다.\n- 단골 트럭이 근처에 오면 알려 준다.\n## 주문\n- 만 원 이상 주문하면 음료를 하나 준다.\n- 만 오천 원 이상부터 카드로 나눠 낼 수 있다.\n- 한 사람이 다섯 개까지 주문할 수 있다.\n- 다 되면 진동으로 알려 준다.\n- 재료가 떨어지면 메뉴가 저절로 닫힌다.\n- 십 분 안에 찾아가지 않으면 전화한다.\n## 사장님\n- 하루 매출을 저녁에 정리해서 보내 준다.\n- 자리는 이틀 전까지 신청해야 한다.";
  const start = (text) => create({ name: "푸드트럭 시험", domain: "custom", domainName: "푸드트럭", platforms: ["iOS"], targetUrl: "", spec: text });
  const p = await start(spec);
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  // 문장마다 TC에 쓴 값을 본다
  const values = async (lines) => {
    const x = await start("# 규칙\n" + lines.map((l) => "- " + l).join("\n"));
    const v = (await pipeline(x)).project;
    return lines.map((l, i) => v.tcs.filter((t) => t.reqId === v.design.requirements[i].id).map((t) => t.testData).join(" · "));
  };
  const has = (got, wanted) => wanted.every((x, i) => x.every((v) => got[i].split(" · ").some((g) => g.includes(v))));

  const money = await values(["쿠폰은 1만 5천원까지 쓸 수 있다.", "만 원 이상 주문할 수 있다.", "만 오천 원 이상부터 나눠 낼 수 있다.", "오만원까지 충전할 수 있다.", "1억 2천만원까지 보낼 수 있다.", "십 분까지 기다릴 수 있다.", "천 명까지 들어갈 수 있다.", "만 19세 이상만 살 수 있다."]);
  check("[푸드트럭] '1만 5천원', '만 원', '십 분'을 바른 수로 읽는다", has(money, [["15,000원", "15,001원"], ["9,999원", "10,000원"], ["14,999원", "15,000원"], ["50,000원"], ["120,000,000원"], ["9분", "10분", "11분"], ["999명", "1,000명", "1,001명"], ["18세", "19세"]]) && !/(^| )5,000원/.test(money[0]), money.join(" | "));
  const spans = await values(["자리는 1시간 30분까지 쓸 수 있다.", "자리는 한 시간 반까지 쓸 수 있다."]);
  check("[푸드트럭] '1시간 30분까지'는 30분이 아니라 90분이다", spans.every((x) => ["89분", "90분", "91분"].every((v) => x.includes(v)) && !/(^| )30분/.test(x)), spans.join(" | "));
  const [due] = await values(["외상값은 다음 달 10일까지 낼 수 있다."]);
  check("[푸드트럭] '다음 달 10일까지'는 10일 동안이 아니라 날짜로 확인한다", due.includes("다음 달 10일 23:59") && due.includes("다음 달 11일 00:00") && !/(^| )9일/.test(due), due);
  const signs = await values(["₩10,000 이상 주문할 수 있다.", "$50까지 낼 수 있다."]);
  check("[푸드트럭] ₩와 $ 기호로 적은 금액에도 단위를 붙여 읽는다", has(signs, [["9,999원", "10,000원"], ["50달러", "51달러"]]), signs.join(" | "));
  const ages = await values(["열네 살 이상 가입할 수 있다.", "19살 미만은 살 수 없다.", "스물다섯 명까지 받을 수 있다."]);
  check("[푸드트럭] '열네 살', '19살', '스물다섯 명'을 경계로 확인한다", has(ages, [["13살", "14살"], ["18살", "19살"], ["24명", "25명", "26명"]]), ages.join(" | "));
  const least = await values(["자리는 2명부터 예약할 수 있다.", "술은 19세부터 살 수 있다.", "충전은 1만원부터 할 수 있다."]);
  check("[푸드트럭] '2명부터'를 가장 적은 수로 확인한다", has(least, [["1명", "2명", "3명"], ["18세", "19세"], ["9,999원", "10,000원"]]), least.join(" | "));
  const inside = await values(["일주일 안에 환불할 수 있다.", "두 시간 안에 취소할 수 있다.", "보름 안에 바꿀 수 있다.", "오 분 안에 고칠 수 있다."]);
  check("[푸드트럭] '일주일 안에', '두 시간 안에', '보름 안에'를 경계로 확인한다", has(inside, [["6일", "7일", "8일"], ["1시간", "2시간", "3시간"], ["14일", "15일", "16일"], ["4분", "5분", "6분"]]), inside.join(" | "));
  const days = await values(["쿠폰은 2026년 12월까지 쓸 수 있다.", "신청은 12/24까지 할 수 있다."]);
  check("[푸드트럭] '12월까지'는 12월 31일, '12/24까지'는 12월 24일로 확인한다", has(days, [["12월 31일", "1월 1일"], ["12월 24일", "12월 25일"]]), days.join(" | "));
  const raised = [];
  for (const [line, answer] of [["한 사람이 다섯 개까지 주문할 수 있다.", "7개로 늘려 주세요"], ["만 원까지 낼 수 있다.", "20,000원까지로 바꿔 주세요"]]) {
    const x = await start("# 규칙\n- " + line);
    const q = (await x.act("analyze")).project.analysis.questions.find((y) => y.category === "경계값");
    await x.act("answerQuestion", { qid: q.id, answer });
    raised.push((await x.act("design")).project.design.requirements[0].description);
  }
  check("[푸드트럭] 말로 적은 한도도 PM이 답한 값으로 바꾼다", raised.join("|") === "한 사람이 7개까지 주문할 수 있다.|20,000원까지 낼 수 있다.", raised.join(" | "));
  const ranges = await values(["예산은 1만 원에서 5만 원까지 고를 수 있다.", "충전은 1만~5만원까지 할 수 있다.", "예산은 만 오천 원부터 삼만 원까지 고를 수 있다."]);
  check("[푸드트럭] '1만 원에서 5만 원까지'는 가장 적은 금액도 확인한다", has(ranges, [["9,999원", "10,000원", "50,000원", "50,001원"], ["9,999원", "50,001원"], ["14,999원", "15,000원", "30,001원"]]), ranges.join(" | "));
  const [stay] = await values(["자리는 1시간 10분부터 2시간 20분까지 고를 수 있다."]);
  check("[푸드트럭] '1시간 10분부터 2시간 20분까지'를 70분에서 140분으로 읽는다", has([stay], [["69분", "70분", "140분", "141분"]]) && !/(^| )10분/.test(stay), stay);
  // (푸드트럭 읽기 끝)
  check("[푸드트럭] 단골 트럭이 근처에 온 때, 드나들 때, 위치를 끈 때로 확인한다", want("단골 트럭이", "단골 트럭이 근처에 옴").includes("한 번 온다") && want("단골 트럭이", "드나듦").includes("PM에게") && want("단골 트럭이", "위치 권한").includes("켜는 길") && asked("단골 트럭이").includes("몇 m"), `${data("단골 트럭이")} | ${asked("단골 트럭이")}`);
  check("[푸드트럭] 옮긴 트럭을 지도를 켜 둔 때, 길을 보던 때, 끊긴 때로 확인한다", want("자리를 옮기면", "켜 둔 채").includes("옛 자리에는") && want("자리를 옮기면", "가는 길을").includes("다시 찾는다") && want("자리를 옮기면", "지도 밖").includes("PM에게") && asked("자리를 옮기면").includes("몇 초"), `${data("자리를 옮기면")} | ${asked("자리를 옮기면")}`);
  check("[푸드트럭] 재료가 떨어진 메뉴를 마지막 하나, 담아 둔 때, 함께 주문한 때로 확인한다", want("재료가 떨어지면", "마지막 재료").includes("닫히고") && want("재료가 떨어지면", "담아 둔").includes("돈이 나가지") && want("재료가 떨어지면", "다시 채움").includes("PM에게"), `${data("재료가 떨어지면")} | ${asked("재료가 떨어지면")}`);
  check("[푸드트럭] 다 됐다는 진동을 화면이 꺼진 때, 무음, 두 건, 잘못 누른 때로 확인한다", want("다 되면", "꺼져").includes("어느 주문") && want("다 되면", "무음").includes("앱을 열면") && want("다 되면", "하나만").includes("다 된 것만") && asked("다 되면").includes("몇 번"), `${data("다 되면")} | ${asked("다 되면")}`);
  check("[푸드트럭] 하루 매출 정리를 3건, 없는 날, 취소, 자정으로 확인한다", want("하루 매출을", "3건 있는").includes("더한 값") && want("하루 매출을", "없는 날").includes("PM에게") && want("하루 매출을", "취소").includes("빼고") && want("하루 매출을", "0시 1분").includes("다른 날"), `${data("하루 매출을")} | ${asked("하루 매출을")}`);
  // (푸드트럭 점검 끝)
}

async function weekendFarm() {
  // ── 주말농장: 시각을 가리키는 말과 결과 리포트 ──
  const spec = "# 주말농장 앱\n## 텃밭\n- 텃밭은 한 사람이 두 칸까지 빌릴 수 있다.\n- 텃밭은 3월부터 11월까지 쓸 수 있다.\n- 두 주 동안 오지 않으면 문자로 알린다.\n- 한 달 동안 돌보지 않은 텃밭은 다른 사람에게 넘긴다.\n- 내 텃밭 사진을 날짜별로 모아 본다.\n## 물주기\n- 비가 온 날은 물주기 알림을 보내지 않는다.\n- 대신 물을 줄 사람을 부탁할 수 있다.\n- 물은 아침 6시부터 저녁 8시까지 줄 수 있다.\n## 나눔\n- 남는 채소를 이웃과 나눌 수 있다.\n- 씨앗은 한 사람에 세 봉지씩 나눠 준다.\n- 농기구는 쓴 뒤 제자리에 돌려놓고 사진을 찍는다.";
  const start = (text, platforms = ["iOS"]) => create({ name: "주말농장 시험", domain: "custom", domainName: "주말농장", platforms, targetUrl: "", spec: text });
  const p = await start(spec);
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  // 문장마다 TC에 쓴 값을 본다
  const values = async (lines) => {
    const x = await start("# 규칙\n" + lines.map((l) => "- " + l).join("\n"));
    const v = (await pipeline(x)).project;
    return lines.map((l, i) => v.tcs.filter((t) => t.reqId === v.design.requirements[i].id).map((t) => t.testData).join(","));
  };

  const spoken = await values(["물은 저녁 8시까지 줄 수 있다.", "농장은 밤 12시까지 이용할 수 있다.", "창고는 낮 2시부터 저녁 9시까지 쓸 수 있다.", "아침 10시 이전에 신청할 수 있다.", "창고는 밤 11시부터 새벽 5시까지 이용할 수 없다."]);
  check("[주말농장] 저녁 8시는 20:00, 낮 2시는 14:00, 밤 12시는 00:00으로 확인한다", [["19:59", "20:00", "20:01"], ["23:59", "00:00", "00:01"], ["13:59", "14:00", "21:00", "21:01"], ["10:00", "10:01"], ["23:00", "05:00"]].every((x, i) => x.every((v) => spoken[i].includes(v))) && !spoken.join().includes("08:00"), spoken.join(" | "));
  const spans = await values(["창고는 저녁 6시부터 10시까지 쓸 수 있다.", "농장은 9시부터 6시까지 이용할 수 있다.", "상담은 낮 12시부터 2시까지 할 수 있다.", "창고는 밤 11시부터 5시까지 쓸 수 없다.", "농장은 22:00부터 04:00까지 닫혀 들어갈 수 없다."]);
  check("[주말농장] 뒤 시각에 오전·오후가 없으면 앞 시각에 이어지는 때로 읽는다", [["18:00", "22:00", "22:01"], ["09:00", "18:00", "18:01"], ["12:00", "14:00", "14:01"], ["23:00", "05:00"], ["22:00", "04:00"]].every((x, i) => x.every((v) => spans[i].includes(v))), spans.join(" | "));
  const [until] = await values(["신청은 저녁 8시 30분까지 할 수 있다."]);
  check("[주말농장] '8시 30분까지'를 30분 한도로 한 번 더 읽지 않는다", ["20:29", "20:30", "20:31"].every((v) => until.includes(v)) && !/\d분/.test(until), until);
  const pieces = await values(["텃밭은 한 사람이 두 칸까지 빌릴 수 있다.", "씨앗은 세 봉지까지 받을 수 있다.", "농막에는 열두 명까지 앉을 수 있다.", "채소는 세 가지까지 고를 수 있다.", "모임에는 스무 명까지 들어갈 수 있다."]);
  check("[주말농장] 두 칸, 세 봉지, 열두 명도 직전·경계·직후로 확인한다", [["1칸", "2칸", "3칸"], ["2봉지", "3봉지", "4봉지"], ["11명", "12명", "13명"], ["2가지", "3가지", "4가지"], ["19명", "20명", "21명"]].every((x, i) => x.every((v) => pieces[i].includes(v))), pieces.join(" | "));
  const shared = await start("# 농장\n- 텃밭 사진을 올릴 수 있다.\n- 이웃에게 글을 남길 수 있다.\n- 물 준 날을 적을 수 있다.", ["iOS", "Android"]);
  const tcs = (await pipeline(shared)).project.tcs;
  const finish = async (ids, status) => {
    const run = (await shared.act("startManualRun", { tcIds: ids })).project.runs[0];
    for (const tcId of run.tcIds) await shared.act("recordManual", { runId: run.id, tcId, ...status(tcId) });
    await shared.act("finishManualRun", { runId: run.id });
    const html = await (await fetch(`${HUB}/api/projects/${shared.id}/export?type=report-html&runId=${run.id}`)).text();
    return html.match(/<div class="v">(.*?)<\/div>/)[1];
  };
  await shared.act("addDefect", { patch: { title: "사진 화면", actual: "앱이 꺼짐" } });
  const all = await finish(tcs.map((t) => t.id), () => ({ status: "PASS" }));
  check("[주말농장] TC가 모두 통과해도 직접 찾은 결함이 있으면 리포트 첫 줄에서 알린다", all === "실행한 TC가 모두 통과했습니다. 직접 찾은 결함 1건이 남아 있습니다(Critical 1건).", all);
  const few = await (async () => {
    await finish([tcs[0].id], () => ({ status: "PASS" }));
    const id = (await shared.get()).project.runs[0].id;
    return (await fetch(`${HUB}/api/projects/${shared.id}/export?type=report-html&runId=${id}`)).text();
  })();
  check("[주말농장] 몇 건만 골라 실행한 리포트는 전체 가운데 몇 건인지 알린다", few.includes(`전체 TC ${tcs.length}건 가운데 1건만 골라 실행한 결과입니다.`) && few.includes("고른 TC</span>"), `${tcs.length}건 가운데 1건`);
  const lone = await finish([tcs[0].id, tcs[1].id], (id) => (id === tcs[0].id ? { status: "FAIL", message: "앱이 꺼짐" } : { status: "PASS" }));
  check("[주말농장] 실패가 한 건이면 '이 가운데 1건'이라고 하지 않는다", lone.startsWith("실패 1건을 고쳐야 합니다. 가장 급한(Critical) 결함입니다."), lone);
  const [lunch] = await values(["상담은 12시부터 1시까지 쉬어 받을 수 없다."]);
  check("[주말농장] '12시부터 1시까지'는 낮 12시부터 13시까지다", ["12:00", "13:00"].every((v) => lunch.includes(v)) && !lunch.includes("01:0"), lunch);
  const named = await values(["씨앗은 정오까지 신청할 수 있다.", "모종은 자정까지 신청할 수 있다."]);
  check("[주말농장] 정오는 12:00, 자정은 00:00으로 확인한다", ["11:59", "12:00", "12:01"].every((v) => named[0].includes(v)) && ["23:59", "00:00", "00:01"].every((v) => named[1].includes(v)), named.join(" | "));
  // (주말농장 읽기 끝)
  check("[주말농장] 3월부터 11월까지를 2월 28일, 3월 1일, 11월 30일, 12월 1일로 확인한다", want("3월부터", "2월 28일").includes("3월 1일부터") && want("3월부터", "3월 1일").includes("쓸 수 있다") && want("3월부터", "11월 30일").includes("쓸 수 있다") && want("3월부터", "12월 1일").includes("끝났다고"), `${data("3월부터")} | ${asked("3월부터")}`);
  check("[주말농장] 두 주 동안 오지 않은 알림을 13일, 14일, 28일, 다녀간 때로 확인한다", want("두 주 동안", "뒤 13일").includes("가지 않는다") && want("두 주 동안", "뒤 14일").includes("한 번 간다") && want("두 주 동안", "뒤 28일").includes("PM에게") && want("두 주 동안", "13일째에").includes("다시 센다"), `${data("두 주 동안")} | ${asked("두 주 동안")}`);
  check("[주말농장] 한 달 동안 돌보지 않은 텃밭을 하루 모자란 때, 지난 때, 다시 돌본 때로 확인한다", want("돌보지 않은", "하루 모자람").includes("곧 넘어간다고") && want("돌보지 않은", "지남").includes("두 사람") && want("돌보지 않은", "기다리는").includes("PM에게") && asked("돌보지 않은").includes("언제 알리는지"), `${data("돌보지 않은")} | ${asked("돌보지 않은")}`);
  check("[주말농장] 비가 온 날 알림을 온 날, 오지 않은 날, 날씨를 모르는 날로 확인한다", want("비가 온", "전에 비가 옴").includes("오지 않는다") && want("비가 온", "비가 오지 않음").includes("알림이 온다") && want("비가 온", "받아 오지 못함").includes("PM에게") && asked("비가 온").includes("얼마나"), `${data("비가 온")} | ${asked("비가 온")}`);
  check("[주말농장] 한 사람에 세 봉지씩을 처음 받을 때, 또 받을 때, 모자랄 때로 확인한다", want("세 봉지씩", "처음 받는").includes("3봉지를 받고") && want("세 봉지씩", "또 받음").includes("이미 받았다고") && want("세 봉지씩", "5봉지 남았을").includes("PM에게") && asked("세 봉지씩").includes("모자라면"), `${data("세 봉지씩")} | ${asked("세 봉지씩")}`);
  // (주말농장 점검 끝)
}

async function billiardHall() {
  // ── 당구장: 직접 실행하다 적은 FAIL로 만든 결함 리포트 ──
  const spec = "# 당구장 앱\n## 당구대\n- 당구대는 10분에 2,000원이다.\n- 처음 30분은 기본 요금 6,000원을 받는다.\n- 빈 당구대를 지도에서 보여 준다.\n- 당구대를 옮기면 쓴 시간을 이어서 센다.\n- 진 사람이 요금을 낸다.\n- 요금을 사람 수대로 나눠 낼 수 있다.\n## 점수\n- 점수는 0점부터 시작한다.\n- 자기 차례가 끝나면 다음 사람 차례로 넘어간다.\n- 잘못 누른 점수는 바로 되돌릴 수 있다.\n- 먼저 목표 점수를 채운 사람이 이긴다.\n- 평균 점수를 소수 셋째 자리까지 보여 준다.\n## 손님\n- 밤 10시부터는 청소년이 들어올 수 없다.\n- 개인 큐는 한 달에 만 원을 내고 맡길 수 있다.";
  const start = (text) => create({ name: "당구장 시험", domain: "custom", domainName: "당구장", platforms: ["Android"], targetUrl: "", spec: text });
  const p = await start(spec);
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");

  // 한 TC에 FAIL을 적고 마무리하면 나오는 결함 초안. 다음 것을 보기 전에 기각한다
  const fail = async (rule, message) => {
    const run = (await p.act("startManualRun", { tcIds: [by(rule)[0].id] })).project.runs[0];
    await p.act("recordManual", { runId: run.id, tcId: run.tcIds[0], status: "FAIL", message });
    const d = (await p.act("finishManualRun", { runId: run.id })).project.defects.find((x) => x.runId === run.id);
    await p.act("updateDefect", { defectId: d.id, patch: { status: "dismissed" } });
    return { ...d, head: d.title.split(": ").slice(1).join(": ") };
  };
  const heads = [];
  for (const x of ["기대 결과: 2,000원\n실제 결과: 2,500원", "1. 앱을 켠다\n2. 당구대를 누른다\n요금이 보이지 않음", "[현상]\n요금이 0원임", "요금이 2,500원으로 나온다. 다시 들어가면 정상.", "안 됨", "https://example.com/video.mp4", "ㅇㅇ"]) heads.push((await fail("10분에", x)).title);
  check("[당구장] 결함 제목에는 기대한 값이나 절차가 아니라 실제로 본 것을 적는다", ["2,500원", "요금이 보이지 않음", "요금이 0원임", "요금이 2,500원으로 나온다", "안 됨"].every((x, i) => heads[i].endsWith(": " + x)) && heads.slice(5).every((x) => x.endsWith("기대 결과와 다름")), heads.map((x) => x.split("이다")[1] ?? x).join(" / "));
  const worst = [];
  for (const x of ["결제가 두 번 됨", "돈이 두 번 빠져나감", "흰 화면만 나옴"]) worst.push((await fail("10분에", x)).severity);
  const calm = [];
  for (const x of ["결제 버튼을 두 번 눌러야 함", "결제가 두 번 되지 않음", "화면이 늦게 열림"]) calm.push((await fail("10분에", x)).severity);
  check("[당구장] 결제가 두 번 되거나 흰 화면만 나오면 가장 급한 결함으로 적는다", worst.every((x) => x === "Critical") && calm.every((x) => x === "Major"), [...worst, "|", ...calm].join(" "));
  const light = [];
  for (const x of ["오타: 당구데", "아이콘 색이 시안이랑 달라요", "글꼴이 조금 다름"]) light.push(await fail("나눠 낼", x));
  const heavy = [];
  for (const x of ["오타를 넣으면 검색 결과가 비어 있음", "색이 다르고 버튼이 안 눌림", "요금에 오타가 있어 0이 하나 더 붙음"]) heavy.push((await fail("나눠 낼", x)).severity);
  check("[당구장] 오타나 색만 다른 결함은 가볍게 적고, 기능이 안 되는 것은 그대로 둔다", light.every((d) => d.severity === "Minor" && d.priority === "Low") && heavy.every((x) => x === "Major"), [...light.map((d) => d.severity), "|", ...heavy].join(" "));
  const found = [];
  for (const [title, actual] of [["기록 화면", "앱이 꺼짐"], ["안내 글", "오타: 당구데"], ["점수판", "점수가 하나 더 올라감"]]) found.push((await p.act("addDefect", { patch: { title, actual } })).project.defects[0]);
  check("[당구장] 직접 찾은 결함도 적은 내용으로 심각도를 정한다", found.map((d) => d.severity + d.priority).join() === "CriticalHighest,MinorLow,MajorMedium", found.map((d) => d.severity).join(" / "));
  const inline = [];
  for (const x of ["기대: 2,000원 / 실제: 2,500원", "v2.1.0에서만 발생. 요금이 0원", "아이폰은 됨\n갤럭시만 안 됨", "아이폰에서만 발생"]) inline.push((await fail("10분에", x)).head);
  check("[당구장] 한 줄에 쓴 '기대/실제'에서 실제만, 어디서 나는지보다 무엇을 봤는지를 제목으로 쓴다", inline.join("|") === "2,500원|요금이 0원|갤럭시만 안 됨|아이폰에서만 발생", inline.join(" / "));
  const wide = [];
  for (const x of ["결제 두번 됨", "환불했는데 돈이 두 번 들어옴", "검은 화면", "화면이 하얗게 나옴"]) wide.push((await fail("10분에", x)).severity);
  check("[당구장] '두번'처럼 붙여 쓰거나 '화면이 하얗게'라고 적어도 가장 급한 결함이다", wide.every((x) => x === "Critical"), wide.join(" "));
  // (당구장 결함 끝)
  check("[당구장] 처음 30분 기본 요금을 1분, 30분, 31분으로 확인한다", want("처음 30분은", "1분만").includes("6,000원이다") && want("처음 30분은", "31분").includes("PM에게") && asked("처음 30분은").includes("넘긴 뒤에는"), `${data("처음 30분은")} | ${asked("처음 30분은")}`);
  check("[당구장] 당구대를 옮겨도 이어 세는지를 한 번, 두 번, 요금이 다른 때로 확인한다", want("옮기면", "옮겨 10분").includes("30분으로") && want("옮기면", "처음 당구대").includes("비어") && want("옮기면", "요금이 다른").includes("PM에게"), `${data("옮기면")} | ${asked("옮기면")}`);
  check("[당구장] 목표 점수를 19점, 20점, 넘긴 때, 되돌린 때로 확인한다", want("먼저 목표", "19점").includes("이어서") && by("먼저 목표").some((x) => x.testData === "20점" && x.expected.includes("이겼다고")) && want("먼저 목표", "되돌림").includes("취소"), `${data("먼저 목표")} | ${asked("먼저 목표")}`);
  check("[당구장] 평균을 10÷3, 20÷3, 12÷4, 기록 없음으로 확인한다", want("평균 점수를", "10을 3").includes("3.333") && want("평균 점수를", "20을 3").includes("6.667인지 6.666인지") && want("평균 점수를", "하나도 없음").includes("아직 없다고") && asked("평균 점수를").includes("반올림"), `${data("평균 점수를")} | ${asked("평균 점수를")}`);
  check("[당구장] 점수 되돌리기를 한 번, 세 번, 차례가 넘어간 때, 되돌릴 것이 없는 때로 확인한다", want("잘못 누른", "한 번 올리고").includes("올리기 전") && want("잘못 누른", "다음 사람").includes("PM에게") && want("잘못 누른", "아무것도").includes("0보다"), `${data("잘못 누른")} | ${asked("잘못 누른")}`);
  // (당구장 점검 끝)
}

async function boardGameCafe() {
  // ── 보드게임 카페: PM이 여러 말투로 단 답 ──
  const spec = "# 보드게임 카페 앱\n## 자리\n- 한 테이블에는 6명까지 앉을 수 있다.\n- 예약은 하루 전까지 취소할 수 있다.\n- 예약 시간에서 15분이 지나면 자리를 다른 손님에게 준다.\n- 두 시간을 넘기면 10분마다 500원을 더 받는다.\n## 게임\n- 게임은 한 번에 두 개까지 가져갈 수 있다.\n- 사람 수를 넣으면 할 수 있는 게임을 보여 준다.\n- 게임 설명 영상을 볼 수 있다.\n- 조각을 잃어버리면 직원에게 알린다.\n- 조각을 잃어버린 게임은 고칠 때까지 빌려주지 않는다.\n- 인기 있는 게임은 줄을 설 수 있다.\n## 음료\n- 음료를 하나 시키면 한 시간이 무료다.\n- 직접 만든 음식은 가져올 수 없다.\n- 단골은 열 번 오면 한 번 공짜다.";
  const start = (text) => create({ name: "보드게임 카페 시험", domain: "custom", domainName: "보드게임 카페", platforms: ["iOS"], targetUrl: "", spec: text });
  const p = await start(spec);
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");

  const a = await start("# 카페\n- 한 테이블에는 6명까지 앉을 수 있다.\n- 예약에 실패하면 안내한다.");
  await a.act("analyze");
  // 답을 달고 다시 설계해, 한도와 한도를 넘은 때의 기대 결과를 본다
  const reply = async (answer) => {
    const q = (await a.get()).project.analysis.questions.find((x) => x.category === "경계값");
    const status = (await a.act("answerQuestion", { qid: q.id, answer })).project.analysis.questions.find((x) => x.id === q.id).status;
    await a.act("design");
    const v = (await a.act("generateTcs")).project;
    const over = v.tcs.filter((t) => t.reqId === "REQ-001" && /\d+명/.test(t.testData)).at(-1);
    return `${status} ${v.design.requirements[0].description.match(/\d+명/)[0]} ${over.testData} → ${over.expected.replace(/^.*동작한다: /, "")}`;
  };
  const moved = [];
  for (const x of ["6명이 아니라 8명까지예요", "8명까지로 바꿔 주세요", "8명까지 가능하고 넘으면 막아요", "8명까지 돼요", "7명부터는 테이블 두 개로 나눠요"]) moved.push(await reply(x));
  check("[보드게임 카페] 한도를 바꾸는 답은 말투가 달라도 새 값으로 바꾼다", moved.slice(0, 4).every((x) => x.startsWith("answered 8명 9명") && !/까지예요|바꿔 주세요/.test(x)) && moved[2].includes("넘으면 막아요") && moved[4].startsWith("answered 6명 7명"), moved.join(" / "));
  const vague = [];
  for (const x of ["개발팀이랑 얘기해 볼게요", "다음 버전에서 할게요", "기획서대로요", "그대로 진행", "상관없어요", "https://docs.example.com/a 참고"]) vague.push(await reply(x));
  const clear = [];
  for (const x of ["무시합니다", "입력을 무시하고 6명만 받아요", "직원과 상의하라고 안내해요", "그대로 두고 경고만 보여 줘요"]) clear.push(await reply(x));
  check("[보드게임 카페] 말은 있지만 정해지지 않은 답은 미해결로 두고 기대 결과에 넣지 않는다", vague.every((x) => x.startsWith("open") && x.includes("안내 문구가 노출된다")) && clear.every((x) => x.startsWith("answered")), [...vague, ...clear].map((x) => x.slice(0, 60)).join(" / "));
  const c = await create({ name: "보드게임 카페 정책", platforms: ["iOS"], targetUrl: "", spec: "# 카페\n- 예약은 5명까지 할 수 있다.", policy: "- 예약은 3명까지 할 수 있다." });
  const clashQ = (await c.act("analyze")).project.analysis.questions.find((q) => q.category === "정책 충돌");
  const chosen = (await c.act("answerQuestion", { qid: clashQ.id, answer: "기획서대로요" })).project.analysis.questions.find((q) => q.id === clashQ.id);
  check("[보드게임 카페] 어느 쪽이 맞느냐는 물음에는 '기획서대로요'가 답이다", chosen.status === "answered", chosen.status);
  const heard = [];
  for (const x of ["네 막아 주세요", "ㅇㅇ 막기", "네 명씩 나눠 앉혀요", "ㅇㅇ"]) heard.push(await reply(x));
  check("[보드게임 카페] 답 앞의 '네'와 'ㅇㅇ'는 떼고, '네 명'은 그대로 둔다", heard[0].endsWith("→ 막아 주세요") && heard[1].endsWith("→ 막기") && heard[2].includes("네 명씩") && heard[3].startsWith("open"), heard.join(" / "));
  const later = await reply("다음 버전에서는 8명으로 늘립니다");
  check("[보드게임 카페] 다음 버전에 바꾼다는 답을 이번 한도에 넣지 않는다", later.startsWith("open 6명 7명"), later);
  const brief = [];
  for (const x of ["8명이요", "최대 8명", "6명까지 가능합니다", "6명 맞아요"]) brief.push(await reply(x));
  check("[보드게임 카페] 값만 말한 답은 새 한도로 읽고, 같은 한도를 되풀이한 말은 기대 결과에 넣지 않는다", brief.slice(0, 2).every((x) => x.startsWith("answered 8명 9명")) && brief.slice(2).every((x) => x.startsWith("answered 6명 7명")) && brief.every((x) => x.includes("안내 문구가 노출된다")), brief.join(" / "));
  // (보드게임 카페 답변 끝)
  check("[보드게임 카페] 두 시간을 넘긴 요금을 2시간 0분, 1분, 10분, 30분으로 확인한다", want("두 시간을", "2시간 0분").includes("받지 않는다") && want("두 시간을", "2시간 1분").includes("PM에게") && want("두 시간을", "2시간 10분").includes("500원을 더") && want("두 시간을", "150분").includes("1,500원") && asked("두 시간을").includes("채우지 못했을"), `${data("두 시간을")} | ${asked("두 시간을")}`);
  check("[보드게임 카페] 음료 하나에 한 시간 무료를 하나, 둘, 취소한 때로 확인한다", want("음료를 하나", "음료 하나").includes("0원") && want("음료를 하나", "음료 둘").includes("PM에게") && want("음료를 하나", "취소").includes("사라지고") && asked("음료를 하나").includes("여러 개"), `${data("음료를 하나")} | ${asked("음료를 하나")}`);
  check("[보드게임 카페] 열 번 오면 한 번 공짜를 9번, 10번, 하루에 두 번으로 확인한다", want("단골은", "9번 옴").includes("1번 남았다고") && want("단골은", "10번 옴").includes("1번 생긴다") && want("단골은", "같은 날").includes("PM에게") && asked("단골은").includes("그다음"), `${data("단골은")} | ${asked("단골은")}`);
  check("[보드게임 카페] 조각을 잃어버린 게임을 표시한 때, 고친 때, 예약된 때로 확인한다", want("고칠 때까지", "으로 표시").includes("빌릴 수 없고") && want("고칠 때까지", "고친 것으로").includes("다시") && want("고칠 때까지", "예약된").includes("알린다") && asked("고칠 때까지").includes("누가"), `${data("고칠 때까지")} | ${asked("고칠 때까지")}`);
  check("[보드게임 카페] 사람 수에 맞는 게임을 2명, 4명, 5명, 0명으로 확인한다", want("사람 수를", "에 4명").includes("나온다") && want("사람 수를", "에 5명").includes("나오지 않는다") && want("사람 수를", "50명").includes("없다고") && asked("사람 수를").includes("맞는 것이 없으면"), `${data("사람 수를")} | ${asked("사람 수를")}`);
  // (보드게임 카페 점검 끝)
}

async function bookstore() {
  // ── 동네 서점: 여러 모양으로 쓴 정책 읽고 견주기 ──
  const spec = "# 동네 서점 앱\n## 책 주문\n- 없는 책은 주문하면 3일 안에 들어온다.\n- 책이 들어오면 문자로 알려 준다.\n- 들어온 책은 일주일 동안 맡아 준다.\n- 책은 10% 할인하고 5% 적립한다.\n- 포장한 만화책은 바꿀 수 없다.\n- 선물 포장은 한 권에 1,000원이다.\n## 모임\n- 독서 모임은 한 달에 한 번 열린다.\n- 모임 자리는 신청한 순서대로 준다.\n- 모임에 두 번 빠지면 다음 모임은 신청할 수 없다.\n- 작가를 만나는 날은 책을 산 사람만 신청할 수 있다.\n## 중고책\n- 다 읽은 책을 가져오면 값을 매겨 준다.\n- 밑줄이 있는 책은 사지 않는다.";
  const start = (text, policy = "") => create({ name: "동네 서점 시험", domain: "custom", domainName: "동네 서점", platforms: ["iOS"], targetUrl: "", spec: text, policy });
  const p = await start(spec);
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");

  const brief = "# 서점\n- 책은 10% 할인하고 5% 적립한다.\n- 선물 포장은 한 권에 1,000원이다.\n- 모임은 한 달에 한 번 열린다.";
  const against = async (policy) => (await (await start(brief, policy)).act("analyze")).project.analysis;
  const { policyGaps } = await against("# 환불 정책\n환불은 7일 안에 한다. 성인 도서는 만 19세부터 살 수 있다.\n– 교환 불가\n[AGE-1] 회원은 만 14세부터 가입한다.\n주문 취소는 발송 전까지\n\n| 항목 | 기준 |\n|---|---|\n| 반품 배송비 | 3,000원 |\n\n## 목적\n- 고객을 보호한다.\n## 변경 이력\n- 2026-01-01 처음 작성");
  const lines = policyGaps.map((g) => g.split(": ").slice(1).join(": "));
  const right = ["환불은 7일 안에 한다.", "성인 도서는 만 19세부터 살 수 있다.", "교환 불가", "[AGE-1] 회원은 만 14세부터 가입한다.", "반품 배송비: 3,000원", "주문 취소는 발송 전까지"];
  check("[동네 서점] 정책도 표·이어 쓴 글·짧은 규칙을 읽고, 목적과 변경 이력은 뺀다", lines.length === right.length && right.every((x) => lines.includes(x)), lines.join(" / "));
  const clash = (a) => a.questions.filter((q) => q.category === "정책 충돌").map((q) => `${q.reqRef} ${q.question.split(" 어느")[0]}`).join(" / ");
  const [off, same] = [clash(await against("- 책은 15% 할인한다.\n- 선물 포장은 2,000원이다.")), clash(await against("- 책은 10% 할인한다.\n- 선물 포장은 1,000원이다.\n- 선물 포장은 제주에서 3,000원이다."))];
  check("[동네 서점] 할인율이나 값이 정책과 다르면 어느 쪽이 맞는지 묻는다", off.includes("10% 할인") && off.includes("15% 할인") && off.includes("1,000원") && off.includes("2,000원") && same === "", `${off} | 같을 때: ${same || "없음"}`);
  const extra = (await against("- 회원 책 할인은 20%이다.\n- 선물 포장은 제주에서 3,000원이다.")).policyGaps;
  check("[동네 서점] 정책에 정한 값이 기획서에 없으면 빠진 정책으로 알린다", extra.length === 2, extra.join(" / "));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${HUB}/projects/new`);
    await page.getByLabel(/^도메인 정책/).fill("책은 15% 할인한다. 환불은 7일 안에 한다.\n## 변경 이력\n- 처음 작성했다.");
    const box = page.getByLabel("읽은 정책");
    await box.getByText("정책 2개로").click();
    const seen = await box.innerText();
    check("[동네 서점] 정책을 몇 개로 읽었는지 등록하기 전에 보여 준다", seen.includes("책은 15% 할인한다.") && seen.includes("환불은 7일") && !seen.includes("처음 작성"), seen.replace(/\n/g, " / "));
  } finally {
    await browser.close();
  }
  const settle = async (answer) => {
    const x = await start("# 서점\n- 예약은 5권까지 할 수 있다.", "- 예약은 3권까지 할 수 있다.");
    const { analysis } = (await x.act("analyze")).project;
    await x.act("answerQuestion", { qid: analysis.questions.find((q) => q.category === "정책 충돌").id, answer });
    return (await x.act("design")).project.design.requirements[0].description.match(/\d+권/)[0];
  };
  const settled = [];
  for (const a of ["7권이 맞습니다", "둘 다 아니고 7권이에요", "정책이 맞아요", "기획서가 맞아요", "5권이요"]) settled.push(await settle(a));
  check("[동네 서점] 기획서도 정책도 아닌 값으로 답하면 그 값으로 바꾼다", settled.join() === "7권,7권,3권,5권,5권", settled.join());
  // (동네 서점 정책 끝)
  check("[동네 서점] 일주일 맡아 주기를 전날, 그날, 지난 날로 확인한다", want("일주일 동안", "2026-03-16").includes("찾아갈 수 있다") && want("일주일 동안", "2026-03-17").includes("PM에게") && want("일주일 동안", "들어오고 2026-03-18").includes("맡아 두지") && asked("일주일 동안").includes("언제부터"), `${data("일주일 동안")} | ${asked("일주일 동안")}`);
  check("[동네 서점] 10% 할인과 5% 적립을 2만원, 1원 미만, 환불로 확인한다", want("5% 적립", "20,000원짜리 하나").includes("18,000원") && want("5% 적립", "적립 내역").includes("900원인지 1,000원") && want("5% 적립", "환불").includes("되돌린다") && asked("5% 적립").includes("원래 값"), `${data("5% 적립")} | ${asked("5% 적립")}`);
  check("[동네 서점] 모임에 두 번 빠지면을 한 번, 두 번, 미리 취소로 확인한다", want("두 번 빠지면", "모임에 1번").includes("막힌다고") && want("두 번 빠지면", "모임에 2번").includes("할 수 없고") && want("두 번 빠지면", "미리 취소").includes("세지 않는다") && asked("두 번 빠지면").includes("이어서"), `${data("두 번 빠지면")} | ${asked("두 번 빠지면")}`);
  check("[동네 서점] 산 사람만 신청하기를 산 때, 사지 않은 때, 환불한 때로 확인한다", data("작가를").startsWith("책을 산 회원") && want("작가를", "산 회원").includes("할 수 있다") && want("작가를", "사지 않은").includes("무엇을 사야") && want("작가를", "환불").includes("PM에게") && asked("작가를").includes("언제부터"), `${data("작가를")} | ${asked("작가를")}`);
  // (동네 서점 점검 끝)
}

async function potteryStudio() {
  // ── 도자기 공방: 0.24.0에서 만든 과제를 이어서 쓰기 ──
  const spec = "# 도자기 공방 앱\n## 수업\n- 하루 수업은 두 시간이고 한 사람이 두 개까지 만든다.\n- 만든 그릇은 굽는 데 4주가 걸린다.\n- 다 구우면 문자로 알려 준다.\n- 찾으러 오지 않으면 두 달 뒤에 버린다.\n- 굽다가 깨지면 한 번 더 만들 수 있다.\n- 초등학생은 부모와 함께 와야 한다.\n- 물레는 다섯 대뿐이다.\n- 앞치마 무료\n## 예약\n- 수업 이틀 전까지 날짜를 바꿀 수 있다.\n- 예약금은 만 원이고 수업료에서 뺀다.\n- 단체는 전화로만 예약한다.\n- 예약이 차면 대기를 걸 수 있다.\n## 담당 선생님\n- 선생님을 고를 수 있다.\n- 선생님이 쉬는 날은 고를 수 없다.";
  const start = (text) => create({ name: "도자기 공방 시험", domain: "custom", domainName: "도자기 공방", platforms: ["iOS"], targetUrl: "", spec: text });
  const p = await start(spec);
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");

  // 0.24.0은 이어 쓴 글을 한 규칙으로 읽고, 짧은 규칙을 빠뜨리고, 결함에 근거 문장을 남기지 않았다
  const now = "# 도자기 공방\n회원은 앱에서 수업을 예약한다. 한 사람이 두 개까지 만든다.\n- 쉬는 날 없음\n- 후기는 100자까지 쓸 수 있다.\n- 예약이 차면 대기를 걸 수 있다.";
  const before = now.replace("- 쉬는 날 없음\n", "").replace("회원은", "- 회원은");
  const old = await start(before);
  const made = (await pipeline(old)).project;
  const q2 = made.analysis.questions.find((q) => q.question.includes("2개까지"));
  await old.act("answerQuestion", { qid: q2.id, answer: "세 개째는 값을 더 받는다" });
  await old.act("addDefect", { patch: { reqId: made.design.requirements.at(-1).id, title: "직접 찾음", actual: "이상함" } });
  const file = JSON.parse(JSON.stringify(await (await fetch(`${HUB}/api/projects/${old.id}/export?type=project-json`)).json()).replaceAll(JSON.stringify(before), JSON.stringify(now)));
  delete file.project.analysis.reqs;
  for (const d of file.project.defects) delete d.rule;
  const reopen = async (...steps) => {
    const x = await create({ file });
    for (const step of steps) await x.act(step);
    const v = (await x.get()).project;
    return { v, rule: (id) => v.design.requirements.find((r) => r.id === id)?.description ?? "없음" };
  };
  const [a, b] = [await reopen("design", "generateTcs"), await reopen("analyze", "design", "generateTcs")];
  check("[도자기 공방] 예전 과제를 다시 설계해도 직접 찾은 결함이 제 규칙에 남는다", [a, b].every((x) => x.rule(x.v.defects[0].reqId).startsWith("예약이 차면")), [a, b].map((x) => x.rule(x.v.defects[0].reqId)).join(" / "));
  const said = ({ v, rule }) => { const q = v.analysis.questions.find((x) => x.answer?.startsWith("세 개째")); return `${q ? rule(q.reqRef) : "보관함"} → ${v.tcs.find((t) => t.testData.includes("3개"))?.expected}`; };
  check("[도자기 공방] 이어 쓴 글이 문장으로 나뉘어도 PM 답변이 물어본 문장에 붙는다", [a, b].every((x) => said(x).startsWith("한 사람이 두 개까지") && said(x).includes("값을 더 받는다")), [a, b].map(said).join(" / "));
  // (도자기 공방 예전 과제 끝)
  check("[도자기 공방] 굽는 4주를 맡긴 날, 전날, 늦어진 때로 확인한다", want("4주가", "2026-03-02에 맡김").includes("2026-03-30") && want("4주가", "2026-03-29").includes("아직") && want("4주가", "2026-03-31에도").includes("PM에게") && asked("4주가").includes("쉬는 날"), `${data("4주가")} | ${asked("4주가")}`);
  check("[도자기 공방] 찾지 않은 두 달을 하루 전, 그날, 지난 뒤로 확인한다", want("찾으러 오지", "2026-05-09").includes("아직") && want("찾으러 오지", "2026-05-10").includes("PM에게") && want("찾으러 오지", "2026-05-11").includes("버린 것으로") && asked("찾으러 오지").includes("몇 번"), `${data("찾으러 오지")} | ${asked("찾으러 오지")}`);
  check("[도자기 공방] 예약금 만 원을 수업료 5만원, 만 원, 5천원으로 확인한다", want("예약금은", "50,000원").includes("40,000원만") && want("예약금은", "수업료 10,000원").includes("0원이다") && want("예약금은", "5,000원").includes("PM에게") && asked("예약금은").includes("취소하면"), `${data("예약금은")} | ${asked("예약금은")}`);
  check("[도자기 공방] 물레 다섯 대를 5번째, 6번째, 동시에 예약한 때로 확인한다", want("물레는", "5번째 예약").includes("예약되고") && want("물레는", "6번째 예약").includes("다른 시간") && want("물레는", "동시에").includes("한 사람만") && asked("물레는").includes("고장"), `${data("물레는")} | ${asked("물레는")}`);
  check("[도자기 공방] 초등학생을 혼자 예약한 때, 함께, 부모만 취소한 때로 확인한다", want("초등학생은", "초등학생 혼자").includes("부모가 함께") && want("초등학생은", "초등학생과 부모").includes("할 수 있다") && want("초등학생은", "부모만 취소").includes("혼자 남지") && asked("초등학생은").includes("몇 명까지"), `${data("초등학생은")} | ${asked("초등학생은")}`);
  // (도자기 공방 점검 끝)
}

async function sideDishShop() {
  // ── 반찬 가게: 예전 버전에서 만든 과제를 새 버전에서 열기 ──
  const spec = "# 반찬 가게 앱\n## 주문\n- 반찬은 세 가지부터 주문할 수 있다.\n- 오전 11시 전에 주문하면 그날 저녁에 받는다.\n- 매운맛은 세 단계 중에서 고른다.\n- 알레르기 재료가 들어 있으면 주문하기 전에 알려 준다.\n- 다 팔린 반찬은 다시 만들면 알림을 받을 수 있다.\n- 지난주에 산 반찬을 한 번에 다시 담을 수 있다.\n## 배달\n- 문 앞에 두면 사진을 찍어 보낸다.\n- 그릇은 다음 주문 때 돌려준다.\n- 그릇을 돌려주지 않으면 2,000원을 받는다.\n- 아이스팩은 빼 달라고 할 수 있다.\n## 가게\n- 사장님은 오늘의 반찬을 아침마다 고른다.\n- 만든 지 3일이 지난 반찬은 팔지 않는다.\n- 저녁 8시가 넘으면 남은 반찬을 반값에 판다.\n- 후기를 쓰면 다음에 쓸 수 있는 500원을 준다.";
  const start = (text) => create({ name: "반찬 가게 시험", domain: "custom", domainName: "반찬 가게", platforms: ["iOS"], targetUrl: "", spec: text });
  const p = await start(spec);
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");

  // 짧은 규칙을 빠뜨리던 버전에서 분석하고 답까지 받은 과제 파일
  const now = "# 반찬 가게\n- 환불 불가\n- 반찬은 5개까지 담을 수 있다.\n- 후기는 100자까지 쓸 수 있다.";
  const before = now.replace("- 환불 불가\n", "");
  const old = await start(before);
  await pipeline(old);
  for (const q of (await old.get()).project.analysis.questions) await old.act("answerQuestion", { qid: q.id, answer: `${q.basis.slice(0, 3)} 개수만큼만 되고 넘으면 막는다` });
  const file = JSON.parse(JSON.stringify(await (await fetch(`${HUB}/api/projects/${old.id}/export?type=project-json`)).json()).replaceAll(JSON.stringify(before), JSON.stringify(now)));
  delete file.project.analysis.reqs;
  const x = await create({ file });
  const added = (await x.act("addQuestion", { patch: { question: "후기는 지울 수 있나요?", priority: "P1", reqRef: "REQ-002" } })).project;
  check("[반찬 가게] 예전 과제에 문의를 더해도 설계에 보이는 요구사항에 붙는다", added.analysis.questions.at(-1).basis === added.design.requirements[1].description, added.analysis.questions.at(-1).basis);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on("dialog", (d) => d.accept());
    await page.goto(`${HUB}/projects/${x.id}`);
    await page.locator(".step").nth(1).click();
    const box = page.locator("details", { hasText: "새로 찾았습니다" });
    await box.locator("summary").click();
    const seen = await box.innerText();
    await page.getByRole("button", { name: "다시 분석", exact: true }).click();
    await box.waitFor({ state: "detached" });
    const { analysis } = (await x.get()).project;
    const kept = analysis.questions.filter((q) => q.answer).map((q) => `${q.reqRef} ${q.answer.slice(0, 3)}`).join();
    check("[반찬 가게] 예전 과제에서 새로 읽은 규칙을 알려 주고, 다시 분석해도 답변은 제 규칙에 남는다", seen.includes("1개") && seen.includes("환불 불가") && kept.includes("REQ-002 반찬은") && kept.includes("REQ-003 후기는"), `${seen.replace(/\n/g, " / ")} | ${kept}`);
  } finally {
    await browser.close();
  }
  // (반찬 가게 예전 과제 끝)
  await x.act("design");
  const v = (await x.act("generateTcs")).project;
  const ref = v.analysis.questions.filter((q) => q.reqRef).every((q) => v.design.requirements.find((r) => r.id === q.reqRef)?.description === q.basis);
  const over = (s) => v.tcs.find((t) => t.testData.includes(s))?.expected ?? "없음";
  check("[반찬 가게] 예전에 분석한 과제를 다시 설계해도 PM 답변이 제 규칙에 들어간다", ref && over("6개").includes("반찬은") && over("101자").includes("후기는"), `${over("6개")} / ${over("101자")}`);
  check("[반찬 가게] 세 가지부터 주문을 2가지, 3가지, 같은 것만 3개로 확인한다", want("가지부터", "반찬 2가지").includes("1가지를 더") && want("가지부터", "반찬 3가지") .startsWith("주문할 수 있다") && want("가지부터", "같은 반찬만").includes("PM에게") && asked("가지부터").includes("여러 개"), `${data("가지부터")} | ${asked("가지부터")}`);
  check("[반찬 가게] 매운맛 단계를 고르지 않은 때, 바꾼 때, 다르게 두 개로 확인한다", want("매운맛은", "하나씩").includes("그대로 남는다") && want("매운맛은", "고르지 않고").includes("안내") && want("매운맛은", "두 개").includes("따로") && asked("매운맛은").includes("단계 이름"), `${data("매운맛은")} | ${asked("매운맛은")}`);
  check("[반찬 가게] 알레르기 재료를 든 때, 없는 때, 담은 뒤 바뀐 때로 확인한다", want("알레르기", "땅콩이 든").includes("들어 있다고") && want("알레르기", "땅콩이 없는").includes("않는다") && want("알레르기", "더해짐").includes("다시") && asked("알레르기").includes("어떤 재료"), `${data("알레르기")} | ${asked("알레르기")}`);
  check("[반찬 가게] 돌려주지 않은 그릇을 1개, 3개 중 1개, 낸 뒤 돌려준 때로 확인한다", want("2,000원을", "1개를").includes("2,000원을 받고") && want("2,000원을", "3개 중").includes("4,000원") && want("2,000원을", "낸 뒤").includes("PM에게") && asked("2,000원을").includes("언제까지"), `${data("2,000원을")} | ${asked("2,000원을")}`);
  check("[반찬 가게] 저녁 8시 반값을 19:59, 20:01, 담아 두고 넘긴 때로 확인한다", want("8시가 넘으면", "19:59에 10,000원").includes("10,000원이다") && want("8시가 넘으면", "20:01에 10,000원").includes("5,000원") && want("8시가 넘으면", "담고").includes("같다") && asked("8시가 넘으면").includes("쿠폰"), `${data("8시가 넘으면")} | ${asked("8시가 넘으면")}`);
  check("[반찬 가게] 후기 500원을 고친 때, 지우고 다시 쓴 때, 사지 않은 때로 확인한다", want("후기를 쓰면", "한 번 씀").includes("500원이 한 번") && want("후기를 쓰면", "고침").includes("또 주지") && want("후기를 쓰면", "지우고").includes("또 주지") && want("후기를 쓰면", "사지 않은").includes("쓸 수 없고"), `${data("후기를 쓰면")} | ${asked("후기를 쓰면")}`);
  // (반찬 가게 점검 끝)
}

async function climbingGym() {
  // ── 클라이밍장: 여러 모양으로 쓴 기획서 읽기 ──
  const spec = "# 클라이밍장 앱\n## 이용\n- 처음 온 사람은 안전 교육을 받아야 벽에 오를 수 있다.\n- 안전 교육은 6개월마다 다시 받아야 한다.\n- 키가 120cm보다 작으면 보호자가 함께 있어야 한다.\n- 한 벽에는 한 번에 세 명까지 오를 수 있다.\n- 신발은 빌릴 수 있고 한 켤레에 3,000원이다.\n- 10회권은 다른 사람과 같이 쓸 수 있다.\n- 10회권은 산 날부터 3개월 안에 써야 한다.\n## 문제\n- 문제는 색깔로 난이도를 나눈다.\n- 문제를 풀면 완등 표시를 할 수 있다.\n- 문제는 2주마다 바뀐다.\n- 바뀐 문제의 완등 기록은 남는다.\n- 영상을 올리면 다른 회원이 볼 수 있다.\n- 완등을 많이 한 순서로 순위를 보여 준다.\n## 강습\n- 강습은 네 명이 모이면 열린다.\n- 다치면 직원에게 바로 알릴 수 있다.";
  const start = (text) => create({ name: "클라이밍장 시험", domain: "custom", domainName: "클라이밍장", platforms: ["iOS"], targetUrl: "", spec: text });
  const p = await start(spec);
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  const reads = async (name, text, expected) => {
    const x = await start(text);
    await x.act("analyze");
    const got = (await x.act("design")).project.design.requirements.map((r) => r.description);
    check(`[클라이밍장] ${name}`, got.join("\n") === expected.join("\n"), got.join(" / "));
  };
  await reads("제목에 일정·이력·담당이 있어도 기능이면 규칙을 읽는다", "# 클라이밍장\n## 추진 배경\n- 회원이 늘어 앱을 만든다.\n## 일정 관리\n- 강습 일정을 등록한다.\n## 대여 이력\n- 지난 대여를 모두 보여 준다.\n## 담당 강사\n- 담당 강사를 바꿀 수 있다.\n## 배경 음악\n- 배경 음악을 끌 수 있다.\n## 개발 일정\n- 3월에 개발을 시작한다.\n## 변경 이력\n- 1.0 처음 작성했다.\n## 담당자\n- 기획은 김하나가 맡는다.", ["강습 일정을 등록한다.","지난 대여를 모두 보여 준다.","담당 강사를 바꿀 수 있다.","배경 음악을 끌 수 있다."]);
  await reads("표에 적은 짧은 규칙도 읽는다", "| 항목 | 규칙 |\n|---|---|\n| 신발 | 유료 |\n| 주차 | 무료 |\n| 입장 | 21시까지 |\n| 재입장 | 불가 |", ["신발: 유료","주차: 무료","입장: 21시까지","재입장: 불가"]);
  await reads("긴 줄표·화살표·더하기·로마 숫자·1-1로 나눈 목록도 읽는다", "– 신발 필수\n— 입장은 21시까지\n→ 취소하면 바로 환불한다\n+ 사진은 5장까지 올린다\nⅰ. 순위를 보여 준다\n1-1. 문제는 2주마다 바뀐다\n1-2 문제를 지우면 기록은 남는다", ["신발 필수","입장은 21시까지","취소하면 바로 환불한다","사진은 5장까지 올린다","순위를 보여 준다","문제는 2주마다 바뀐다","문제를 지우면 기록은 남는다"]);
  await reads("짧은 기능 이름만 적은 목록도 읽는다", "- QR 입장\n- SNS 공유\n- 현장 결제만\n- 로그인 필요\n\n## 회원권\n- 10회권", ["QR 입장","SNS 공유","현장 결제만","로그인 필요","회원권: 10회권"]);
  await reads("이어 쓴 글은 문장마다 나누고 인사말은 뺀다", "안녕하세요. 기획서 공유드립니다.\n회원은 앱에서 입장권을 산다. 입장권은 하루 동안 쓸 수 있다. 단, 나가면 다시 들어올 수 없다.\n신발은 따로 빌릴 수 있어요. 늦으면 \"늦었습니다. 다시 예약하세요.\"를 보여 준다.\n감사합니다.", ["회원은 앱에서 입장권을 산다.","입장권은 하루 동안 쓸 수 있다. 단, 나가면 다시 들어올 수 없다.","신발은 따로 빌릴 수 있어요.","늦으면 \"늦었습니다. 다시 예약하세요.\"를 보여 준다."]);
  await reads("Given·When·Then으로 나눈 조건은 한 규칙으로 읽는다", "## 입장\nGiven 예약이 없을 때\nWhen 입장을 누르면\nThen 예약하라고 안내한다\nAnd 입장 기록은 남기지 않는다\n\nGiven 예약이 있을 때\nWhen 입장을 누르면\nThen 문이 열린다\n- 신발을 빌린다.", ["예약이 없을 때 입장을 누르면 예약하라고 안내한다, 입장 기록은 남기지 않는다","예약이 있을 때 입장을 누르면 문이 열린다","신발을 빌린다."]);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${HUB}/projects/new`);
    await page.locator("textarea").first().fill("# 클라이밍장\n## 배경\n- 회원이 늘었다.\n## 이용\n- 신발을 꼭 신어야 한다.\n강습 안내 말씀");
    const box = page.getByLabel("읽은 요구사항");
    await box.getByText("읽지 않은 줄이 2개").click();
    const seen = await box.innerText();
    check("[클라이밍장] 읽지 않은 줄을 등록하기 전에 보여 준다", seen.includes("1개로") && seen.includes("회원이 늘었다.") && seen.includes("강습 안내 말씀"), seen.replace(/\n/g, " / "));
  } finally {
    await browser.close();
  }
  await reads("아래에 항목이 딸린 이름을 두 번 읽지 않는다", "## 요구사항\n1) 이용\n   - 신발은 빌려 신는다.\n2) 신고 사유\n   - 욕설\n   - 광고", ["이용: 신발은 빌려 신는다.", "신고 사유: 욕설, 광고"]);
  // (클라이밍장 읽기 끝)
  check("[클라이밍장] 안전 교육을 받지 않은 때, 도중에 나간 때, 다시 온 때로 확인한다", want("처음 온", "받지 않음").includes("무엇을 먼저") && want("처음 온", "받다가").includes("치지 않아") && want("처음 온", "다시 옴").includes("또 받지") && asked("처음 온").includes("다른 곳"), `${data("처음 온")} | ${asked("처음 온")}`);
  check("[클라이밍장] 안전 교육 6개월을 하루 전, 그날, 지난 뒤로 확인한다", want("6개월마다", "2026-07-14에 이용").includes("그대로") && want("6개월마다", "2026-07-15에 이용").includes("PM에게") && want("6개월마다", "2026-07-16에 이용").includes("다시 해야") && want("6개월마다", "에 다시 함").includes("새로 센다"), `${data("6개월마다")} | ${asked("6개월마다")}`);
  check("[클라이밍장] 10회권을 둘이 쓸 때, 1회 남은 때, 동시에 쓴 때로 확인한다", want("다른 사람과", "10회 남은").includes("8회 남는다") && want("다른 사람과", "1회 남은 때 둘이").includes("한 명만") && want("다른 사람과", "동시에").includes("0보다") && asked("다른 사람과").includes("몇 명까지"), `${data("다른 사람과")} | ${asked("다른 사람과")}`);
  check("[클라이밍장] 2주마다 바뀌는 문제를 전날, 그날, 보는 도중으로 확인한다", want("2주마다", "2026-03-15").includes("같은 문제") && want("2주마다", "2026-03-16").includes("새 문제") && want("2주마다", "2026-03-30").includes("또") && want("2주마다", "도중에").includes("알린다") && asked("2주마다").includes("몇 시에"), `${data("2주마다")} | ${asked("2주마다")}`);
  check("[클라이밍장] 완등 순위를 서로 다른 때, 같은 때, 기록을 지운 때로 확인한다", want("순서로 순위", "서로 다른").includes("많은 사람부터 1위") && want("순서로 순위", "같은 두 명").includes("PM에게") && want("순서로 순위", "지움").includes("다시") && asked("순서로 순위").includes("언제부터"), `${data("순서로 순위")} | ${asked("순서로 순위")}`);
  check("[클라이밍장] 네 명이 모이면 열리는 강습을 3명, 4명, 모인 뒤 취소로 확인한다", want("네 명이", "3명이 신청").includes("모자란다") && want("네 명이", "4명째").includes("4명 모두") && want("네 명이", "1명이 취소").includes("PM에게") && asked("네 명이").includes("언제까지"), `${data("네 명이")} | ${asked("네 명이")}`);
  // (클라이밍장 점검 끝)
}

async function drivingSchool() {
  // ── 운전학원: 짧은 규칙, 정한 리스크, 수동 실행 되돌리기 ──
  const spec = "# 운전학원 앱\n## 수강\n- 필기시험에 붙어야 기능 수업을 들을 수 있다.\n- 기능 수업은 4시간을 채워야 시험을 볼 수 있다.\n- 하루에 운전은 4시간까지만 배울 수 있다.\n- 강사는 여자와 남자 중에서 고를 수 있다.\n- 수업 시간에 10분 늦으면 수업을 받을 수 없다.\n## 시험\n- 시험에 떨어지면 3일 뒤에 다시 볼 수 있다.\n- 시험은 100점에서 시작해 실수할 때마다 점수를 뺀다.\n- 80점이 넘으면 합격이다.\n- 안전벨트를 매지 않으면 바로 떨어진다.\n- 연습 면허는 1년 동안 쓸 수 있다.\n## 셔틀\n- 셔틀은 전날 저녁까지 신청한다.\n- 셔틀 기사의 전화번호를 볼 수 있다.\n- 비가 와도 수업은 한다.\n- 차가 고장 나면 다른 차로 바꿔 준다.\n- 수강료는 세 번에 나눠 낼 수 있다.";
  const start = (text) => create({ name: "운전학원 시험", domain: "custom", domainName: "운전학원", platforms: ["iOS"], targetUrl: "", spec: text });
  const p = await start(spec);
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");

  const rules = ["앱은 무료다.", "환불은 없다.", "주차 불가", "쉬는 날 없음", "회원만 쓴다.", "1인 1매"];
  const brief = await start(`# 앱\n## 기본\n${rules.map((x) => `- ${x}`).join("\n")}\n- 예약하면 문자를 보낸다.\n\n감사합니다.`);
  const read = (await pipeline(brief)).design.requirements.map((r) => r.description);
  check("[운전학원] 짧은 규칙도 빠뜨리지 않고 읽는다", read.length === 7 && rules.every((x) => read.includes(x)), read.join(" / "));
  const w = await start(spec);
  await w.act("analyze");
  await w.act("design");
  for (const [rule, patch] of [["안전벨트를", { risk: "R1" }], ["기사의", { scope: "보류", risk: "R1" }], ["3일 뒤에", { scope: "제외", risk: "R1" }]]) await w.act("decideReq", { reqId: reqOf(rule), patch });
  await w.act("reviseSpec", { spec: spec.replace("바로 떨어진다.", "바로 떨어집니다").replace("번호를 볼 수 있다.", "번호를 볼 수 있습니다").replace("3일 뒤에", "7일 뒤에"), policy: "" });
  const made = (await w.act("design")).project.design.requirements;
  const now = (s) => { const r = made.find((x) => x.description.includes(s)); return `${r?.risk} ${r?.scope}`; };
  check("[운전학원] 말투만 고친 규칙은 정한 범위와 리스크를 지키고, 내용이 바뀐 규칙은 다시 시험한다", now("안전벨트를") === "R1 진행" && now("기사의") === "R1 보류" && now("7일 뒤에") === "R1 진행", `${now("안전벨트를")} / ${now("기사의")} / ${now("7일 뒤에")}`);
  await w.act("addDefect", { patch: { reqId: made.find((r) => r.description.includes("고장 나면")).id, title: "TC 없이 찾음", actual: "이상함" } });
  const head = "- 수업은 앱에서만 신청한다.\n- 필기시험에";
  const place = async (text) => {
    await w.act("reviseSpec", { spec: text, policy: "" });
    const { design, defects } = (await w.act("design")).project;
    return `${design.requirements.find((r) => r.id === defects[0].reqId)?.description ?? "없음"}${defects[0].outdated ? " (확인 필요)" : ""}`;
  };
  const moved = [];
  for (const text of [spec.replace("- 필기시험에", head), spec.replace(/- 차가 고장 나면.*\n/, ""), spec]) moved.push(await place(text));
  check("[운전학원] TC를 만들기 전에 직접 찾은 결함도 제 규칙을 따라가고, 뺐던 규칙이 돌아오면 다시 잇는다", moved[0] === "차가 고장 나면 다른 차로 바꿔 준다." && moved[1] === "없음 (확인 필요)" && moved[2] === moved[0], moved.join(" → "));
  const [t1, t2, t3, t4] = project.tcs.map((t) => t.id);
  const run = (await p.act("startManualRun", { tcIds: [t1, t2, t3, t4] })).project.runs[0].id;
  await p.act("recordManual", { runId: run, tcId: t1, status: "PASS" });
  await p.act("setTcStatus", { tcId: t1, patch: { status: "deleted" } });
  const todo = (await p.act("clearManual", { runId: run, tcId: t1 })).project.runs[0].tcIds.join();
  check("[운전학원] 지운 TC의 기록을 지우면 할 일로 되돌아오지 않는다", todo === [t2, t3, t4].join(), todo);
  await p.act("recordManual", { runId: run, tcId: t2, status: "BLOCKED", message: "권한이 없음" });
  await p.act("holdRest", { runId: run, message: "서버가 내려감" });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on("dialog", (x) => x.accept());
    await page.goto(`${HUB}/projects/${p.id}`);
    await page.locator(".step").nth(4).click();
    await page.getByRole("row", { name: `${t3} 열기` }).click();
    await page.getByRole("button", { name: "같은 이유 2건 모두 되돌리기" }).click();
    await page.getByText("2건을 다시 할 일로 돌렸습니다").waitFor();
    const left = (await p.get()).project.runs[0].results.map((r) => `${r.tcId} ${r.message}`).join();
    check("[운전학원] 서버가 살아나면 같은 이유로 둔 BLOCKED를 한 번에 되돌린다", left === `${t2} 권한이 없음`, left);
  } finally {
    await browser.close();
  }
  // (운전학원 흐름 끝)
  check("[운전학원] 필기시험을 보지 않은 때, 떨어진 때, 붙은 때로 확인한다", want("필기시험에", "보지 않음").includes("무엇을 먼저") && want("필기시험에", "떨어짐").includes("없다") && want("필기시험에", "에 붙음").includes("수 있다") && asked("필기시험에").includes("다른 곳"), `${data("필기시험에")} | ${asked("필기시험에")}`);
  check("[운전학원] 기능 수업 4시간을 3시간, 4시간, 예약만 한 때로 확인한다", want("4시간을 채워야", "수업을 3시간 마침").includes("남았다고") && want("4시간을 채워야", "4시간 마침").includes("수 있다") && want("4시간을 채워야", "예약만 함").includes("마친 것만") && asked("4시간을 채워야").includes("도중에"), `${data("4시간을 채워야")} | ${asked("4시간을 채워야")}`);
  check("[운전학원] 떨어진 뒤 3일을 이틀 뒤, 사흘 뒤, 달이 바뀐 때로 확인한다", want("떨어지면 3일", "3일에 볼").includes("4일부터") && want("떨어지면 3일", "4일에 볼").includes("고를 수 있다") && want("떨어지면 3일", "31일에").includes("다음 달 3일") && asked("떨어지면 3일").includes("몇 번까지"), `${data("떨어지면 3일")} | ${asked("떨어지면 3일")}`);
  check("[운전학원] 점수를 빼는 시험을 실수하지 않은 때, 두 번, 0점 아래로 확인한다", want("점수를 뺀다", "실수하지 않음").includes("100점이다") && want("점수를 뺀다", "두 번").includes("모두 빠진다") && want("점수를 뺀다", "보다 많음").includes("0점 아래로") && asked("점수를 뺀다").includes("몇 점"), `${data("점수를 뺀다")} | ${asked("점수를 뺀다")}`);
  check("[운전학원] 세 번에 나눠 내기를 100만원, 하루 지난 때, 그만둔 때로 확인한다", want("나눠 낼", "1,000,000원을").includes("333,330원과 333,340원") && want("나눠 낼", "첫 번째만 냄").includes("남은 돈") && want("나눠 낼", "하루 지남").includes("알린다") && asked("나눠 낼").includes("얼마씩"), `${data("나눠 낼")} | ${asked("나눠 낼")}`);
  check("[운전학원] 안전벨트를 매지 않은 때, 점수가 높은 때, 잘못 적은 때로 확인한다", want("안전벨트를", "않고 시작").includes("이유가") && want("안전벨트를", "다른 실수는").includes("점수와 관계없이") && want("안전벨트를", "지켰는데").includes("고칠 수") && asked("안전벨트를").includes("풀리면"), `${data("안전벨트를")} | ${asked("안전벨트를")}`);
  // (운전학원 점검 끝)
}

async function photoStudio() {
  // ── 사진관: 직접 찾은 결함과 직접 넣은 문의가 기획서를 고친 뒤에도 맞는 규칙을 가리키는지 ──
  const spec = "# 사진관 앱\n## 예약\n- 증명사진은 예약 없이 찍을 수 있다.\n- 가족사진은 일주일 전에 예약해야 한다.\n- 한 팀에 한 시간씩 잡는다.\n- 예약금을 내야 예약이 확정된다.\n- 촬영 전날 문자를 보낸다.\n## 촬영\n- 옷은 두 벌까지 갈아입을 수 있다.\n- 아기가 울면 30분 쉬었다 찍는다.\n- 정장을 무료로 빌려준다.\n## 사진\n- 찍은 사진 중에서 다섯 장을 고른다.\n- 고르지 않은 사진은 한 달 뒤에 지운다.\n- 보정은 두 번까지 다시 해 준다.\n- 사진은 3일 안에 받을 수 있다.\n- 원본 파일은 돈을 더 내면 준다.\n- 액자 크기에 따라 값이 다르다.\n- 사진관이 내 사진을 홍보에 쓰려면 허락을 받아야 한다.";
  const start = (text) => create({ name: "사진관 시험", domain: "custom", domainName: "사진관", platforms: ["iOS"], targetUrl: "", spec: text });
  const p = await start(spec);
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");

  const w = await start(spec);
  await pipeline(w);
  for (const [title, rule] of [["그대로", "두 벌까지"], ["바뀜", "다섯 장을"], ["없어짐", "아기가 울면"]]) {
    await w.act("addDefect", { patch: { reqId: reqOf(rule), title, actual: "이상함" } });
    await w.act("addQuestion", { patch: { question: `${title} 문의입니다 어떻게 하나요?`, reqRef: reqOf(rule), priority: "P1" } });
  }
  const lines = spec.split("\n").filter((l) => !l.includes("아기가 울면")).map((l) => l.replace("다섯 장을", "일곱 장을"));
  lines.splice(2, 0, "- 예약은 앱에서만 받는다.");
  await w.act("reviseSpec", { spec: lines.join("\n"), policy: "" });
  const { project: after } = await pipeline(w);
  const ruleOf = (id) => after.design.requirements.find((r) => r.id === id)?.description ?? "없음";
  const bug = (title) => after.defects.find((d) => d.title === title);
  check("[사진관] 기획서를 고쳐 번호가 밀려도 직접 찾은 결함은 제 규칙을 가리킨다", ruleOf(bug("그대로").reqId).includes("두 벌까지") && !bug("그대로").outdated && ruleOf(bug("바뀜").reqId).includes("일곱 장을") && bug("바뀜").outdated && bug("바뀜").nowRule.includes("일곱 장을") && bug("없어짐").reqId === "-" && bug("없어짐").outdated && bug("없어짐").nowRule === "", ["그대로", "바뀜", "없어짐"].map((t) => `${t} → ${ruleOf(bug(t).reqId)}`).join(" / "));
  const ref = (title) => ruleOf(after.analysis.questions.find((q) => q.question.startsWith(title))?.reqRef);
  check("[사진관] 직접 넣은 문의도 바뀐 규칙을 따라가고 없어진 규칙은 비운다", ref("그대로").includes("두 벌까지") && ref("바뀜").includes("일곱 장을") && ref("없어짐") === "없음", ["그대로", "바뀜", "없어짐"].map((t) => `${t} → ${ref(t)}`).join(" / "));
  // (사진관 문의 끝)
  check("[사진관] 일주일 전 예약을 하루 늦은 때, 날짜를 바꾼 때로 확인한다", want("일주일 전에", "전 23:59").includes("수 있다") && want("일주일 전에", "하루 지난").includes("언제부터") && want("일주일 전에", "바꾸려 함").includes("없고") && asked("일주일 전에").includes("비어 있으면"), `${data("일주일 전에")} | ${asked("일주일 전에")}`);
  check("[사진관] 한 시간씩 잡는 예약을 바로 다음, 1분 겹침, 문 닫기 전으로 확인한다", want("한 시간씩", "11:00을").includes("수 있다") && want("한 시간씩", "10:59에").includes("없다") && want("한 시간씩", "59분 전에").includes("다 쓸 수 없는") && asked("한 시간씩").includes("늦게 오면"), `${data("한 시간씩")} | ${asked("한 시간씩")}`);
  check("[사진관] 예약금을 내지 않은 때, 모자란 때, 다른 사람이 먼저 낸 때로 확인한다", want("예약금을", "내지 않음").includes("확정되지 않았고") && want("예약금을", "모자라게").includes("모자란 돈") && want("예약금을", "먼저").includes("한 사람만") && asked("예약금을").includes("언제까지"), `${data("예약금을")} | ${asked("예약금을")}`);
  check("[사진관] 전날 문자를 취소한 때, 날짜를 바꾼 때, 늦게 예약한 때로 확인한다", want("전날 문자를", "취소").includes("보내지 않는다") && want("전날 문자를", "다음 주로").includes("옮긴 날") && asked("전날 문자를").includes("몇 시에"), `${data("전날 문자를")} | ${asked("전날 문자를")}`);
  check("[사진관] 다섯 장 고르기를 네 장, 다섯 장, 하나 더, 하다 만 때로 확인한다", want("다섯 장을", "4장만").includes("더 골라야") && want("다섯 장을", "5장을 고름").includes("마칠 수") && want("다섯 장을", "하나 더").includes("그대로다") && asked("다섯 장을").includes("더 내면"), `${data("다섯 장을")} | ${asked("다섯 장을")}`);
  check("[사진관] 한 달 뒤 지우기를 하루 전, 하루 뒤, 고른 사진으로 확인한다", want("고르지 않은", "되기 하루 전").includes("볼 수 있다") && want("고르지 않은", "하루 뒤").includes("열리지 않는다") && want("고르지 않은", "같은 날").includes("지워지지") && asked("고르지 않은").includes("알리는지"), `${data("고르지 않은")} | ${asked("고르지 않은")}`);
  check("[사진관] 홍보 허락을 그대로 둔 때, 거둔 때, 한 명만 허락한 때로 확인한다", want("홍보에", "그대로 둠").includes("쓸 수 없고") && want("홍보에", "거둠").includes("더 쓰지") && want("홍보에", "한 명만").includes("PM에게") && asked("홍보에").includes("언제까지"), `${data("홍보에")} | ${asked("홍보에")}`);
  // (사진관 점검 끝)
}

async function fishingBoat() {
  // ── 낚싯배: 화면이 되풀이한 비밀번호가 결과에 남지 않는지 ──
  const spec = "# 낚싯배 예약 앱\n## 예약\n- 배 한 척에 12명까지 탄다.\n- 여섯 명이 모이지 않으면 배가 뜨지 않는다.\n- 바람이 세면 출항을 취소하고 모두 돌려준다.\n- 혼자 온 사람은 다른 사람과 함께 탄다.\n- 자리는 먼저 온 사람이 고른다.\n## 타는 날\n- 배는 새벽 5시에 떠난다.\n- 타기 전에 신분증을 보여 준다.\n- 구명조끼를 입지 않으면 태우지 않는다.\n- 술을 마신 사람은 탈 수 없다.\n- 늦게 온 사람을 기다리지 않는다.\n## 낚시\n- 15cm보다 작은 물고기는 놓아준다.\n- 낚싯대는 하루에 만 원에 빌려준다.\n- 가장 큰 물고기를 잡은 사람에게 상품을 준다.\n- 잡은 물고기는 손질해 준다.\n- 배멀미가 심하면 일찍 돌아올 수 있다.";
  const p = await create({ name: "낚싯배 시험", domain: "custom", domainName: "낚싯배", platforms: ["iOS"], targetUrl: "", spec });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");

  const secret = "Sea!7788";
  const site = http.createServer((_, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(`<title>배</title><form id="f"><input name="i"><input name="p" type="password"><button>로그인</button></form><p id="m"></p><button id="k">예약하기</button><script>
      f.onsubmit = (e) => { e.preventDefault(); localStorage.pw = f.p.value; m.textContent = "환영합니다"; };
      k.onclick = () => { m.textContent = "비밀번호 " + localStorage.pw + "은 너무 짧습니다"; };
    </script>`);
  });
  await new Promise((r) => site.listen(0, "127.0.0.1", r));
  const w = await create({ name: "낚싯배 로그인", platforms: ["Web"], targetUrl: `http://127.0.0.1:${site.address().port}/`, spec: "# 배\n- 예약하기를 누르면 예약된다." });
  try {
    const { project: web } = await pipeline(w);
    const tc = web.tcs[0].id;
    await w.act("updateSettings", { fields: { setup: [["goto", "/"], ["fill", "css=input[name=i]", "captain"], ["fill", "css=input[name=p]", secret], ["click", "css=#f button"], ["expectText", "css=#m", "환영합니다"]].map(([type, target, value]) => ({ type, target, value })) } });
    await w.act("updateTc", { tcId: tc, patch: { actions: [["goto", "/"], ["click", "css=#k"], ["expectText", "css=#m", "예약했습니다"]].map(([type, target, value]) => ({ type, target, value })) } });
    await w.act("startRun", { tcIds: [tc] });
    const v = await wait(w, (x) => ["done", "error"].includes(x.runs[0].status));
    const kept = JSON.stringify([v.runs, v.defects]);
    check("[낚싯배] 화면이 비밀번호를 되풀이해도 결과와 결함에는 가려서 남긴다", v.runs[0].results[0]?.status === "FAIL" && v.defects.length === 1 && kept.includes("비밀번호 ••••") && !kept.includes(secret), v.runs[0].results[0]?.message ?? v.runs[0].error);
    await w.act("updateTc", { tcId: tc, patch: { actions: [{ type: "goto", target: "/" }, { type: "fill", target: "css=input[name=p]", value: secret }] } });
    const file = await (await fetch(`${HUB}/api/projects/${w.id}/export?type=project-json`)).text();
    const sent = JSON.parse(file).project;
    check("[낚싯배] 칸 이름으로 알 수 없는 비밀번호도 과제 파일에서 가리고 아이디는 둔다", !file.includes(secret) && sent.setup[1].value === "captain" && sent.setup[2].value === "{{TEST_PASSWORD}}" && sent.tcs[0].actions[1].value === "{{TEST_PASSWORD}}", sent.setup.map((x) => x.value ?? x.type).join(" → "));
    // (낚싯배 비밀번호 끝)
  } finally {
    site.closeAllConnections();
    site.close();
  }
  check("[낚싯배] 여섯 명을 다섯 명, 여섯 명, 한 명이 취소한 때로 확인한다", want("여섯 명이", "5명이 모임").includes("알린다") && want("여섯 명이", "6명이 모임").includes("예정대로") && want("여섯 명이", "취소").includes("모자란") && asked("여섯 명이").includes("돌려주는지"), `${data("여섯 명이")} | ${asked("여섯 명이")}`);
  check("[낚싯배] 날씨 취소를 쿠폰을 쓴 사람, 먼저 취소한 사람, 도중에 나빠진 때로 확인한다", want("바람이 세면", "쿠폰으로").includes("45,000원과") && want("바람이 세면", "취소함").includes("모두에게") && asked("바람이 세면").includes("언제까지"), `${data("바람이 세면")} | ${asked("바람이 세면")}`);
  check("[낚싯배] 자리 고르기를 이미 고른 자리, 동시에 고른 때, 바꾼 때로 확인한다", want("자리는", "이미 고른").includes("찼다고") && want("자리는", "동시에").includes("한 사람만") && want("자리는", "바꿈").includes("고를 수 있게") && asked("자리는").includes("차례"), `${data("자리는")} | ${asked("자리는")}`);
  check("[낚싯배] 새벽 5시 출발을 4시 59분, 5시 1분, 전날 밤으로 확인한다", want("새벽 5시", "05:01").includes("떠났다고") && want("새벽 5시", "전날 밤").includes("날짜와 요일") && asked("새벽 5시").includes("몇 시까지"), `${data("새벽 5시")} | ${asked("새벽 5시")}`);
  check("[낚싯배] 구명조끼를 입은 때, 입지 않은 때, 수가 모자란 때로 확인한다", want("구명조끼를", "조끼를 입음").includes("탈 수 있다") && want("구명조끼를", "입지 않음").includes("표시할 수 없다") && want("구명조끼를", "한 명 많음").includes("미리") && asked("구명조끼를").includes("크기가"), `${data("구명조끼를")} | ${asked("구명조끼를")}`);
  check("[낚싯배] 늦은 사람을 1분 뒤, 연락한 때, 일행 한 명만 늦은 때로 확인한다", want("늦게 온", "1분 뒤").includes("못한 것으로") && want("늦게 온", "한 명만 늦음").includes("한 명만") && asked("늦게 온").includes("다른 날로"), `${data("늦게 온")} | ${asked("늦게 온")}`);
  check("[낚싯배] 낚싯대 하루 만 원을 하루, 두 개 이틀, 모두 나간 때로 확인한다", want("낚싯대는", "1개를 하루").includes("10,000원") && want("낚싯대는", "2개를 이틀").includes("40,000원") && want("낚싯대는", "없음").includes("없다고") && asked("낚싯대는").includes("부러뜨리거나"), `${data("낚싯대는")} | ${asked("낚싯대는")}`);
  check("[낚싯배] 가장 큰 물고기를 똑같은 때와 아무도 잡지 못한 때로 확인한다", want("가장 큰", "2등보다").includes("한 사람만") && want("가장 큰", "똑같이").includes("PM에게") && want("가장 큰", "아무도 잡지").includes("없다고") && asked("가장 큰").includes("재고"), `${data("가장 큰")} | ${asked("가장 큰")}`);
  // (낚싯배 점검 끝)
}

async function marathon() {
  // ── 마라톤: 하던 수동 실행을 파일로 넘기기, 복제한 이름 ──
  const spec = "# 마라톤 대회 앱\n## 접수\n- 참가 신청은 대회 한 달 전에 마감한다.\n- 종목은 5km, 10km, 하프, 풀 중에서 하나만 고른다.\n- 풀코스는 만 18세 이상만 뛸 수 있다.\n- 대회 2주 전까지 취소하면 참가비를 모두 돌려준다.\n- 신청한 뒤에는 종목을 한 번만 바꿀 수 있다.\n## 물품\n- 티셔츠 크기는 신청할 때 고른다.\n- 번호표는 대회 일주일 전에 집으로 보낸다.\n- 번호표를 잃어버리면 당일 아침에 다시 준다.\n## 대회 날\n- 출발은 기록이 빠른 사람부터 한다.\n- 짐은 번호표를 보여 주고 맡긴다.\n- 5km마다 지나간 시각을 기록한다.\n- 5시간 안에 들어오지 못하면 차를 타고 돌아온다.\n## 기록\n- 완주하면 기록증을 내려받을 수 있다.\n- 나이대별로 1등부터 3등까지 상을 준다.\n- 달리는 사진은 번호로 찾는다.";
  const p = await create({ name: "마라톤 시험", domain: "custom", domainName: "마라톤", platforms: ["iOS"], targetUrl: "", spec });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");

  const send = async (path, body, method = body ? "POST" : "GET") => (await fetch(`${HUB}/api/projects${path}`, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();
  const [a, b, c] = project.tcs.map((t) => t.id);
  const mine = (await p.act("startManualRun", { tcIds: [a, b, c] })).project.runs[0].id;
  await p.act("recordMany", { runId: mine, adds: [{ tcId: a, status: "PASS", message: "" }] });
  const sent = await send(`/${p.id}/export?type=project-json`);
  const theirs = await send("", { file: sent });
  try {
    const got = (await send(`/${theirs.id}`)).project.runs[0];
    const rest = [b, c].map((tcId) => ({ tcId, status: "PASS", message: "" }));
    await send(`/${theirs.id}`, { type: "recordMany", runId: got.id, adds: rest });
    const end = (await send(`/${theirs.id}`, { type: "finishManualRun", runId: got.id })).project?.runs[0];
    check("[마라톤] 하던 수동 실행을 파일로 넘기면 받은 쪽에서 이어서 끝낼 수 있다", got.status === "running" && got.results.length === 1 && end?.status === "done" && end.results.length === 3, `${got.status} ${got.results.length}건 → ${end?.status} ${end?.results.length}건`);
  } finally {
    await send(`/${theirs.id}`, undefined, "DELETE");
  }
  const made = [];
  try {
    const twin = async (copyOf) => { const { id } = await send("", { copyOf }); made.push(id); return (await send(`/${id}`)).project; };
    const one = await twin(p.id);
    const two = await twin(one.id);
    await send(`/${two.id}`, { type: "rename", fields: { name: "가".repeat(100) } });
    const long = await twin(two.id);
    check("[마라톤] 복사본을 또 복제하면 번호만 올라가고 이름은 100자를 넘지 않는다", one.name === "마라톤 시험 (복사본)" && two.name === "마라톤 시험 (복사본 2)" && long.name.length === 100 && long.name.endsWith("가 (복사본)"), `${one.name} / ${two.name} / ${long.name.length}자`);
  } finally {
    for (const id of made) await send(`/${id}`, undefined, "DELETE");
  }
  check("[마라톤] 대회 한 달 전 마감을 전날, 다음 날, 적는 사이로 확인한다", want("한 달 전에", "하루 전").includes("수 있다") && want("한 달 전에", "하루 뒤").includes("마감되었다고") && asked("한 달 전에").includes("몇 시까지"), `${data("한 달 전에")} | ${asked("한 달 전에")}`);
  check("[마라톤] 종목을 하나씩, 둘 함께, 고르지 않은 때, 자리가 찬 때로 확인한다", want("하나만 고른다", "차례로").includes("마지막에") && want("하나만 고른다", "두 가지를").includes("하나만") && want("하나만 고른다", "모두 참").includes("풀만") === false && want("하나만 고른다", "모두 참").includes("나머지"), data("하나만 고른다"));
  check("[마라톤] 종목 바꾸기를 첫 번째, 두 번째, 같은 것, 하다 만 때로 확인한다", want("한 번만 바꿀", "처음 바꿈").includes("바뀌고") && want("한 번만 바꿀", "또 바꿈").includes("바뀌지 않고") && want("한 번만 바꿀", "같은 것을").includes("세지 않는다") && asked("한 번만 바꿀").includes("돌려받는지"), `${data("한 번만 바꿀")} | ${asked("한 번만 바꿀")}`);
  check("[마라톤] 티셔츠 크기를 고르지 않은 때, 다 떨어진 때, 여러 명으로 확인한다", want("티셔츠", "고르지 않고").includes("알려 준다") && want("티셔츠", "떨어진").includes("없다고") && want("티셔츠", "세 명").includes("따로") && asked("티셔츠").includes("나중에"), `${data("티셔츠")} | ${asked("티셔츠")}`);
  check("[마라톤] 번호표 보내기를 주소를 바꾼 때와 취소한 사람으로 확인한다", want("일주일 전에", "하루 전에 주소").includes("새 주소") && want("일주일 전에", "취소함").includes("보내지 않는다") && asked("일주일 전에").includes("어디서"), `${data("일주일 전에")} | ${asked("일주일 전에")}`);
  check("[마라톤] 잃어버린 번호표를 찾은 때, 남이 받으려 할 때로 확인한다", want("잃어버리면", "찾음").includes("하나만") && want("잃어버리면", "이름을 대고").includes("본인") && asked("잃어버리면").includes("돈을"), `${data("잃어버리면")} | ${asked("잃어버리면")}`);
  check("[마라톤] 5km 기록을 빠진 곳과 두 번 찍힌 때로 확인한다", want("5km마다", "찍히지 않고").includes("빈 것으로") && want("5km마다", "두 번 찍힘").includes("한 번만") && asked("5km마다").includes("완주로"), `${data("5km마다")} | ${asked("5km마다")}`);
  check("[마라톤] 5시간 제한을 1초 전, 1초 뒤, 늦게 출발한 때, 차를 탄 때로 확인한다", want("5시간 안에", "4시간 59분").includes("기록된다") && want("5시간 안에", "5시간 1초").includes("않는다") && want("5시간 안에", "차를 타고").includes("않는다") && asked("5시간 안에").includes("출발선"), `${data("5시간 안에")} | ${asked("5시간 안에")}`);
  check("[마라톤] 기록증을 완주하지 못한 사람, 긴 이름, 고친 기록으로 확인한다", want("기록증을", "못한 사람").includes("받을 수 없고") && want("기록증을", "30자").includes("잘리거나") && want("기록증을", "고쳐짐").includes("고친 기록") && asked("기록증을").includes("언제까지"), `${data("기록증을")} | ${asked("기록증을")}`);
  check("[마라톤] 나이대별 상을 3등, 4등, 같은 3등, 한 명뿐인 때로 확인한다", want("1등부터", "에서 3등").includes("받는다") && want("1등부터", "에서 4등").includes("받지 않는다") && want("1등부터", "똑같은").includes("PM에게") && asked("1등부터").includes("또 받는지"), `${data("1등부터")} | ${asked("1등부터")}`);
  // (마라톤 점검 끝)
}

async function artSchool() {
  // ── 미술 학원: 보강·작품·등하원 규칙 ──
  const spec = "# 미술 학원 앱\n## 수업\n- 수업은 한 달에 여덟 번이다.\n- 빠진 수업은 다음 달까지 보강할 수 있다.\n- 수업 하루 전까지 말하면 빠진 것으로 세지 않는다.\n- 한 반은 10명을 넘지 않는다.\n- 형제가 함께 다니면 둘째부터 20% 깎아 준다.\n## 재료\n- 재료비는 수업료와 따로 받는다.\n- 물감이 떨어지면 선생님에게 알림이 간다.\n- 앞치마를 가져오지 않으면 학원 것을 빌려준다.\n## 작품\n- 아이가 그린 그림을 부모에게 사진으로 보낸다.\n- 작품은 반년 동안 보관한 뒤 돌려준다.\n- 전시회에 낼 그림은 부모가 골라 준다.\n- 다른 아이의 얼굴이 나온 사진은 올리지 않는다.\n## 등하원\n- 아이가 학원에 오면 부모에게 문자가 간다.\n- 데리러 올 사람이 바뀌면 미리 적어야 한다.\n- 수업이 끝나고 20분이 지나도 데리러 오지 않으면 전화한다.";
  const p = await create({ name: "미술 학원 시험", domain: "custom", domainName: "미술 학원", platforms: ["iOS"], targetUrl: "", spec });
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  check("[미술 학원] 한 달 여덟 번을 다섯 주인 달, 달 가운데, 쉬는 날로 확인한다", want("여덟 번", "네 주인").includes("8번이다") && want("여덟 번", "다섯 번 있는").includes("PM에게") && asked("여덟 번").includes("다섯 주"), `${data("여덟 번")} | ${asked("여덟 번")}`);
  check("[미술 학원] 보강을 다음 달 마지막 날과 그다음 달 1일로 확인한다", want("빠진 수업은", "4월 30일").includes("할 수 있다") && want("빠진 수업은", "5월 1일").includes("기한이") && asked("빠진 수업은").includes("그만두면"), `${data("빠진 수업은")} | ${asked("빠진 수업은")}`);
  check("[미술 학원] 따로 받는 재료비를 하나만 낸 때와 깎아 주는 사람으로 확인한다", want("재료비는", "20,000원").includes("120,000원") && want("재료비는", "내지 않음").includes("남았다고") && asked("재료비는").includes("돌려주는지"), `${data("재료비는")} | ${asked("재료비는")}`);
  check("[미술 학원] 떨어진 물감 알림을 하나 남은 때, 채운 뒤 다시 떨어진 때로 확인한다", want("물감이", "마지막 물감").includes("선생님에게") && want("물감이", "하루가 지남").includes("되풀이되지") && want("물감이", "채워 넣은").includes("다시 알린다") && asked("물감이").includes("몇 개"), `${data("물감이")} | ${asked("물감이")}`);
  check("[미술 학원] 그림 사진을 이름이 같은 아이, 형제, 잘못 보낸 때로 확인한다", want("그린 그림을", "한 아이가").includes("부모에게만") && want("그린 그림을", "이름이 같은").includes("가려서") && asked("그린 그림을").includes("따로 사는"), `${data("그린 그림을")} | ${asked("그린 그림을")}`);
  check("[미술 학원] 작품 보관을 하루 전, 지난 때, 그만둔 아이로 확인한다", want("작품은", "하루 전").includes("보관하는") && want("작품은", "반년이 됨").includes("찾아가라고") && asked("작품은").includes("버리는지"), `${data("작품은")} | ${asked("작품은")}`);
  check("[미술 학원] 다른 아이 얼굴을 뒤에 작게 나온 때, 가린 때, 이미 올린 때로 확인한다", want("얼굴이 나온", "작게").includes("올라가지") && want("얼굴이 나온", "잘못 올린").includes("사라진다") && asked("얼굴이 나온").includes("가리면"), `${data("얼굴이 나온")} | ${asked("얼굴이 나온")}`);
  check("[미술 학원] 도착 문자를 다시 온 때, 오지 않은 때, 번호가 바뀐 때로 확인한다", want("학원에 오면", "들어옴").includes("한 번") && want("학원에 오면", "바꾼 뒤").includes("새 번호") && asked("학원에 오면").includes("오지 않아도"), `${data("학원에 오면")} | ${asked("학원에 오면")}`);
  check("[미술 학원] 데리러 올 사람을 적지 않은 사람, 하루만, 부모가 아닌 계정으로 확인한다", want("데리러 올", "적지 않은").includes("보내지 않고") && want("데리러 올", "다음 날").includes("원래 사람") && asked("데리러 올").includes("무엇으로"), `${data("데리러 올")} | ${asked("데리러 올")}`);
  check("[미술 학원] 늦게 데리러 오는 때를 19분, 21분, 이미 데려간 때로 확인한다", want("20분이", "지 19분").includes("아직") && want("20분이", "지 21분").includes("보인다") && want("20분이", "데려감").includes("않는다") && asked("20분이").includes("누구에게"), `${data("20분이")} | ${asked("20분이")}`);
  // (미술 학원 점검 끝)
}

async function bowling() {
  // ── 볼링장: 실행 기록이 있는 TC를 지우고 되살리기 ──
  const spec = "# 볼링장 앱\n## 예약\n- 레인 하나에 6명까지 칠 수 있다.\n- 한 게임은 한 사람이 10번 던진다.\n- 레인이 다 차면 대기 번호를 준다.\n- 대기 순서가 되면 5분 안에 와야 한다.\n- 신발은 크기를 골라 빌린다.\n## 점수\n- 점수는 던질 때마다 저절로 적힌다.\n- 스트라이크를 치면 화면에 축하 그림이 나온다.\n- 점수가 잘못 적히면 직접 고칠 수 있다.\n- 한 달 동안 가장 높은 점수를 벽에 건다.\n- 지난 경기의 점수를 볼 수 있다.\n## 요금\n- 평일 낮에는 한 게임에 3,000원이다.\n- 저녁 6시가 지나면 한 게임에 5,000원이다.\n- 핀이 넘어지지 않으면 직원이 고친다.\n- 공이 돌아오지 않으면 게임 시간을 멈춘다.\n- 음식을 먹으면서 공을 만지면 안 된다.";
  const start = (text) => create({ name: "볼링장 시험", domain: "custom", domainName: "볼링장", platforms: ["iOS"], targetUrl: "", spec: text });
  const p = await start(spec);
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");

  const [a, b, c, d] = project.tcs.map((t) => t.id);
  const begin = async (tcIds) => (await p.act("startManualRun", { tcIds })).project.runs[0].id;
  const record = (runId, results) => p.act("recordMany", { runId, adds: Object.entries(results).map(([tcId, status]) => ({ tcId, status, message: status === "PASS" ? "" : "화면이 멈춤" })) });
  const mark = async (tcIds, status) => (await p.act("bulkTcs", { tcIds, patch: { status } })).project;
  const live = await begin([a, b, c]);
  await record(live, { [a]: "PASS" });
  const cut = (await mark([a, b], "deleted")).runs[0].tcIds.join();
  const back = (await p.act("setTcStatus", { tcId: b, patch: { status: "draft" } })).project.runs[0].tcIds.join();
  check("[볼링장] 수동 실행 중에 TC를 지우면 남은 할 일에서 빠지고, 되살리면 돌아온다", cut === [a, c].join() && back === [a, b, c].join(), `${cut} → ${back}`);
  await mark([a], "draft");
  await record(live, { [b]: "PASS", [c]: "PASS" });
  await p.act("finishManualRun", { runId: live });
  const only = await begin([d]);
  const gone = (await mark([d], "deleted")).runs;
  check("[볼링장] 하던 TC를 모두 지우면 빈 실행을 남기지 않는다", !gone.some((r) => r.id === only), `실행 ${gone.length}건`);
  await mark([d], "draft");
  const shared = await begin([a, b, c]);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on("dialog", (x) => x.accept());
    await page.goto(`${HUB}/projects/${p.id}`);
    await page.locator(".step").nth(4).click();
    const heading = page.locator("#record h3").first();
    await heading.filter({ hasText: a }).waitFor();
    await mark([a], "deleted");
    const moved = await heading.filter({ hasText: b }).waitFor({ timeout: 15000 }).then(() => true, () => false);
    check("[볼링장] 다른 창에서 지운 TC를 보고 있었으면 다음 TC로 넘어간다", moved, await heading.innerText());
    // (볼링장 화면 끝)
  } finally {
    await browser.close();
  }
  await record(shared, { [b]: "FAIL", [c]: "PASS" });
  await p.act("finishManualRun", { runId: shared });
  await mark([a], "draft");
  await mark([b], "deleted");
  const second = await chromium.launch();
  try {
    const page = await second.newPage();
    await page.goto(`${HUB}/projects/${p.id}`);
    await page.locator(".step").nth(5).click();
    await page.getByRole("button", { name: /직접 찾은 결함/ }).waitFor();
    check("[볼링장] TC를 지운 결함에 다시 확인할 수 없다고 알린다", (await page.getByText(`${b}을(를) 지워 다시 확인할 수 없습니다`).count()) === 1);
  } finally {
    await second.close();
  }
  const old = await begin([a, c]);
  await record(old, { [a]: "PASS", [c]: "PASS" });
  await p.act("finishManualRun", { runId: old });
  await mark([a, c], "deleted");
  await mark([b], "draft");
  const html = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=report-html&runId=${old}`)).text();
  const row = html.replace(/<[^>]+>/g, " ").match(/REQ-001\s+레인[^(]*\((\d+)\/(\d+)\)/);
  check("[볼링장] TC를 지운 뒤에도 리포트의 요구사항별 결과가 맞는다", row?.[1] === "2" && row?.[2] === "3" && row[0].includes("일부만 통과"), row?.[0].replace(/\s+/g, " "));
  check("[볼링장] 한 게임 10번을 9번, 10번, 두 사람, 건너뛴 때로 확인한다", want("한 사람이 10번", "9번까지").includes("다음 차례") && want("한 사람이 10번", "10번째").includes("끝난다") && want("한 사람이 10번", "번갈아").includes("이어서") && asked("한 사람이 10번").includes("그만두면"), `${data("한 사람이 10번")} | ${asked("한 사람이 10번")}`);
  check("[볼링장] 대기 번호를 하나 남은 때, 앞사람이 그만둔 때, 두 번 받는 때로 확인한다", want("다 차면", "하나 남음").includes("바로") && want("다 차면", "취소").includes("줄어든다") && asked("다 차면").includes("하나만"), `${data("다 차면")} | ${asked("다 차면")}`);
  check("[볼링장] 5분 안에 오는 것을 1초 전, 1초 뒤, 알림을 못 본 때로 확인한다", want("대기 순서가", "4분 59초").includes("수 있다") && want("대기 순서가", "5분 1초").includes("넘어갔음") && asked("대기 순서가").includes("밀리는지"), `${data("대기 순서가")} | ${asked("대기 순서가")}`);
  check("[볼링장] 신발 빌리기를 없는 크기, 마지막 하나, 돌려준 때로 확인한다", want("신발은", "모두 나간").includes("없고") && want("신발은", "동시에").includes("한 사람만") && want("신발은", "돌려줌").includes("하나 는다") && asked("신발은").includes("맞지 않으면"), `${data("신발은")} | ${asked("신발은")}`);
  check("[볼링장] 저절로 적히는 점수를 잇따라 던진 때, 차례가 아닌 사람, 끊긴 때로 확인한다", want("저절로", "두 번 일어남").includes("빠지지") && want("저절로", "차례가 아닌").includes("PM에게") && want("저절로", "끊겼다가").includes("끊긴 동안"), data("저절로"));
  check("[볼링장] 잘못 적힌 점수 고치기를 있을 수 없는 값과 끝난 뒤로 확인한다", want("잘못 적히면", "점수를 고침").includes("다시 셈") && want("잘못 적히면", "1 큰").includes("저장되지") && asked("잘못 적히면").includes("모두 알 수"), `${data("잘못 적히면")} | ${asked("잘못 적히면")}`);
  check("[볼링장] 한 달 최고 점수를 같은 값, 달이 바뀐 때, 아무도 없는 때로 확인한다", want("한 달 동안", "똑같은").includes("PM에게") && want("한 달 동안", "새 기간이").includes("섞이지") && asked("한 달 동안").includes("이름을"), `${data("한 달 동안")} | ${asked("한 달 동안")}`);
  check("[볼링장] 저녁 요금을 1분 전, 1분 뒤, 정각, 걸친 때로 확인한다", want("저녁 6시가", "17:59").includes("낮 요금") && want("저녁 6시가", "18:01").includes("5,000원") && want("저녁 6시가", "18:20").includes("PM에게") && asked("저녁 6시가").includes("시작한 때"), `${data("저녁 6시가")} | ${asked("저녁 6시가")}`);
  check("[볼링장] 멈춘 게임 시간을 5분 뒤, 두 번 멈춘 때, 나간 때로 확인한다", want("공이", "20분 남았을").includes("20분이 남아") && want("공이", "또 멈춤").includes("모두 빠진다") && asked("공이").includes("뒤 예약"), `${data("공이")} | ${asked("공이")}`);
  // (볼링장 점검 끝)
}

async function carWash() {
  // ── 세차장: QA가 다시 내린 판정이 화면·리포트·엑셀에 똑같이 보이는지 ──
  const spec = "# 세차장 앱\n## 예약\n- 세차는 30분 단위로 예약한다.\n- 비 예보가 있으면 예약한 사람에게 알려 준다.\n- 비가 와서 취소하면 수수료를 받지 않는다.\n- 예약한 시간보다 15분 늦으면 다음 차를 먼저 받는다.\n- 차 번호를 등록하면 다음부터 적지 않아도 된다.\n## 요금\n- 큰 차는 5,000원을 더 받는다.\n- 세차권 10장을 사면 1장을 더 준다.\n- 세차권은 가족끼리 나눠 쓸 수 있다.\n- 세차한 다음 날 비가 오면 한 번 더 무료로 해 준다.\n## 셀프 세차\n- 동전을 넣으면 3분 동안 물이 나온다.\n- 시간이 30초 남으면 소리로 알려 준다.\n- 거품 솔로 차 안을 닦으면 안 된다.\n## 맡기기\n- 세차 전에 차의 흠집을 사진으로 남긴다.\n- 차 안에 둔 귀중품은 책임지지 않는다.\n- 세차가 끝나면 사진을 보내 준다.";
  const start = (text) => create({ name: "세차장 시험", domain: "custom", domainName: "세차장", platforms: ["iOS"], targetUrl: "", spec: text });
  const p = await start(spec);
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");

  const [a, b, c] = project.tcs.map((t) => t.id);
  await p.act("bulkTcs", { tcIds: project.tcs.map((t) => t.id), patch: { status: "reviewed" } });
  const play = async (results) => {
    const runId = (await p.act("startManualRun", { tcIds: Object.keys(results) })).project.runs[0].id;
    await p.act("recordMany", { runId, adds: Object.entries(results).map(([tcId, status]) => ({ tcId, status, message: status === "PASS" ? "" : `${tcId}에서 화면이 멈춤` })) });
    await p.act("finishManualRun", { runId });
    return runId;
  };
  await play({ [a]: "FAIL", [b]: "PASS", [c]: "PASS" });
  const runId = await play({ [a]: "FAIL", [b]: "BLOCKED", [c]: "BLOCKED" });
  await p.act("judge", { runId, tcId: a, verdict: "false-fail" });
  await p.act("judge", { runId, tcId: b, verdict: "reclassified-fail" });
  const { project: judged } = await p.act("judge", { runId, tcId: c, verdict: "reclassified-pass" });
  const { compareRuns } = await import("../src/lib/runs.ts");
  const diff = compareRuns(judged.runs[0], judged.runs);
  check("[세차장] 지난 결과와 견줄 때 QA가 다시 내린 판정을 따른다", diff.broken.join() === b && diff.fixed.join() === a && !diff.still.length, JSON.stringify(diff));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  try {
    await page.goto(`${HUB}/projects/${p.id}`);
    await page.locator(".step").nth(4).click();
    await page.getByText("지난 결과와 비교").waitFor();
    const stats = (await page.locator(".grid4").first().innerText()).replace(/\s+/g, " ");
    check("[세차장] 실행 화면의 통과·실패 수가 다시 내린 판정을 따른다", /PASS 2 .*FAIL 1 .*BLOCKED 0 .*100%/.test(stats), stats);
    const redo = await page.getByRole("button", { name: /만 다시/ }).innerText();
    check("[세차장] 통과로 다시 판정한 TC는 '실패만 다시'에 넣지 않는다", redo.includes("1건") && (await page.getByLabel(/건만 보기/).locator("..").innerText()).includes("1건"), redo);
    const step = await page.locator(".step").nth(4).innerText();
    check("[세차장] 위쪽 단계 표시도 다시 내린 판정을 따른다", step.includes("P 2 / F 1 / B 0"), step.replace(/\s+/g, " "));
    // (세차장 화면 끝)
  } finally {
    await browser.close();
  }
  const listed = JSON.stringify(await (await fetch(`${HUB}/api/projects`)).json());
  const mine = listed.slice(listed.indexOf(p.id));
  check("[세차장] 첫 화면의 마지막 실행 결과도 다시 내린 판정을 따른다", /"pass":2,"fail":1,"blocked":0/.test(mine.slice(0, 3000)), mine.match(/"pass":\d+,"fail":\d+,"blocked":\d+/)?.[0]);
  const csv = (await (await fetch(`${HUB}/api/projects/${p.id}/export?type=tc-csv`)).text()).split("\r\n");
  const cells = [a, b, c].map((id) => csv.find((l) => l.includes(id))?.match(/"?(PASS|FAIL|BLOCKED)"?/)?.[1]);
  check("[세차장] TC 엑셀의 최근 결과도 다시 내린 판정을 따른다", cells.join() === "PASS,FAIL,PASS", cells.join());
  const html = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=report-html&runId=${runId}`)).text();
  const cards = judged.defects.filter((d) => html.includes(d.title)).map((d) => d.tcId);
  check("[세차장] 결과 리포트에 결함이 아니라고 판정한 것을 싣지 않는다", cards.join() === b, cards.join() || "없음");
  const early = (await p.act("startManualRun", { tcIds: [c] })).project.runs[0].id;
  await p.act("recordMany", { runId: early, adds: [{ tcId: c, status: "FAIL", message: "소리가 나지 않음" }] });
  await p.act("judge", { runId: early, tcId: c, verdict: "false-fail" });
  const closed = (await p.act("finishManualRun", { runId: early })).project;
  check("[세차장] 실행이 끝나기 전에 오판으로 판정한 것은 끝난 뒤에도 결함이 되지 않는다", !closed.defects.some((d) => d.tcId === c), closed.defects.map((d) => d.tcId).join());
  const logs = judged.events.map((e) => e.message).filter((x) => x.startsWith("QA 판정"));
  check("[세차장] 활동 로그에 판정을 우리말로 적는다", logs.length === 3 && !logs.some((x) => /false-fail|reclassified/.test(x)), logs.join(" / "));
  const [seenA, seenB] = [a, b].map((id) => closed.defects.find((d) => d.tcId === id).id);
  await p.act("mergeDefect", { defectId: seenB, into: seenA });
  const other = await chromium.launch();
  try {
    const page = await other.newPage();
    await page.goto(`${HUB}/projects/${p.id}`);
    await page.locator(".step").nth(5).click();
    await page.getByRole("button", { name: /직접 찾은 결함/ }).first().waitFor();
    check("[세차장] 묶어 둔 것을 실패로 다시 판정했으면 '모두 해결로 닫기'를 권하지 않는다", !(await page.getByText("다시 확인했을 때 통과한 결함").count()));
  } finally {
    await other.close();
  }
  check("[세차장] '닦으면 안 된다'를 막힌 동작으로 확인한다", by("거품 솔로").some((x) => x.depth3.includes("금지")), by("거품 솔로").map((x) => x.depth3).join());
  check("[세차장] 30분 단위 예약을 10:30, 10:35, 찬 시간, 지난 시간으로 확인한다", want("30분 단위", "10:30에 예약").includes("수 있다") && want("30분 단위", "10:35").includes("없다") && want("30분 단위", "다른 차가").includes("찬 것") && asked("30분 단위").includes("몇 분까지"), `${data("30분 단위")} | ${asked("30분 단위")}`);
  check("[세차장] 비 예보 알림을 다른 날, 예보가 바뀐 때, 취소한 사람으로 확인한다", want("비 예보", "예약한 날에").includes("취소하는 곳") && want("비 예보", "취소한 뒤").includes("않는다") && asked("비 예보").includes("몇 %"), `${data("비 예보")} | ${asked("비 예보")}`);
  check("[세차장] 비가 와서 취소한 것을 예보만 있는 때와 취소한 뒤 온 때로 확인한다", want("비가 와서", "비가 오는 날").includes("0원") && want("비가 와서", "맑은 날").includes("원래") && want("비가 와서", "예보만").includes("PM에게") && asked("비가 와서").includes("어디 날씨"), `${data("비가 와서")} | ${asked("비가 와서")}`);
  check("[세차장] 등록한 차 번호를 두 대, 바꾼 때, 다른 사람이 등록한 때로 확인한다", want("차 번호를", "다음 예약").includes("채워져") && want("차 번호를", "두 개").includes("고를 수") && want("차 번호를", "다른 계정").includes("PM에게"), data("차 번호를"));
  check("[세차장] 세차권 10장에 1장을 9장, 10장, 20장, 나눠 산 때로 확인한다", want("10장을", "9장을 삼").includes("9장이다") && want("10장을", " 10장을 삼").includes("11장이다") && want("10장을", "20장을").includes("22장인지 21장인지") && asked("10장을").includes("돌려줘야"), `${data("10장을")} | ${asked("10장을")}`);
  check("[세차장] 가족끼리 쓰는 세차권을 마지막 한 장과 묶음에서 빠진 사람으로 확인한다", want("가족끼리", "동시에").includes("한 사람만") && want("가족끼리", "묶이지 않은").includes("없고") && asked("가족끼리").includes("몇 명까지"), `${data("가족끼리")} | ${asked("가족끼리")}`);
  check("[세차장] 다음 날 비가 온 것을 같은 날, 이틀 뒤, 무료로 한 뒤로 확인한다", want("다음 날 비가", "어제").includes("무료로 할 수") && want("다음 날 비가", "그저께").includes("아니다") && asked("다음 날 비가").includes("얼마나"), `${data("다음 날 비가")} | ${asked("다음 날 비가")}`);
  check("[세차장] 동전 3분을 끝나기 직전, 지난 뒤, 도중에 더 넣은 때로 확인한다", want("동전을", "2분 59초").includes("나온다") && want("동전을", "3분 1초").includes("멈춘다") && want("동전을", "더 넣음").includes("4분") && asked("동전을").includes("멈춤을"), `${data("동전을")} | ${asked("동전을")}`);
  check("[세차장] 흠집 사진을 찍지 않은 때와 끝난 뒤 다툰 때로 확인한다", want("흠집을", "3장").includes("시각") && want("흠집을", "손님이").includes("견줄") && asked("흠집을").includes("맞다고"), `${data("흠집을")} | ${asked("흠집을")}`);
  // (세차장 점검 끝)
}

async function sauna() {
  // ── 찜질방: "~해요"로 쓴 기획서, 그리고 묶은 결함과 다시 내린 판정 ──
  const spec = "# 찜질방 앱\n## 입장\n- 12시간이 지나면 1시간마다 2,000원을 더 받아요.\n- 밤 10시부터 청소년은 보호자 없이 들어올 수 없어요.\n- 옷장 열쇠를 잃어버리면 1만 원을 내요.\n- 수건은 한 사람에게 두 장씩 드려요.\n- 7세 이상 남자아이는 여탕에 들어갈 수 없어요.\n## 매점\n- 손목 열쇠로 먼저 먹고 나갈 때 한꺼번에 계산해요.\n- 손목 열쇠로 쓸 수 있는 돈은 10만 원까지예요.\n- 식혜를 열 번 사면 한 번은 공짜예요.\n## 시설\n- 불가마가 너무 뜨거우면 문을 닫아요.\n- 탕마다 지금 물 온도를 보여 줘요.\n- 세신은 순서가 다가오면 알려 줘요.\n- 수면실은 빈자리를 골라서 써요.\n## 나가기\n- 계산하지 않으면 문이 열리지 않아요.\n- 두고 간 물건은 한 달 동안 맡아 둬요.";
  const start = (text) => create({ name: "찜질방 시험", domain: "custom", domainName: "찜질방", platforms: ["iOS"], targetUrl: "", spec: text });
  const p = await start(spec);
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");

  const [a, b] = project.tcs.map((t) => t.id);
  await p.act("bulkTcs", { tcIds: project.tcs.map((t) => t.id), patch: { status: "reviewed" } });
  const play = async (results) => {
    const runId = (await p.act("startManualRun", { tcIds: Object.keys(results) })).project.runs[0].id;
    await p.act("recordMany", { runId, adds: Object.entries(results).map(([tcId, status]) => ({ tcId, status, message: status === "PASS" ? "" : "버튼이 눌리지 않음" })) });
    const now = (await p.act("finishManualRun", { runId })).project;
    return { runId, defects: now.defects };
  };
  const judge = async (runId, tcId, verdict) => (await p.act("judge", { runId, tcId, verdict })).project.defects;
  const first = await play({ [a]: "FAIL", [b]: "FAIL" });
  const [child, root] = [a, b].map((id) => first.defects.find((d) => d.tcId === id).id);
  await p.act("mergeDefect", { defectId: child, into: root });
  const again = await play({ [a]: "FAIL", [b]: "PASS" });
  const sure = await judge(again.runId, a, "confirmed");
  check("[찜질방] 묶어 둔 TC를 결함으로 확정해도 새 결함이 생기지 않는다", sure.length === 2 && sure.find((d) => d.id === root).seen === 2, sure.map((d) => `${d.tcId} ${d.status} ${d.seen}`).join(" / "));
  await play({ [b]: "PASS" });
  const stuck = await play({ [b]: "BLOCKED" });
  const fails = (await judge(stuck.runId, b, "reclassified-fail")).find((d) => d.id === root);
  check("[찜질방] 진행 못 한 것을 실패로 다시 판정하면 통과했던 결함도 다시 실패로 본다", !fails.passedRunId && fails.seen === 3, `통과 표시 ${fails.passedRunId ?? "없음"}, ${fails.seen}번`);
  const passes = (await judge(stuck.runId, b, "reclassified-pass")).find((d) => d.id === root);
  check("[찜질방] 통과로 다시 판정하면 해결로 닫을 수 있다", passes.passedRunId === stuck.runId && passes.seen === 2 && passes.status === "draft", `${passes.status}, ${passes.seen}번`);
  const third = await play({ [b]: "FAIL" });
  const wrongly = (await judge(third.runId, b, "false-fail")).find((d) => d.id === root);
  check("[찜질방] 여러 번 나온 결함은 한 번을 잘못된 실패로 판정해도 기각하지 않는다", wrongly.status === "draft" && wrongly.seen === 2, `${wrongly.status}, ${wrongly.seen}번`);
  const { plainTone } = await import("../src/lib/engine/tone.ts");
  const said = { "더 받아요.": "더 받는다.", "문이 열려요": "문이 열린다", "골라서 써요": "골라서 쓴다", "문을 닫아요": "문을 닫는다", "맡아 둬요": "맡아 둔다", "드려요": "드린다", "물이 뜨거워요": "물이 뜨겁다", "하나를 골라요": "하나를 고른다", "문을 열어요": "문을 연다", "돈을 내요": "돈을 낸다", "까지예요": "까지이다", "보여 줘요": "보여 준다", "했어요": "했다", "열리지 않아요": "열리지 않는다", "서비스 개요": "서비스 개요", "꼭 필요": "꼭 필요", "취소되나요?": "취소되나요?" };
  const wrong = Object.entries(said).filter(([x, y]) => plainTone(x) !== y).map(([x]) => `${x} → ${plainTone(x)}`);
  check("[찜질방] '~해요'로 끝난 문장을 '~한다'와 같은 규칙으로 읽는다", !wrong.length, wrong.join(" / ") || `${Object.keys(said).length}가지`);
  check("[찜질방] '너무 뜨거우면'의 기준을 묻는다", asked("불가마").includes("너무"), asked("불가마"));
  check("[찜질방] 시간이 지난 요금을 12시간, 13시간, 15시간으로 계산한다", want("12시간이", "12시간 0분").includes("더 받지") && want("12시간이", "15시간 0분").includes("6,000원") && want("12시간이", "12시간 1분").includes("PM에게") && asked("12시간이").includes("채우지 못했을"), `${data("12시간이")} | ${asked("12시간이")}`);
  check("[찜질방] 밤 10시 청소년 입장을 1분 전, 보호자와 함께, 미리 들어온 때로 확인한다", want("밤 10시", "21:59").includes("수 있다") && want("밤 10시", "22:00에 청소년 혼자").includes("없고") && want("밤 10시", "21:30").includes("PM에게") && asked("밤 10시").includes("나이를"), `${data("밤 10시")} | ${asked("밤 10시")}`);
  check("[찜질방] 잃어버린 열쇠 값을 찾은 때와 다른 사람이 주운 때로 확인한다", want("옷장 열쇠", "잃어버렸다고 알림").includes("10,000원") && want("옷장 열쇠", "계산하기 전에").includes("빠진다") && asked("옷장 열쇠").includes("돌려주는지"), `${data("옷장 열쇠")} | ${asked("옷장 열쇠")}`);
  check("[찜질방] 수건을 세 사람, 다시 받는 때, 모자란 때로 확인한다", want("수건은", "세 사람이 함께").includes("6장") && data("수건은").includes("5장인데") && want("수건은", "다시 받으려").includes("이미 받은") && asked("수건은").includes("더 달라고"), `${data("수건은")} | ${asked("수건은")}`);
  check("[찜질방] 한꺼번에 계산하는 것을 세 번 쓴 때, 물린 때, 쓴 것이 없는 때로 확인한다", want("한꺼번에", "2,000원을 씀").includes("10,000원") && want("한꺼번에", "물린 뒤").includes("5,000원이다") && want("한꺼번에", "아무것도").includes("0원") && asked("한꺼번에").includes("여럿이"), `${data("한꺼번에")} | ${asked("한꺼번에")}`);
  check("[찜질방] 열 번 사면 한 번 공짜를 아홉 번, 열 번, 쓴 뒤로 확인한다", want("식혜를", "9번 삼").includes("1번 남은") && want("식혜를", "10번 삼").includes("받을 수 있다") && want("식혜를", "더 삼").includes("다시 센다") && asked("식혜를").includes("몇 번으로"), `${data("식혜를")} | ${asked("식혜를")}`);
  check("[찜질방] 탕마다 온도를 바뀐 때와 재는 기계가 멈춘 때로 확인한다", want("탕마다", "서로 다름").includes("제 물 온도") && want("탕마다", "멈춤").includes("옛 값") && asked("탕마다").includes("몇 분마다"), `${data("탕마다")} | ${asked("탕마다")}`);
  check("[찜질방] 순서 알림을 앞사람이 빠진 때, 취소한 때, 오지 않은 때로 확인한다", want("세신은", "두 사람이").includes("당겨진") && want("세신은", "취소한 뒤").includes("않는다") && asked("세신은").includes("몇 명이"), `${data("세신은")} | ${asked("세신은")}`);
  check("[찜질방] 빈자리를 둘이 함께 고른 때, 찬 자리, 옮긴 때로 확인한다", want("수면실은", "동시에").includes("한 사람만") && want("수면실은", "다른 사람이 쓰는").includes("고를 수 없다") && asked("수면실은").includes("몇 분 뒤"), `${data("수면실은")} | ${asked("수면실은")}`);
  check("[찜질방] 계산해야 열리는 문을 결제가 실패한 때와 두 사람이 붙은 때로 확인하고 비상 때를 묻는다", want("계산하지 않으면", "모두 계산").includes("열린다") && want("계산하지 않으면", "실패한 뒤").includes("다시 낼") && asked("계산하지 않으면").includes("불이 나거나"), `${data("계산하지 않으면")} | ${asked("계산하지 않으면")}`);
  check("[찜질방] 두고 간 물건을 하루 전, 지난 뒤, 상하는 물건으로 확인한다", want("두고 간", "하루 전").includes("돌려받을") && want("두고 간", "다음 날").includes("끝났음") && data("두고 간").includes("먹을 것") && asked("두고 간").includes("버리는지"), `${data("두고 간")} | ${asked("두고 간")}`);
  // (찜질방 점검 끝)
}

async function zoo() {
  // ── 동물원: 입장·길 찾기·셔틀 규칙, 그리고 말투나 서식만 다른 기획서 ──
  const spec = "# 동물원 앱\n## 입장\n- 입장권은 산 날부터 30일 동안 쓸 수 있다.\n- 문 닫기 한 시간 전에는 들어갈 수 없다.\n- 비가 오면 입장료를 반값으로 받는다.\n- 단체는 20명부터 10% 깎아 준다.\n- 유모차는 신분증을 맡기고 빌린다.\n## 동물\n- 동물 앞에서 QR 코드를 찍으면 설명이 나온다.\n- 동물이 아프면 \"쉬는 중\"으로 표시한다.\n- 먹이 주기는 하루 두 번 열린다.\n- 먹이 주기 자리는 한 번에 15명까지다.\n- 새로 태어난 동물의 이름을 투표로 정한다.\n## 길 찾기\n- 지금 있는 곳에서 가까운 화장실을 알려 준다.\n- 걷기 힘든 사람에게는 계단이 없는 길을 알려 준다.\n- 아이를 잃어버리면 방송을 부탁할 수 있다.\n## 셔틀\n- 셔틀버스는 15분마다 온다.\n- 자리가 없으면 다음 버스를 기다린다.\n- 막차는 오후 5시 30분에 떠난다.";
  const polite = spec.replaceAll("한다.", "합니다.").replaceAll("된다.", "됩니다.").replaceAll("있다.", "있습니다.").replaceAll("없다.", "없습니다.").replaceAll("받는다.", "받습니다.").replaceAll("준다.", "줍니다.").replaceAll("온다.", "옵니다.").replaceAll("린다.", "립니다.").replaceAll("떠난다.", "떠납니다.").replaceAll("까지다.", "까지입니다.");
  const start = (text) => create({ name: "동물원 시험", domain: "custom", domainName: "동물원", platforms: ["iOS"], targetUrl: "", spec: text });
  const p = await start(spec);
  const { project } = await pipeline(p);
  const reqOf = (s) => project.design.requirements.find((r) => r.description.includes(s))?.id;
  const by = (s) => project.tcs.filter((x) => x.reqId === reqOf(s));
  const data = (s) => by(s).map((x) => x.testData).join(" / ");
  const want = (s, v) => by(s).find((x) => x.testData.includes(v))?.expected ?? "없음";
  const asked = (s) => project.analysis.questions.filter((q) => q.reqRef === reqOf(s)).map((q) => q.question).join(" | ");
  const same = (await pipeline(await start(polite))).project;
  check("[동물원] '합니다'로 쓴 기획서도 '한다'로 쓴 것과 똑같이 나눠 확인한다", same.tcs.map((x) => x.depth3).join() === project.tcs.map((x) => x.depth3).join() && same.analysis.questions.length === project.analysis.questions.length, `한다 ${project.tcs.length}건, 합니다 ${same.tcs.length}건`);
  const endings = ["초등학생은 식대를 반만 받는다", "초등학생은 식대를 반만 받습니다.", "초등학생은 식대를 반만 받음", "초등학생은 식대를 반만 받아요."];
  const counts = await Promise.all(endings.map(async (x) => (await pipeline(await start(`- ${x}\n- 하객이 QR 코드를 찍으면 좌석을 알려 준다`))).project.tcs.length));
  check("[동물원] '받는다, 받습니다, 받음, 받아요'를 같은 규칙으로 읽는다", counts[0] === 9 && new Set(counts).size === 1, counts.join(" / "));
  const undecided = (await pipeline(await start("- 해외 배송은 나중에 정합니다.\n- 하객이 QR 코드를 찍으면 좌석을 알려 준다"))).project;
  check("[동물원] '나중에 정합니다'도 보류로 두고 묻는다", undecided.design.requirements[0].scope === "보류" && undecided.analysis.questions.some((q) => q.question.includes("미정 부분")), undecided.design.requirements[0].scope);
  const redo = async (text) => {
    const q = await start(spec);
    const old = (await pipeline(q)).project;
    await q.act("bulkTcs", { tcIds: old.tcs.map((t) => t.id), patch: { status: "reviewed" } });
    await q.act("reviseSpec", { spec: text });
    await q.act("design");
    const now = (await q.act("generateTcs", { force: true })).project;
    return [old.tcs.length, now.tcs.filter((t) => t.status === "reviewed").length, now.tcs.length];
  };
  const toned = await redo(polite);
  check("[동물원] 기획서의 말투만 바꾸면 검수한 TC를 모두 이어받는다", toned[0] === toned[1] && toned[1] === toned[2], toned.join(" / "));
  let [part, line] = [0, 0];
  const numberedZoo = spec.split("\n").slice(1).map((l) => (l.startsWith("## ") ? ((line = 0), `${++part}. ${l.slice(3)}`) : ` ${++line}) ${l.slice(2)}`)).join("\n");
  const relisted = await redo(numberedZoo);
  check("[동물원] 글머리 목록을 번호 제목으로 바꿔도 검수한 TC를 모두 이어받는다", relisted[0] === relisted[1] && relisted[1] === relisted[2], relisted.join(" / "));
  const twins = await start("1. 회원\n 1) 쿠폰을 하루 3장까지 쓸 수 있다.\n2. 비회원\n 1) 쿠폰을 하루 3장까지 쓸 수 있다.");
  const pair = (await pipeline(twins)).project;
  await twins.act("bulkTcs", { tcIds: pair.tcs.filter((t) => t.reqId === "REQ-001").map((t) => t.id), patch: { status: "reviewed" } });
  await twins.act("reviseSpec", { spec: "1. 비회원\n 1) 쿠폰을 하루 3장까지 쓸 수 있다.\n2. 손님\n 1) 쿠폰을 하루 3장까지 쓸 수 있다." });
  await twins.act("design");
  const mixed = (await twins.act("generateTcs", { force: true })).project;
  check("[동물원] 제목만 다른 같은 문장이 둘이면 검수를 엉뚱한 쪽에 잇지 않는다", !mixed.tcs.some((t) => t.status === "reviewed"), mixed.tcs.map((t) => t.status).join());
  check("[동물원] '문 닫기 한 시간 전'을 1분 전, 안에 있던 사람, 일찍 닫는 날로 확인한다", want("문 닫기", "날 16:59").includes("들어갈 수 있다") && want("문 닫기", "날 17:00에 들어감").includes("없고") && want("문 닫기", "17:00에 닫는 날 16:01").includes("기준으로 막힌다") && asked("문 닫기").includes("돌려주는지"), `${data("문 닫기")} | ${asked("문 닫기")}`);
  check("[동물원] 비 오는 날 반값을 산 뒤에 비가 온 때와 다른 할인으로 확인한다", want("비가 오면", "비가 오는 날, 원래").includes("2,500원") && want("비가 오면", "30분 뒤").includes("PM에게") && asked("비가 오면").includes("무엇으로"), `${data("비가 오면")} | ${asked("비가 오면")}`);
  check("[동물원] 단체 할인을 19명, 20명 금액과 한 명이 빠진 때로 확인한다", want("단체는", "19명, 한 사람").includes("95,000원") && want("단체는", "20명, 한 사람").includes("90,000원") && data("단체는").includes("무료인 아기") && asked("단체는").includes("나눠"), `${data("단체는")} | ${want("단체는", "20명, 한 사람")}`);
  check("[동물원] 유모차 빌리기를 신분증이 없는 때, 돌려준 때, 남은 것이 없는 때로 확인한다", want("유모차는", "신분증 없이").includes("빌릴 수 없고") && want("유모차는", "돌려줌").includes("끝난다") && asked("유모차는").includes("무엇을 맡기고"), `${data("유모차는")} | ${asked("유모차는")}`);
  check("[동물원] 동물 앞 QR 코드를 느린 인터넷, 찢어진 코드, 고친 뒤로 확인한다", want("동물 앞에서", "앞의 QR").includes("그 동물의 설명") && want("동물 앞에서", "느린").includes("빈 화면") && asked("동물 앞에서").includes("다른 나라"), `${data("동물 앞에서")} | ${asked("동물 앞에서")}`);
  check("[동물원] 하루 두 번 여는 것을 끝난 뒤, 하는 중, 갑자기 취소된 때로 확인한다", want("하루 두 번", "모두 끝난").includes("오늘은 끝났고") && want("하루 두 번", "취소됨").includes("PM에게") && asked("하루 두 번").includes("몇 시에"), `${data("하루 두 번")} | ${asked("하루 두 번")}`);
  check("[동물원] 이름 투표를 같은 표, 끝난 뒤, 두 번 던진 때로 확인한다", want("투표로", "9표").includes("가로 정해진다") && want("투표로", "나 10표").includes("PM에게") && want("투표로", "끝난 뒤").includes("받지 않고") && asked("투표로").includes("몇 표"), `${data("투표로")} | ${asked("투표로")}`);
  check("[동물원] 가까운 화장실을 옮겨 간 때, 고치는 중, 위치를 끈 때로 확인한다", want("화장실을", "200m").includes("50m") && want("화장실을", "고치는 중").includes("쓸 수 없다고") && asked("화장실을").includes("걷는 길"), `${data("화장실을")} | ${asked("화장실을")}`);
  check("[동물원] 계단 없는 길을 그런 길이 없는 때와 승강기 고장으로 확인한다", want("계단이 없는", "짧은 길에").includes("돌아가는") && want("계단이 없는", "모든 길에").includes("미리") && asked("계단이 없는").includes("어떻게 아는지"), `${data("계단이 없는")} | ${asked("계단이 없는")}`);
  check("[동물원] 아이 찾는 방송을 내용이 모자란 때, 찾은 때, 두 사람이 부탁한 때로 확인한다", want("잃어버리면", "옷차림").includes("받았다는") && want("잃어버리면", "취소").includes("나가지 않는다") && asked("잃어버리면").includes("알리면 안 되는"), `${data("잃어버리면")} | ${asked("잃어버리면")}`);
  check("[동물원] 15분마다 오는 버스를 떠난 바로 뒤, 늦은 때, 막차 뒤로 확인한다", want("15분마다", "10:01").includes("10:15, 남은 시간은 14분") && want("15분마다", "10:14").includes("1분") && want("15분마다", "막차가").includes("끝났음") && asked("15분마다").includes("첫차"), `${data("15분마다")} | ${asked("15분마다")}`);
  check("[동물원] 찬 버스를 한 자리 남은 때, 일행이 둘인 때, 마지막 버스로 확인한다", want("자리가 없으면", "한 사람이").includes("탈 수 있다") && want("자리가 없으면", "0개").includes("언제인지") && data("자리가 없으면").includes("마지막 버스") && asked("자리가 없으면").includes("먼저 온"), `${data("자리가 없으면")} | ${asked("자리가 없으면")}`);
  check("[동물원] 막차를 1분 전, 1분 뒤, 늦은 때로 확인한다", want("막차는", "17:29").includes("탈 수 있다") && want("막차는", "17:31").includes("끝났다고") && want("막차는", "17:35").includes("PM에게") && asked("막차는").includes("미리"), `${data("막차는")} | ${asked("막차는")}`);
  const seen = ["축하 글은 신랑과 신부가 승인해야 보인다", "축하 글은 신랑과 신부가 승인해야 보입니다."];
  const seenCounts = await Promise.all(seen.map(async (x) => (await pipeline(await start(`- ${x}\n- 하객이 QR 코드를 찍으면 좌석을 알려 준다`))).project.tcs.length));
  check("[동물원] '보인다'와 '보입니다'를 같은 규칙으로 읽는다", seenCounts[0] === 10 && seenCounts[0] === seenCounts[1], seenCounts.join(" / "));
  const glued = (await pipeline(await start(spec.replaceAll(" 준다.", "준다.")))).project;
  check("[동물원] '깎아준다'처럼 붙여 써도 똑같이 나눠 확인한다", glued.tcs.map((x) => x.depth3).join() === project.tcs.map((x) => x.depth3).join(), `${project.tcs.length}건, ${glued.tcs.length}건`);
  const warned = (text) => start(`- ${text}\n- 하객이 QR 코드를 찍으면 좌석을 알려 준다`).then(pipeline).then((x) => x.project.analysis.questions.filter((q) => q.question.includes("벗어나면")).length);
  const warnCounts = await Promise.all(["바람이 초속 15m를 넘으면 리프트를 멈춘다", "바람이 초속 15m를 넘으면 리프트를 멈춥니다.", "반주가 시작되고 30초 안에 끄면 곡 수가 줄지 않는다", "반주가 시작되고 30초 안에 끄면 곡 수가 줄지 않습니다."].map(warned));
  check("[동물원] '합니다'로 썼다고 필요 없는 문의를 더 만들지 않는다", warnCounts[0] === 0 && warnCounts[0] === warnCounts[1] && warnCounts[2] === warnCounts[3], warnCounts.join(" / "));
  // (동물원 점검 끝)
}

async function swim() {
  // ── 수영장 강습 ──
  const p = await create({ name: "수영 시험", domain: "custom", domainName: "수영장", platforms: ["Web"], targetUrl: "", spec: "# 수영 강습\n1. 보강권은 받은 달의 말일까지 쓸 수 있다.\n2. 절반 이상 결석하면 다음 달 우선 등록을 할 수 없다.\n3. 수질 점검 중에는 예약을 받지 않는다.\n4. 형제가 함께 등록하면 둘째부터 10% 할인한다.\n5. 레벨 테스트에 합격하면 다음 반으로 올라간다.\n6. 대기 1번부터 차례로 자리를 준다.\n7. 강사가 바뀌면 수강생에게 알린다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  check("[수영] 받은 달의 말일까지를 말일 밤, 다음 달 첫날, 2월로 확인한다", want(1, "1월 31일 23:59").includes("쓸 수 있다") && want(1, "2월 1일 00:00").includes("쓸 수 없고") && want(1, "2월 10일").includes("윤년") && want(1, "23:50").includes("PM에게"), data(1));
  check("[수영] 절반 이상을 전체가 짝수일 때와 홀수일 때로 확인한다", want(2, "10 가운데 4").includes("일어나지 않는다") && want(2, "10 가운데 5").startsWith("다음이 일어난다") && want(2, "9 가운데 4").includes("내려 세지") && want(2, "9 가운데 5").startsWith("다음이 일어난다"), data(2));
  check("[수영] 점검 중에는 받지 않는 예약을 점검 직전, 점검 중, 도중에 시작됨으로 확인한다", of(3).length >= 3 && data(3).includes("점검이 시작되기 직전") && data(3).includes("화면을 연 뒤"), data(3));
  check("[수영] '둘째부터 할인한다'를 첫째, 둘째, 셋째로 확인하고 빈 값 TC는 만들지 않는다", want(4, "첫째").includes("적용되지 않는다") && want(4, "둘째").startsWith("다음이 적용된다") && want(4, "셋째").startsWith("다음이 적용된다") && !data(4).includes("빈 값"), data(4));
  check("[수영] 테스트에 합격하면을 합격, 불합격, 결과 전, 결과 정정으로 확인한다", want(5, "합격함").startsWith("다음이 일어난다") && want(5, "합격하지 못함").includes("일어나지 않는다") && want(5, "아직 없음").includes("기다리는") && want(5, "바로잡음").includes("PM에게"), data(5));
  check("[수영] 대기 순서를 자리 하나, 사양, 자리 둘, 앞사람 취소로 확인한다", want(6, "자리가 하나").includes("1번에게만") && want(6, "받지 않겠다고").includes("2번에게") && want(6, "동시에 둘").includes("둘이 받지") && want(6, "취소한 뒤").includes("당겨진다"), data(6));
  check("[수영] 바뀌면 알린다를 그대로 저장, 되돌림, 관련 없는 사람으로 확인한다", want(7, "다른 것으로").includes("한 번만") && want(7, "다시 저장함").includes("가지 않는다") && want(7, "되돌림").includes("PM에게") && want(7, "관련 없는").includes("가지 않는다"), data(7));
  check("[수영] 절반과 합격 질문을 짧고 바르게 묻는다", ["절반을 셀 때 취소되거나 빠진 것도 전체에 넣는지 정해 주세요.", "레벨 테스트에 합격하지 못하면"].every((w) => project.analysis.questions.some((q) => q.question.startsWith(w))), project.analysis.questions.map((q) => q.question).join(" | "));
  check("[수영] '함께 등록하면'·'우선 등록'에는 잘못 입력했을 때를 묻지 않는다", !project.analysis.questions.some((q) => /REQ-00[24]/.test(q.reqRef ?? "") && q.question.includes("실패 시")), data(4));
  // (수영 점검 끝)
  const browser = await chromium.launch(process.env.WORKER_BROWSER_CHANNEL ? { channel: process.env.WORKER_BROWSER_CHANNEL } : {});
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
    page.on("dialog", (d) => d.accept());
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /③/ }).first().click();
    const row = page.getByRole("group", { name: "고른 TC" });
    for (const i of [1, 2, 3]) await page.getByRole("checkbox", { name: /고르기$/ }).nth(i).check();
    await page.getByLabel("고른 TC 우선순위").selectOption("High");
    await page.getByText("3건의 우선순위를 바꿨습니다").waitFor();
    check("[수영] 여러 건의 우선순위를 바꾼 뒤에도 고른 것이 남아 바로 검수할 수 있다", (await row.innerText()).includes("3건 고름"));
    await row.getByRole("button", { name: "검수 완료" }).click();
    await row.waitFor({ state: "detached" });
    await page.getByLabel("TC 검색").fill("REQ-003");
    await page.getByRole("button", { name: "+ TC 추가" }).click();
    const drawer = page.getByRole("dialog");
    await drawer.waitFor();
    check("[수영] 요구사항 하나만 찾아 놓고 TC를 추가하면 그 요구사항으로 시작한다", (await drawer.innerText()).includes("기획서 REQ-003"));
    await drawer.getByRole("button", { name: "검수 완료", exact: true }).click();
    const note = await page.locator(".toast").boundingBox();
    const foot = await drawer.locator(".drawer-foot").boundingBox();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    check("[수영] 안내 문구가 편집 창의 저장·검수 버튼을 가리지 않는다", note.y + note.height <= foot.y, `안내 ${Math.round(note.y + note.height)} / 버튼 ${Math.round(foot.y)}`);
    // (수영 화면 끝)
  } finally {
    await browser.close();
  }
}

async function reading() {
  // ── 어린이 용돈 카드: 조건 문장을 거꾸로 읽지 않는지 ──
  const p = await create({ name: "용돈 시험", domain: "custom", domainName: "용돈 카드", platforms: ["Android"], targetUrl: "", spec: "# 용돈\n1. 밤 10시부터 다음 날 오전 7시까지는 결제할 수 없다.\n2. 한 번에 1만원을 초과하는 결제는 부모가 승인한다.\n3. 10MB를 초과하는 파일은 올릴 수 없다.\n4. 만 7세부터 만 18세까지 만들 수 있다.\n5. 잔액이 5천원보다 적으면 부모에게 알린다.\n6. 파일은 10MB보다 작아야 한다.\n7. 점수가 60점이 안 되면 다시 본다.\n8. 한 달에 두 번까지만 환불할 수 있다.\n9. 하루 사용 한도는 3만원이다.\n10. 영하 10도 아래로 내려가면 경고한다.\n11. 저금 목표를 100% 채우면 배지를 준다.\n12. 1분 넘게 응답이 없으면 연결을 끊는다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-${String(n).padStart(3, "0")}`);
  const yes = (t) => !/해당하지 않|벗어나 허용|일어나지 않/.test(t.expected);
  /** 값마다 조건에 드는지: "9명x 10명o" */
  const data = (n) => of(n).map((t) => t.testData + (yes(t) ? "o" : "x")).join(" ");
  check("[읽기] 막힌 시간을 허용하는 시간으로 뒤집지 않는다", data(1) === "21:59x 22:00o 22:01o 06:59o 07:00o 07:01x" && of(1).every((t) => !t.expected.startsWith("허용")), data(1));
  check("[읽기] '초과하는 결제는 승인한다'에서 작은 금액을 막지 않는다", data(2) === "9,999원x 10,000원x 10,001원o" && of(2)[0].expected.includes("해당하지 않아") && !project.analysis.questions.some((q) => q.reqRef === "REQ-002"), data(2));
  check("[읽기] '초과하는 파일은 올릴 수 없다'에서 큰 파일이 막힌다", data(3) === "9MBx 10MBx 11MBo" && of(3)[2].expected.includes("올릴 수 없다") && !of(3)[2].expected.startsWith("허용"), data(3));
  check("[읽기] '만 7세부터 만 18세까지'의 아래쪽도 확인한다", data(4) === "6세x 7세o 8세o 17세o 18세o 19세x", data(4));
  check("[읽기] '5천원보다 적으면'과 '10MB보다 작아야'의 숫자를 읽는다", data(5) === "4,999원o 5,000원x 5,001원x" && data(6) === "9MBo 10MBx 11MBx", data(5));
  check("[읽기] '60점이 안 되면'과 '영하 10도 아래로 내려가면'을 읽는다", data(7) === "59점o 60점x 61점x" && data(10) === "-11도o -10도x -9도x", data(7) + " / " + data(10));
  check("[읽기] '두 번까지'처럼 말로 쓴 수를 읽는다", data(8).startsWith("1번o 2번o 3번x"), data(8));
  check("[읽기] '한도는 3만원이다'와 '100% 채우면'을 읽는다", data(9) === "29,999원o 30,000원o 30,001원x" && data(11) === "99%x 100%o", data(9) + " / " + data(11));
  check("[읽기] 1분의 앞뒤를 0분이 아니라 59초와 61초로 확인한다", data(12) === "59초x 60초x 61초o", data(12));
  // (읽기 점검 끝)
  const p2 = await create({ name: "말투 시험", domain: "custom", domainName: "여러 말투", platforms: ["Android"], targetUrl: "", spec: "# 말투\n1. 새벽 1시부터 5시까지 점검하며 그동안은 접속할 수 없다.\n2. 미성년자는 밤 10시 이후 이용할 수 없다.\n3. 한 번에 두 개 이상 고를 수 없다.\n4. 5만원 이상 결제할 때는 서명해야 한다.\n5. 2주 이상 쉬면 회원 자격이 멈춘다.\n6. 12개월 이하 아기는 무료다.\n7. 무게가 20kg을 넘는 짐은 추가 요금을 낸다.\n8. 하루 8시간을 넘겨 일할 수 없다.\n9. 사진은 많아야 10장이다.\n10. 적어도 3명이 투표해야 한다.\n11. 온도가 18도와 26도 사이일 때만 작동한다.\n12. 이틀 연속 결석하면 보호자에게 알린다.\n13. 반경 2km를 벗어나면 배달하지 않는다.\n14. 1인당 2매로 제한한다.\n15. 10명 이상 모이지 않으면 열 수 없다." });
  const tcs2 = (await pipeline(p2)).project.tcs;
  const more = (n) => tcs2.filter((t) => t.reqId === `REQ-${String(n).padStart(3, "0")}`).map((t) => t.testData + (yes(t) ? "o" : "x")).join(" ");
  check("[읽기] '이후 이용할 수 없다', '두 개 이상 고를 수 없다'를 허용으로 뒤집지 않는다", more(1) === "00:59x 01:00o 01:01o 04:59o 05:00o 05:01x" && more(2) === "21:59x 22:00o 22:01o" && more(3) === "1개x 2개o 3개o" && !tcs2.some((t) => /^REQ-00[123]$/.test(t.reqId) && t.expected.startsWith("허용")), [1,2,3].map(more).join(" / "));
  check("[읽기] '결제할 때는', '쉬면', '아기는 무료다'를 막는 조건으로 읽지 않는다", more(4) === "49,999원x 50,000원o 50,001원o" && more(5) === "1주x 2주o 3주o" && more(6) === "11개월o 12개월o 13개월x" && !tcs2.some((t) => /^REQ-00[456]$/.test(t.reqId) && t.expected.includes("허용되지 않고")), [4,5,6].map(more).join(" / "));
  check("[읽기] '넘는 짐은', '벗어나면', '넘겨 일할 수 없다'를 읽는다", more(7).startsWith("19kgx 20kgx 21kgo") && more(13) === "1kmx 2kmx 3kmo" && more(8) === "7시간x 8시간x 9시간o", [7,13,8].map(more).join(" / "));
  check("[읽기] '많아야 10장', '적어도 3명', '2매로 제한'을 읽는다", more(9) === "9장o 10장o 11장x" && more(10) === "2명x 3명o 4명o" && more(14) === "1매o 2매o 3매x", [9,10,14].map(more).join(" / "));
  check("[읽기] '18도와 26도 사이일 때만'을 읽는다", more(11) === "17도x 18도o 19도o 25도o 26도o 27도x", [11].map(more).join(" / "));
  check("[읽기] '이틀 연속'을 이틀째로 읽는다", more(12) === "1일x 2일o", [12].map(more).join(" / "));
  check("[읽기] '10명 이상 모이지 않으면 열 수 없다'에서 9명일 때 막힌다", more(15) === "9명o 10명x 11명x", [15].map(more).join(" / "));
  const p3 = await create({ name: "막는 문장", domain: "custom", domainName: "막는 문장", platforms: ["Android"], targetUrl: "", spec: "# 막기\n1. 하루 8시간을 넘겨 일할 수 없다.\n2. 하루 3회까지 할 수 있고 더는 할 수 없다.\n3. 한 차에 최대 4명 넘게 탈 수 없다.\n4. 4명 넘게 탈 수 없다.\n5. 5개까지 담을 수 있다." });
  const tcs3 = (await pipeline(p3)).project.tcs;
  /** 값마다 되는지 막히는지 */
  const can = (n) => tcs3.filter((t) => t.reqId === `REQ-00${n}`).map((t) => t.testData + (/^허용된다|제한을 받지 않는다/.test(t.expected) ? "된다" : /^조건에 해당한다.*수 없|허용되지 않고|벗어나 다음과 같이 동작한다.*수 없/.test(t.expected) ? "막힌다" : "?")).join(" ");
  const cans = [1, 2, 3, 4, 5].map(can);
  check("[읽기] 막는 문장에서 되는 값과 막히는 값이 뒤바뀌지 않는다", cans[0] === "7시간된다 8시간된다 9시간막힌다" && cans[1].startsWith("2회된다 3회된다 4회막힌다") && cans[2] === "3명된다 4명된다 5명막힌다" && cans[3] === cans[2] && cans[4] === "4개된다 5개된다 6개막힌다", cans.join(" / "));
  const asks = (await p2.get()).project.analysis.questions.filter((q) => /^REQ-0(04|05|06|07|13)$/.test(q.reqRef ?? "") && q.question.includes("벗어나면(예"));
  check("[읽기] 벗어나면 평소대로인 조건은 PM에게 묻지 않는다", !asks.length, asks.map((q) => q.reqRef).join());
  // (읽기 2차 끝)
}

async function watch() {
  // ── 스마트워치와 과제 파일 옮기기 ──
  const p = await create({ name: "워치 시험", domain: "custom", domainName: "건강 기록", platforms: ["기기"], targetUrl: "", spec: "# 건강 기록\n1. 10분 동안 쉬고 있으면 알린다.\n2. 시계를 차지 않은 동안에는 걸음 수를 세지 않는다.\n3. 휴대폰과 연결이 끊겨도 기록은 시계에 남는다.\n4. 자정에 걸음 수가 0으로 초기화된다.\n5. 넘어지면 60초 뒤 보호자에게 연락한다.\n6. 물 마신 양을 200mL씩 더할 수 있다.\n7. 잠든 시간과 깬 시간을 자동으로 기록한다.\n8. 30일 동안 무료로 쓸 수 있다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  check("[워치] '10분 동안 쉬고 있으면'은 10분을 채워야 일어난다", want(1, "9분").includes("일어나지 않는다") && want(1, "10분").startsWith("조건에 해당") && want(1, "11분").startsWith("조건에 해당"), of(1).map((t) => `${t.testData} ${t.expected.slice(0, 8)}`).join(" / "));
  const file = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=project-json`)).json();
  const bring = () => api("/api/projects", { file });
  const [one, two] = [await bring(), await bring()];
  for (const x of [one, two]) await fetch(`${HUB}/api/projects/${x.id}`, { method: "DELETE" });
  check("[과제 파일] 같은 이름의 과제가 있으면 가져온 과제를 구분할 수 있다", one.name === "워치 시험 (가져옴)" && two.name === "워치 시험 (가져옴 2)", `${one.name} / ${two.name}`);
  check("[워치] 차지 않은 동안을 흔듦, 느슨함, 충전 중으로 확인", want(2, "흔듦").includes("늘지") && want(2, "다시 참").includes("이어서") && want(2, "느슨하게 참").includes("PM에게") && want(2, "충전기").includes("걸음 수가"), data(2));
  check("[워치] 연결이 끊긴 기록을 다시 이어짐, 옮기다 또 끊김, 꺼짐으로 확인", want(3, "다시 연결됨").includes("두 번") && want(3, "도중").includes("빠진 것") && want(3, "꺼졌다").includes("남아 있다"), data(3));
  check("[워치] 자정 초기화를 화면을 켠 채, 어제 기록, 걸쳐 움직임으로 확인", want(4, "화면을 켠 채").includes("0이 된다") && want(4, "어제 기록").includes("남아 있다") && want(4, "걸쳐").includes("나뉜다"), data(4));
  check("[워치] 넘어짐 연락을 괜찮다고 누름, 59초, 잘못 앎, 연락할 길이 없음으로 확인", want(5, "60초가 되기 전에").includes("가지 않는다") && want(5, "59초").includes("아직") && want(5, "손뼉").includes("취소할") && want(5, "인터넷이 없음").includes("PM에게"), data(5));
  check("[워치] 물 200mL씩을 빠르게 여러 번, 되돌림, 다른 양으로 확인", want(6, "다섯 번").includes("1000mL") && want(6, "되돌림").includes("0보다") && want(6, "200mL가 아닌").includes("PM에게"), data(6));
  check("[워치] 잠 기록을 자정을 넘긴 잠, 누워만 있음, 도중에 깸으로 확인", want(7, "23시에").includes("8시간") && want(7, "누워서").includes("세지 않는다") && want(7, "새벽 3시").includes("끊기지"), data(7));
  // (워치 점검 끝)
}

async function plant() {
  // ── 공장 설비와 첫 화면 과제 목록 ──
  const p = await create({ name: "설비 시험", domain: "custom", domainName: "공장 설비", platforms: ["PC앱"], targetUrl: "", spec: "# 설비\n1. 온도가 80도를 넘으면 경보를 울린다.\n2. 경보는 담당자가 확인을 눌러야 꺼진다.\n3. 설비를 정지하려면 두 사람이 승인해야 한다.\n4. 같은 경보가 1분 안에 반복되면 하나로 묶는다.\n5. 점검 중인 설비는 경보를 울리지 않는다.\n6. 하루 생산량을 자정에 집계한다.\n7. 불량률이 3%를 넘으면 라인을 멈춘다.\n8. 비상 정지 버튼은 어느 화면에서나 보인다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  check("[설비] 스스로 멈추거나 묶는 조건에 벗어나면 어떤 문구가 나오는지 묻지 않는다", !project.analysis.questions.some((q) => q.question.includes("조건을 벗어나면")), project.analysis.questions.map((q) => q.reqRef).join());
  check("[설비] 경보 끄기를 누르지 않음, 원인이 사라짐, 다른 사람으로 확인", want(2, "누르지 않고").includes("꺼지지 않는다") && want(2, "원인이 사라짐").includes("PM에게") && want(2, "담당자가 아닌").startsWith("꺼지지 않고"), data(2));
  check("[설비] 두 사람 승인을 한 명 모자람, 같은 사람, 요청한 사람으로 확인", want(3, "모자라게").startsWith("정지되지 않고") && want(3, "여러 번").includes("한 명으로") && want(3, "스스로").includes("PM에게"), data(3));
  check("[설비] 반복 경보 묶기를 59초, 61초, 다른 곳, 끈 뒤로 확인", want(4, "59초 뒤").includes("묶이고") && want(4, "61초 뒤").includes("새로 나온다") && want(4, "30초마다").includes("PM에게") && want(4, "다른 곳").includes("묶이지"), data(4));
  check("[설비] 점검 중 경보를 다른 설비, 끝난 뒤에도 그대로, 끝내는 것을 잊음으로 확인", want(5, "중이 아닌").includes("나온다") && want(5, "점검을 끝냄").includes("바로") && want(5, "하루가 지남").includes("아직 점검 중"), data(5));
  check("[설비] 하루 집계를 자정 앞뒤, 꺼져 있었음, 늦게 들어옴으로 확인", want(6, "23:59:59").startsWith("그날") && want(6, "00:00:00").startsWith("다음 날") && want(6, "꺼져 있다가").includes("빠지지") && want(6, "00:10").includes("PM에게"), data(6));
  check("[설비] 늘 보이는 버튼을 창이 떠 있음, 끝까지 내림, 오류 화면에서 확인", want(8, "안내 창").includes("가려지지") && want(8, "끝까지 내림").includes("사라지지") && want(8, "실패한 화면").includes("눌린다"), data(8));
  // (설비 점검 끝)
  for (let i = 1; i <= 6; i++) await create({ name: `설비 목록 ${i}`, domain: "custom", domainName: "", platforms: ["Web"], targetUrl: "", spec: `# 목록\n1. 이름은 ${i + 4}자까지 쓴다.` });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(HUB, { waitUntil: "networkidle" });
    const rows = page.locator("tbody tr");
    await page.getByLabel("과제 검색").fill("두 사람이 승인");
    const seen = await rows.filter({ hasText: "설비 시험" }).getByText("기획서: 설비를 정지하려면 두 사람이 승인해야 한다.").waitFor({ timeout: 5000 }).then(() => true, () => false);
    const only = await rows.count();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await page.getByLabel("과제 검색").fill("없는말zq");
    const none = await page.getByText("맞는 과제가 없습니다").waitFor({ timeout: 5000 }).then(() => true, () => false);
    check("[첫 화면] 이름이 기억나지 않아도 기획서에 쓴 문장으로 과제를 찾는다", seen && only === 1 && none, `${only}개`);
    await page.getByLabel("과제 검색").fill("");
    const top = async (l) => (await l.boundingBox()).y;
    const [list, sample] = [await top(page.getByRole("heading", { name: "과제 목록" })), await top(page.getByRole("heading", { name: "샘플로 바로 시연" }))];
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    check("[첫 화면] 과제가 쌓이면 목록을 샘플보다 먼저 보여 준다", list < sample && list < 450, `${Math.round(list)} / ${Math.round(sample)}`);
    // (설비 화면 끝)
  } finally {
    await browser.close();
  }
}

async function trip() {
  // ── 여행 일정: 팀에 보내는 결과 리포트 ──
  const p = await create({ name: "여행 시험", domain: "custom", domainName: "여행 일정", platforms: ["Android"], targetUrl: "", spec: "# 여행\n1. 일정을 함께 여행하는 사람과 공유할 수 있다.\n2. 경비를 사람 수로 나누어 정산한다.\n3. 여러 통화로 적은 경비를 원화로 합쳐 보여 준다.\n4. 인터넷이 없어도 저장한 일정을 볼 수 있다.\n5. 항공편이 지연되면 뒤의 일정을 뒤로 미룬다.\n6. 여권 만료일이 6개월 미만이면 경고한다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const manual = await p.act("startManualRun", { tcIds: project.tcs.map((t) => t.id) });
  const runId = manual.project.runs[0].id;
  const last = of(6).at(-1).id;
  const risky = of(2).at(-1).id;
  await p.act("recordManual", { runId, tcId: project.tcs[0].id, status: "PASS" });
  await p.act("recordManual", { runId, tcId: risky, status: "FAIL", message: "합계가 맞지 않음" });
  await p.act("recordManual", { runId, tcId: last, status: "FAIL", message: "경고가 나옴" });
  const report = async () => (await fetch(`${HUB}/api/projects/${p.id}/export?type=report-html&runId=${runId}`)).text();
  const html = await report();
  // (여행 리포트)
  check("[리포트] 위험이 높은 요구사항의 실패를 맨 위에서 알리고, 리스크를 말로 적는다", html.includes("위험이 높은 요구사항 1건이 실패했습니다: REQ-002") && html.includes("<td>높음</td>") && !html.includes("<td>R1</td>"));
  const table = html.slice(html.indexOf("전체 TC</h2>"));
  const order = [...table.matchAll(/<tr><td>(?:<a[^>]*>)?(TC-\d+)/g)].map((m) => m[1]);
  check("[리포트] 실패한 TC를 맨 위에, 통과한 TC를 맨 아래에 둔다", order.slice(0, 2).sort().join() === [risky, last].sort().join() && order.at(-1) === project.tcs[0].id && order.length === project.tcs.length, order.join());
  await p.act("finishManualRun", { runId });
  const ended = await report();
  check("[리포트] 끝나지 않은 실행이면 어디까지 기록한 결과인지 알려 준다", html.includes("아직 진행 중인 실행입니다") && html.includes("가운데 3건까지") && !ended.includes("아직 진행 중"));
  check("[여행] 경고하는 조건에 벗어나면 어떤 문구가 나오는지 묻지 않는다", of(6).length === 3 && !project.analysis.questions.some((q) => q.reqRef === "REQ-006"), project.analysis.questions.map((q) => q.reqRef).join());
  check("[여행] 일정 공유를 받지 않은 사람, 함께 고침, 그만 공유로 확인", want(1, "받지 않은 사람").includes("나오지 않는다") && want(1, "동시에").includes("사라지지") && want(1, "뺌").includes("더는"), data(1));
  check("[여행] 경비 나누기를 나누어떨어지지 않음, 빠진 사람, 나중에 바뀜으로 확인", want(2, "10,000원을 3명").includes("1원이") && want(2, "쓰지 않은").includes("PM에게") && want(2, "정산을 마친 뒤").includes("다시 계산"), data(2));
  check("[여행] 여러 통화를 섞임, 소수가 없는 돈, 환율이 바뀜으로 확인", want(3, "엔, 유로").includes("더한") && want(3, "10.55유로").includes("소수점") && want(3, "환율이 바뀜").includes("PM에게"), data(3));
  check("[여행] 인터넷 없이 보기를 저장하지 않은 것, 앱을 새로 켬, 다시 이어짐으로 확인", want(4, "저장하지 않은").includes("있어야") && want(4, "껐다 켬").includes("로그인") && want(4, "다시 이어짐").includes("최신"), data(4));
  check("[여행] 뒤 일정 미루기를 앞의 것, 하루를 넘김, 다시 제시간으로 확인", want(5, "그 앞의").includes("바뀌지") && want(5, "자정").includes("다음 날로") && want(5, "원래대로").includes("PM에게"), data(5));
  // (여행 점검 끝)
}

async function study() {
  // ── 스터디카페: 기획서를 고친 뒤 ──
  const server = http.createServer((_, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(`<title>스터디</title><button id="k">자리 비움</button><button id="x">연장</button><p id="m"></p><script>k.onclick=()=>m.textContent="30분 안에 돌아와 주세요";x.onclick=()=>m.textContent="연장했습니다"</script>`);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const spec = "# 스터디카페\n1. 자리 비움을 누르면 \"20분 안에 돌아와 주세요\"가 나온다.\n2. 연장을 누르면 \"연장했습니다\"가 나온다.\n3. 이용 시간이 10분 남으면 알림을 보낸다.\n4. 다음 예약이 있으면 연장할 수 없다.\n5. 남은 좌석을 실시간으로 보여 준다.\n6. 입구에서 QR 코드를 찍으면 문이 열린다.\n7. 음료를 제외한 음식은 먹을 수 없다.\n8. 비밀번호를 짧게 적고 저장을 누르면 \"8자 이상 적어 주세요\"가 나온다.";
    const p = await create({ name: "스터디 시험", domain: "custom", domainName: "스터디카페", spec, targetUrl: `http://127.0.0.1:${server.address().port}/` });
    const { project } = await pipeline(p);
    const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
    const data = (n) => of(n).map((t) => t.testData).join(" / ");
    const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
    check("[스터디] 눌러서 나오는 문구 속 숫자는 조건으로 읽지 않고, 입력 길이를 알려 주는 문구는 읽는다", of(1).length === 1 && of(1)[0].expected.includes("20분 안에") && data(8).includes("7자"), `${data(1)} | ${data(8)}`);
      check("[스터디] 남은 시간 알림을 11분, 처음부터 짧음, 먼저 끝냄으로 확인", want(3, "11분").includes("아직") && want(3, "처음부터").includes("PM에게") && want(3, "끝냄").includes("오지 않는다"), data(3));
    check("[스터디] 다음 예약을 바로 뒤, 사이가 빔, 그 사이에 생김, 취소로 확인", want(4, "끝나자마자").includes("막히고") && want(4, "1시간 뒤").includes("PM에게") && want(4, "다른 사람이 예약을").includes("빠지지") && want(4, "예약이 취소됨").includes("바뀐다"), data(4));
    check("[스터디] 실시간 좌석을 줄어듦, 마지막 하나, 인터넷 끊김, 돌아옴으로 확인", want(5, "가져감").includes("줄어든다") && want(5, "동시에").includes("한 사람만") && want(5, "끊김").includes("오래된"), data(5));
    check("[스터디] QR 출입을 이용 끝남, 둘이 함께, 나갈 때로 확인", want(6, "이용 시간이 끝난").includes("열리지 않고") && want(6, "두 사람이").includes("PM에게") && want(6, "나가면서").includes("나가지 못하는"), data(6));
    check("[스터디] 빼고는 안 되는 것을 되는 것, 안 되는 것, 헷갈리는 것으로 확인", of(7).length === 4 && of(7)[0].testData === "음료" && of(7)[0].expected.startsWith("막히지 않는다") && want(7, "음료가 아닌").startsWith("막히고"), data(7));
  // (스터디 점검 끝)
    await p.act("scanScreen", { path: "/" });
    await wait(p, (x) => x.scan.status !== "queued" && x.scan.status !== "running");
    await p.act("fillActions", { tcIds: project.tcs.map((t) => t.id) });
    const old = (await p.get()).project.tcs.filter((t) => t.actions.length).map((t) => t.reqId).join();
    await p.act("reviseSpec", { spec: spec.replace("20분 안에", "30분 안에"), policy: "" });
    await p.act("design");
    await p.act("generateTcs", { force: true });
    const now = (await p.get()).project;
    const ready = now.tcs.filter((t) => t.actions.length);
    check("[기획서 수정] 문장으로 채운 실행 액션은 새 문구에 맞춰 다시 채우고, 옛 TC를 보관하지 않는다", old === "REQ-001,REQ-002" && ready.length === 2 && ready[0].actions.at(-1).target.includes("30분 안에") && now.carrySummary.parked === 0 && now.carrySummary.refilled === 1, JSON.stringify(now.carrySummary));
    await p.act("startRun", { tcIds: ready.map((t) => t.id) });
    const run = (await wait(p, (x) => x.runs[0]?.status === "done" || x.runs[0]?.status === "error")).runs[0];
    check("[기획서 수정] 다시 채운 액션이 그대로 실행된다", run.results.map((r) => r.status).join() === "PASS,PASS", run.results.map((r) => r.status).join());
  } finally {
    server.close();
  }
}

async function flowers() {
  // ── 꽃 배달 ──
  const p = await create({ name: "꽃 시험", domain: "custom", domainName: "꽃 배달", platforms: ["Android"], targetUrl: "", spec: "# 꽃 배달\n1. 오후 2시 이전 주문은 당일 배송한다.\n2. 기념일을 등록하면 7일 전에 알려 준다.\n3. 받는 사람이 없으면 문 앞에 두고 사진을 보낸다.\n4. 보내는 사람 이름을 숨길 수 있다.\n5. 품절된 꽃은 비슷한 꽃으로 바꿔 보낸다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  check("[꽃] 마감 뒤 주문은 막는 것이 아니라 다음 날로 넘긴다", want(1, "13:59에 주문").startsWith("그날 배송한다") && want(1, "14:01에 주문").includes("다음 날로") && !of(1).some((t) => t.expected.includes("허용되지 않")), data(1));
  check("[꽃] 기념일 7일 전 알림을 8일 전, 이미 가까움, 다음 해, 지움으로 확인", want(2, "8일 전").includes("아직") && want(2, "6일 뒤인").includes("PM에게") && want(2, "기념일을 지움").includes("오지 않는다"), data(2));
  check("[꽃] 문 앞에 두는 것을 직접 건넴, 사진 못 보냄, 다른 집으로 확인", want(3, "사람이 있음").includes("직접 건넨다") && want(3, "사진을 보내지 못함").includes("다시 이어지면") && want(3, "다른 집").includes("연락할"), data(3));
  check("[꽃] 이름 숨기기를 문자·영수증, 내 화면, 이미 보낸 뒤로 확인", want(4, "영수증").includes("어디에도") && want(4, "내 내역").includes("나에게는") && want(4, "이미 보낸 뒤").includes("PM에게"), data(4));
  check("[꽃] 품절 대체를 더 비쌈, 더 쌈, 바꿀 것도 없음으로 확인", want(5, "더 비쌈").includes("더 받지") && want(5, "더 쌈").includes("차액") && want(5, "비슷한 꽃도").includes("돌려받는"), data(5));
  // (꽃 점검 끝)
}

async function bus() {
  // ── 버스 안내 웹: AI 키 없이 기획서 문장만으로 자동 실행 ──
  const server = http.createServer((_, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(`<title>버스</title><form id="f"><label>정류장 이름 <input name="q"></label><button>찾기</button></form><p id="m"></p><button id="r">새로고침</button><button id="b">길 찾기</button>
<script>const S=["강남역","서울역"];f.onsubmit=(e)=>{e.preventDefault();const q=f.q.value.trim();m.textContent=q.length<2?"두 글자 이상 입력해 주세요":S.some((s)=>s.includes(q))?"":"찾는 정류장이 없습니다"};r.onclick=()=>m.textContent="방금 갱신";b.onclick=()=>m.textContent=""</script>`);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch();
  try {
    const p = await create({ name: "버스 시험", domain: "custom", domainName: "버스 안내", spec: "# 버스 안내\n1. 한 글자만 입력하면 \"두 글자 이상 입력해 주세요\"가 나온다.\n2. 찾는 정류장이 없으면 \"찾는 정류장이 없습니다\"가 나온다.\n3. 새로고침을 누르면 \"방금 갱신됨\"이 나온다.\n4. 로그인한 뒤 찾기를 누르면 \"환영합니다\"가 나온다.\n5. 노선도를 누르면 \"노선 준비 중\"이 나온다.\n6. 정류장 이름을 두 글자 이상 입력하고 찾기를 누르면 목록이 나온다.\n7. 즐겨찾기한 정류장이 맨 위에 나온다.\n8. 막차가 지나면 \"운행 종료\"로 표시한다.\n9. 버스가 우회하면 우회 안내를 띄운다.", targetUrl: `http://127.0.0.1:${server.address().port}/` });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on("dialog", (d) => d.accept());
    const open = async (n) => { await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" }); await page.locator(".step").nth(n).click(); };
    const { project } = await pipeline(p);
    await open(3);
    await page.getByRole("button", { name: "기획서 탭에서 읽어 오기" }).click();
    await page.getByRole("button", { name: "화면에서 읽어 오기" }).waitFor();
    check("[문장 실행] 화면을 읽지 않았으면 어디에서 읽는지 알려 준다", true);
    // (버스 준비 끝)
    await p.act("scanScreen", { path: "/" });
    await wait(p, (x) => x.scan.status !== "queued" && x.scan.status !== "running");
    const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
    const data = (n) => of(n).map((t) => t.testData).join(" / ");
    const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
    await open(3);
    await page.getByText(/자동 실행할 수 있는 TC가 3건/).click();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await page.getByRole("button", { name: "실행 액션 채우기" }).click();
    await page.getByText("TC 3건에 실행 액션을 채웠습니다").waitFor();
    const filled = (await p.get()).project.tcs.filter((t) => t.actions.length);
    check("[문장 실행] 끝까지 읽은 문장에만 액션을 채우고, 모르는 조건·없는 버튼은 두지 않는다", filled.map((t) => t.reqId).join() === "REQ-001,REQ-002,REQ-003", filled.map((t) => `${t.reqId} ${t.actions.length}`).join());
    check("[문장 실행] 1글자·2글자로 나눈 TC에는 그 글자 수를 넣고, 문구가 안 나와야 하는 TC는 채우지 않는다", filled[0].testData === "1글자" && filled[0].actions.find((a) => a.type === "fill").value === "가" && of(1).filter((t) => t.expected.includes("문구 없이")).every((t) => !t.actions.length), filled.map((t) => t.testData).join(" / "));
    await open(4);
    const offer = await page.getByRole("button", { name: /Web TC \d+건 자동 실행/ }).innerText();
    check("[문장 실행] 키가 없으면 실행할 수 있는 TC만 돌린다", offer.includes("Web TC 3건"), offer);
    // (버스 화면 끝)
    await p.act("startRun", { tcIds: filled.map((t) => t.id) });
    const run = (await wait(p, (x) => x.runs[0]?.status === "done" || x.runs[0]?.status === "error")).runs[0];
    const got = filled.map((t) => run.results.find((r) => r.tcId === t.id)?.status).join();
    check("[문장 실행] AI 키 없이 실제로 실행해 맞는 것은 통과, 문구가 다른 것은 실패로 잡는다", got === "PASS,PASS,FAIL", got);
      check("[버스] 즐겨찾기 맨 위를 여럿, 풀기, 두 번 나옴으로 확인", want(7, "셋을").includes("PM에게") && want(7, "즐겨찾기를 풂").includes("원래 자리") && want(7, "끝까지 내림").includes("또 나오지"), data(7));
    check("[버스] 막차가 지난 때를 자정을 넘김, 첫차 전, 첫차 뒤로 확인", want(8, "1분 전").includes("나오지 않는다") && want(8, "0시 10분").includes("날짜가 바뀌었어도") && want(8, "새벽").includes("PM에게"), data(8));
    check("[버스] 우회 안내를 다른 버스, 들르지 않는 곳, 끝남으로 확인", want(9, "다른 버스").includes("나오지 않는다") && want(9, "들르지 않거나").includes("기다리는 곳") && want(9, "우회가 끝남").includes("사라지고"), data(9));
    check("[버스] 잘못 입력했을 때를 적은 문장에 실패하면 어떻게 되는지 또 묻지 않는다", !project.analysis.questions.some((q) => q.reqRef === "REQ-001" && q.question.includes("실패 시")));
  // (버스 점검 끝)
  } finally {
    await browser.close();
    server.close();
  }
}

async function vacuum() {
  // ── 로봇청소기와 엑셀 내보내기 ──
  const p = await create({ name: "청소기 시험", domain: "custom", domainName: "로봇청소기", platforms: ["Android"], targetUrl: "", spec: "# 로봇청소기\n1. 배터리가 부족하면 충전대로 돌아가 충전한 뒤 이어서 청소한다.\n2. 지도에서 청소하지 않을 구역을 그릴 수 있다.\n3. 예약한 시간에 자동으로 청소를 시작한다.\n4. 먼지통이 가득 차면 알림을 보낸다.\n5. 바퀴가 걸리면 멈추고 도움을 요청한다.\n6. 방마다 흡입력을 다르게 정할 수 있다.\n7. 가족을 초대해 함께 조작할 수 있다.\n8. 필터를 갈 때가 되면 알려 준다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  check("[청소기] 충전하고 이어서 하기를 멈춘 자리, 막힌 길, 충전 안 됨으로 확인", want(1, "절반쯤").includes("멈춘 자리부터") && want(1, "의자로 막음").includes("헤매지") && want(1, "전원을 뽑아").includes("충전되지"), data(1));
  check("[청소기] 지도에 그린 구역을 선 안과 밖, 전체, 충전 자리, 지움으로 확인", want(2, "바로 안쪽").includes("들어가지") && want(2, "지도 전체").includes("시작할 수 없다") && want(2, "구역을 지움").includes("그곳도"), data(2));
  check("[청소기] 예약 시작을 이미 하는 중, 휴대폰 꺼짐, 예약을 바꿈으로 확인", want(3, "끝나지 않았는데").includes("처음부터") && want(3, "휴대폰을 꺼").includes("상관없이") && want(3, "9시로").includes("8시에는"), data(3));
  check("[청소기] 가득 찼을 때를 절반, 비움, 비우지 않음, 빠져 있음으로 확인", want(4, "절반쯤").includes("오지 않는다") && want(4, "비우지 않은").includes("되풀이되지") && want(4, "빼 둔 채").includes("빠져 있다"), data(4));
  check("[청소기] 바퀴가 걸렸을 때를 앱을 안 봄, 풀어 줌, 잠깐, 오래 둠으로 확인", want(5, "화면이 꺼진").includes("휴대폰 알림") && want(5, "1초쯤 걸렸다가").includes("계속한다") && want(5, "30분").includes("모터"), data(5));
  check("[청소기] 방마다 다른 값을 하나만 바꿈, 정하지 않음, 이름을 바꿈으로 확인", want(6, "하나의 흡입력만").includes("그대로다") && want(6, "정하지 않은 방").includes("PM에게") && want(6, "이름을 바꿈").includes("남아 있다"), data(6));
  check("[청소기] 가족 초대를 수락하기 전, 동시에 조작, 내보냄, 두 번 초대로 확인", want(7, "아직 답하지").includes("기다리는 중") && want(7, "1초 안에").includes("같아진다") && want(7, "가족을 내보냄").includes("더 조작할 수 없다"), data(7));
  check("[청소기] 필터를 갈 때를 하루 전, 간 뒤, 표시하지 않음, 미룸으로 확인", want(8, "하루 전").includes("알리지 않는다") && want(8, "했다고 표시함").includes("다시 센다") && want(8, "뒤 표시하지 않음").includes("PM에게"), data(8));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const said = [];
    page.on("dialog", (d) => { said.push(d.message()); d.accept(); });
    const open = async (n) => { await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" }); await page.locator(".step").nth(n).click(); };
    const down = async (name) => { const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name }).click()]); return { name: d.suggestedFilename(), path: await d.path() }; };
    await open(3);
    const got = await down("엑셀 내보내기");
    if (process.env.KEEP) copyFileSync(got.path, `${process.env.KEEP}/tc.xlsx`);
    const put = async (label, buffer) => { const n = said.length; await page.getByLabel(label).setInputFiles({ name: "고친 파일.xlsx", mimeType: "", buffer }); for (let i = 0; i < 50 && said.length === n; i++) await page.waitForTimeout(100); return said.at(-1); };
    const back = await put("엑셀에서 고친 파일", readFileSync(got.path));
    check("[엑셀] 내보낸 엑셀을 그대로 가져오면 달라진 것이 없다", got.name.endsWith("_TC.xlsx") && back === "지금 TC와 달라진 내용이 없습니다.", back);
    const all = await down("산출물 엑셀");
    if (process.env.KEEP) copyFileSync(all.path, `${process.env.KEEP}/all.xlsx`);
    await open(1);
    const none = await put("답변 파일", readFileSync(all.path));
    check("[엑셀] 산출물을 한 파일로 받고, 그 안의 문의표 시트에서 답변을 읽는다", all.name.endsWith("_QA.xlsx") && none.startsWith("새로 반영할 답변이 없습니다"), none);
    const run = (await p.act("startManualRun", {})).project.runs[0];
    await open(4);
    const form = await down("결과 적을 엑셀 받기");
    if (process.env.KEEP) copyFileSync(form.path, `${process.env.KEEP}/run.xlsx`);
    const empty = await put("결과를 적은 파일", readFileSync(form.path));
    const sheet = (rows) => writeXlsx([{ name: "실행 결과", rows: [["TC-ID", "결과", "실제 결과", "기기·버전", "실행 번호"], ...rows.map((r) => [...r, run.id])] }]);
    const [a, b, c] = run.tcIds;
    const wrong = await put("결과를 적은 파일", sheet([[a, "PASS", "", ""], [b, "FAIL", "", ""], [c, "아마도", "", ""]]));
    const kept = (await p.get()).project.runs[0].results.length;
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await put("결과를 적은 파일", sheet([[a, "통과", "", "Galaxy S25"], [b, "fail", "=알림이 두 번 옴", "Galaxy S25"], [c, "", "", ""]]));
    await page.getByText("결과 2건을 넣었습니다").waitFor();
    const done = (await p.get()).project.runs[0].results;
    check("[엑셀] 앱 없이 적어 온 실행 결과를 넣고, 잘못 적은 파일은 통째로 받지 않는다", empty.startsWith("새로 넣을 결과가 없습니다") && wrong.includes(`${b}: FAIL은 실제로`) && wrong.includes("아마도") && kept === 0 && done.length === 2 && done[0].status === "PASS" && done[1].message === "=알림이 두 번 옴" && done[1].device === "Galaxy S25", JSON.stringify({ wrong, kept }));
    // (청소기 화면 끝)
  } finally {
    await browser.close();
  }
  check("[청소기] '구역을 그림'은 한 일로 읽어 절차에 적는다", of(2).every((t) => !t.steps.includes("그림으로 수행")) && of(2).some((t) => t.steps.includes("다음과 같이 한다: 구역을 지도 전체에 그림")));
  // (청소기 점검 끝)
}

async function meeting() {
  // ── 화상회의와 문의표 ──
  const p = await create({ name: "회의 시험", domain: "custom", domainName: "화상회의", platforms: ["Android"], targetUrl: "", spec: "# 화상회의\n1. 주최자가 승인해야 회의에 들어올 수 있다.\n2. 마이크가 꺼진 채 말하면 알려 준다.\n3. 화면 공유는 한 번에 한 사람만 할 수 있다.\n4. 주최자가 나가면 다른 사람에게 주최자를 넘긴다.\n5. 회의를 녹화하면 모두에게 알림이 뜬다.\n6. 인터넷이 끊기면 자동으로 다시 연결한다.\n7. 말하는 사람이 가운데에 크게 보인다.\n8. 할 일을 완료하면 목록 맨 아래로 내려간다.\n9. 할 일을 왼쪽으로 밀면 삭제된다.\n10. 틀린 단어는 오답 노트에 모인다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-0${String(n).padStart(2, "0")}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asks = project.analysis.questions.map((q) => q.question);
  check("[문의 문장] 무엇을 답할지 알 수 있게 묻는다", !asks.some((x) => /(에 따라|방법은|빠지는 때는) 어떻게/.test(x)) && asks.some((x) => x.endsWith("돌아오는지 정해 주세요.")) && asks.some((x) => x.endsWith("방법은 무엇인가요?")) && asks.some((x) => x.endsWith("때는 언제인가요?")), asks.slice(-3).join(" | "));
  check("[회의] 승인을 거절, 기다리는 중, 취소, 다시 들어올 때로 확인", want(1, "거절함").includes("거절됐다는") && want(1, "거절도 하지 않음").includes("기다리는 중") && want(1, "다시 들어옴").includes("PM에게"), data(1));
  check("[회의] 꺼진 마이크로 말할 때를 기침, 주변 소리, 켠 상태, 1분 동안으로 확인", want(2, "3초 동안").includes("꺼진 것을") && want(2, "기침").includes("알리지") && want(2, "1분 동안").includes("쌓이지"), data(2));
  check("[회의] 한 사람만 되는 것을 동시에 누름, 하던 사람이 끊김으로 확인", want(3, "1초 안에").includes("한 사람만") && want(3, "끊김").includes("다른 사람이 시작할") && asks.some((x) => x.includes("막는지 이어받는지 정해 주세요")), data(3));
  check("[회의] 주최자가 나갈 때를 혼자, 돌아옴, 잠깐 끊김, 새 권한으로 확인", want(4, "세 사람이 남음").includes("한 사람만") && want(4, "10초 끊겼다").includes("바로 넘기지") && want(4, "1분 뒤 돌아옴").includes("둘이 되지"), data(4));
  check("[회의] 녹화 알림을 나중에 들어온 사람, 계속 보임, 멈춤으로 확인", want(5, "도중에 들어온").includes("들어오자마자") && want(5, "10분 뒤").includes("남아 있다") && want(5, "멈춤").includes("사라지고"), data(5));
  check("[회의] 다시 연결을 3초, 5분, 데이터로 바뀜, 두 번 들어감으로 확인", want(6, "3초 끊겼다").includes("하던 화면") && want(6, "5분 끊김").includes("직접 다시") && want(6, "참가자 목록").includes("둘로"), data(6));
  check("[회의] 말하는 사람 크게 보기를 번갈아, 기침, 카메라 끔으로 확인", want(7, "번갈아").includes("어지럽게") && want(7, "기침").includes("바뀌지 않는다") && want(7, "카메라를 끈").includes("이름이나"), data(7));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async (x) => { window.copied = x; } }, configurable: true }));
    const open = async () => { await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" }); await page.locator(".step").nth(1).click(); };
    const list = async () => (await p.get()).project.analysis.questions;
    await open();
    await page.getByRole("button", { name: "메신저용으로 복사" }).click();
    await page.getByText("오늘 물어봄").first().waitFor();
    await p.act("addQuestion", { patch: { question: "녹화 파일은 며칠 보관하나요?", priority: "P1", reqRef: "" } });
    await open();
    await page.getByRole("button", { name: "새 문의 1건만 복사" }).click();
    await page.getByRole("button", { name: "새 문의 1건만 복사" }).waitFor({ state: "detached" });
    const only = await page.evaluate(() => window.copied);
    await p.act("analyze");
    check("[보낸 문의] 이미 보낸 것을 표시하고 새 문의만 복사한다. 다시 분석해도 남는다", only.includes("며칠 보관") && only.includes("확인할 것 1건") && (await list()).every((q) => q.sentAt), only.slice(0, 80));
    await open();
    // (회의 화면 끝)
    const [q1, q2, q3] = await list();
    await page.getByRole("button", { name: "답변 붙여넣기" }).click();
    await page.getByLabel(/^PM이 보낸 답/).fill(`안녕하세요!\n${q1.id}. [먼저] ${q1.question}\n→ 안내 문구를 띄웁니다\n10.5초 뒤에 닫힙니다\n3번까지 다시 해 볼 수 있습니다\n2번: 막아 주세요\n${q3.id} 추후 논의\nQ-99 이건 뭔가요`);
    const shown = await page.getByLabel("읽은 답변").innerText();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await page.getByRole("button", { name: "답변 3건 반영" }).click();
    await page.getByText("답변 3건을 반영했습니다").waitFor();
    const got = await list();
    await page.getByText(/^답변 2\/\d+$/).waitFor();
    check("[답변 붙여넣기] 메신저로 온 답을 번호로 나눠 넣고, 모르는 번호와 미정은 가려낸다", got[0].answer === "안내 문구를 띄웁니다\n10.5초 뒤에 닫힙니다\n3번까지 다시 해 볼 수 있습니다" && got[1].answer === "막아 주세요" && got[2].status === "open" && shown.includes("Q-99"), JSON.stringify([got[0].answer, got[1].answer, got[2].status]));
  } finally {
    await browser.close();
  }
  // (회의 점검 끝)
}

async function words() {
  // ── 단어장과 결함 정리 ──
  const p = await create({ name: "단어장 시험", domain: "custom", domainName: "단어장", platforms: ["Android"], targetUrl: "", spec: "# 단어장\n1. 외운 단어는 1일, 3일, 7일 뒤에 다시 나온다.\n2. 틀린 단어는 오답 노트에 모인다.\n3. 이미 있는 단어를 추가하면 뜻만 합쳐진다.\n4. 시험은 4지선다로 나오고 보기는 매번 섞인다.\n5. 시험을 도중에 나가면 다음에 이어서 풀 수 있다.\n6. 엑셀 파일로 단어를 한꺼번에 올릴 수 있다.\n7. 하루 목표 단어 수를 정할 수 있다.\n8. 철자가 한 글자 틀리면 아깝다고 알려 준다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  check("[단어장] 1일, 3일, 7일 뒤와 그 사이의 날을 나눠 확인", want(1, "7일 뒤").startsWith("외운 단어가 다시") && want(1, "4일 뒤").includes("나오지 않는다") && want(1, "8일 뒤").includes("PM에게"), data(1));
  check("[단어장] 오답 노트에 모이는 것을 되풀이, 비었을 때, 원래 것을 지울 때로 확인", want(2, "세 번 되풀이").includes("한 건만") && want(2, "하나도 없을 때").includes("비어 있다") && want(2, "지운 뒤").includes("PM에게"), data(2));
  check("[단어장] 있는 단어를 다시 추가할 때를 똑같은 뜻, 다른 뜻, 쌓인 기록으로 확인", want(3, "똑같은 단어").includes("두 번 적히지") && want(3, "다른 같은 단어").includes("남아 있다") && want(3, "오래 써 온").includes("돌아가지 않는다"), data(3));
  check("[단어장] 섞이는 보기를 채점, 겹침, 푸는 도중, 단어가 모자랄 때로 확인", want(4, "첫 번째일 때").includes("채점") && want(4, "나갔다 옴").includes("다시 섞이지") && want(4, "3개뿐").includes("4개 채우지"), data(4));
  check("[단어장] 도중에 나갔다 이어 풀기를 강제로 꺼짐, 처음부터, 끝낸 뒤로 확인", want(5, "절반쯤").includes("답이 남아") && want(5, "강제로").includes("마지막으로 답한") && want(5, "마친 뒤").includes("나오지 않는다"), data(5));
  check("[단어장] 파일로 올리기를 한 줄만 잘못, 두 번, 제목 줄만, 한글·쉼표로 확인", want(6, "한 줄이 비었").includes("몇 번째 줄") && want(6, "다시 올림").includes("두 벌") && want(6, "제목 줄만").includes("들어가지 않는다"), data(6));
  check("[단어장] 하루 목표를 0, 아주 큰 수, 이룬 뒤에 바꿀 때로 확인", want(7, "0으로").includes("PM에게") && want(7, "소수").includes("저장되지") && want(7, "작게 바꿈").includes("이룬 것으로"), data(7));
  check("[단어장] 한 글자 틀림을 바뀜, 빠짐, 두 글자, 다른 낱말로 확인", want(8, "appla").includes("아깝다고") && want(8, "aple").includes("일어난다") && want(8, "appxa").includes("그냥 틀린") && want(8, "bad").includes("PM에게"), data(8));
  // 결함 정리: 실패 4건 → 고친 뒤 다시 확인
  let v = (await p.act("startManualRun", {})).project;
  const put = (tcId, status, message = "") => p.act("recordManual", { runId: v.runs[0].id, tcId, status, message });
  const bad = project.tcs.slice(0, 4).map((t) => t.id);
  for (const id of bad.slice(0, 2)) await put(id, "FAIL", "앱이 꺼짐");
  await put(bad[2], "FAIL", "글자가 겹침");
  await put(bad[3], "FAIL", "목록이 비어 있음");
  await p.act("finishManualRun", { runId: v.runs[0].id });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on("dialog", (d) => d.accept());
    const open = async () => { await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" }); await page.locator(".step").nth(5).click(); };
    const now = async () => (await p.get()).project;
    await open();
    const why = await page.getByLabel("근거").first().innerText();
    check("[결함 정리] 결함에서 기획서 문장을 함께 본다", why.includes("기획서 REQ-00") && why.includes("1일, 3일, 7일"), why);
    const folded = page.locator('.panel', { hasText: '실제 결과가 똑같은 결함 1건' });
    if (await folded.count()) await folded.first().getByRole("button", { name: "펼치기" }).click();
    await page.getByText(/실제 결과가 똑같은 결함이 1건 더/).first().waitFor();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace(".png", "2.png") });
    await page.getByRole("button", { name: "하나로 묶기" }).first().click();
    await page.getByText("하나로 묶었습니다").waitFor();
    const tied = (await now()).defects.filter((d) => d.duplicateOf);
    check("[결함 정리] 실제 결과가 똑같은 결함을 알리고 하나로 묶는다", tied.length === 1 && tied[0].actual === "앱이 꺼짐" && (await page.getByText(/실제 결과가 똑같은/).count()) === 0);
    await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { value: { writeText: async (x) => { window.copied = x; } }, configurable: true }); });
    await page.getByRole("button", { name: "Markdown 복사" }).first().click();
    await page.getByRole("button", { name: "복사했습니다" }).waitFor();
    check("[결함 정리] 복사하면 창을 띄우지 않고 버튼에서 알린다", (await page.evaluate(() => window.copied)).includes("**실제 결과**"));
    // (단어장 화면 끝)
    await open();
    await page.getByRole("button", { name: /열린 결함의 TC \d+건 직접 다시 확인/ }).click();
    await page.getByRole("button", { name: "수동 실행 마무리" }).waitFor();
    v = await now();
    check("[결함 정리] 열린 결함의 TC만 다시 확인하는 실행을 연다", v.runs[0].tcIds.join() === bad.join() && v.runs[0].status === "running", v.runs[0].tcIds.join());
    for (const id of bad.slice(0, 3)) await put(id, "PASS");
    await put(bad[3], "FAIL", "목록이 비어 있음");
    await p.act("finishManualRun", { runId: v.runs[0].id });
    await open();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
    const left = (await now()).defects.filter((d) => d.status === "draft").length;
    await page.getByRole("button", { name: "모두 해결로 닫기" }).click();
    await page.getByText(/건을 해결로 닫았습니다/).waitFor();
    const end = (await now()).defects.filter((d) => d.status === "draft");
    check("[결함 정리] 다시 통과한 결함만 한 번에 닫고, 아직 실패하는 것은 남긴다", end.length === 1 && end[0].tcId === bad[3] && left > 1, `${left} → ${end.length}`);
    // (단어장 재확인 끝)
  } finally {
    await browser.close();
  }
  check("[단어장] 시험 이름에 조사가 겹치지 않는다", data(5).includes("있는 시험을 나갔다가"), data(5));
  // (단어장 점검 끝)
}

async function locker() {
  // ── 무인 사물함과 결과 리포트 ──
  const p = await create({ name: "사물함 시험", domain: "custom", domainName: "사물함", platforms: ["기기"], targetUrl: "", spec: "# 무인 사물함\n1. 처음 4시간은 2,000원이고 이후 1시간마다 500원이 추가된다.\n2. 빈 칸은 초록색, 사용 중인 칸은 회색으로 표시한다.\n3. 결제가 끝나면 문이 자동으로 열린다.\n4. 문을 닫으면 자동으로 잠긴다.\n5. 큰 칸이 모두 차면 큰 칸을 고를 수 없다.\n6. 짐을 찾으면 영수증을 문자로 보낸다.\n7. 비밀번호를 잊으면 휴대폰 인증으로 찾을 수 있다.\n8. 정전이 되어도 문이 잠긴 상태를 유지한다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  check("[사물함] 기본 요금과 추가 요금을 직접 계산해 확인", want(1, "5시간").startsWith("2,500원") && want(1, "7시간").startsWith("3,500원") && want(1, "4시간 1분").includes("PM에게"), data(1));
  check("[사물함] 상태별 색을 보는 도중 바뀔 때와 흑백 화면으로 확인", want(2, "빈 칸").startsWith("초록색") && data(2).includes("사용 중인 칸") && want(2, "켜 둔 채").includes("회색으로") && want(2, "흑백").includes("글자나 그림"), data(2));
  check("[사물함] 결제 뒤 문 열림을 취소, 거절, 직후 끊김, 막힘으로 확인", want(3, "결제 완료").includes("문만 열린다") && want(3, "거절됨").includes("닫혀 있고") && want(3, "끊김").includes("PM에게"), data(3));
  check("[사물함] 닫으면 잠기는 것을 덜 닫힘, 물건이 낌, 바로 당김으로 확인", want(4, "끝까지").startsWith("잠긴다") && want(4, "덜 닫음").includes("표시되지") && want(4, "끈이나").includes("표시되지"), data(4));
  check("[사물함] 모두 찼을 때를 하나 남음, 두 사람이 동시에, 고장 난 칸으로 확인", want(5, "하나 남음").startsWith("고를 수 있다") && want(5, "동시에").includes("한 사람만") && want(5, "고장").includes("고를 수 없다"), data(5));
  check("[사물함] 영수증 문자를 잘못된 번호, 서비스 장애, 개인정보로 확인", want(6, "직후").includes("금액과 날짜") && want(6, "없는 번호").includes("다시 받을") && want(6, "옆 사람").includes("카드 번호"), data(6));
  check("[사물함] 잊은 비밀번호 찾기를 다른 사람, 지난 인증 번호, 옛 비밀번호로 확인", want(7, "등록하지 않은").includes("알려 주지") && want(7, "먼저 온 것").includes("새로 온") && want(7, "옛 비밀번호").includes("통하지"), data(7));
  check("[사물함] '정전이 되어도'를 읽고 다시 돌아올 때까지 확인", of(8).length > 1 && of(8).some((t) => t.testData.includes("정전")), data(8));
  // 결과 리포트: 허브가 없는 사람이 파일 하나로 보는 화면
  let v = (await p.act("startManualRun", {})).project;
  const runId = v.runs[0].id;
  const put = (tcId, status, message) => p.act("recordManual", { runId, tcId, status, message, device: "사물함 K-2" });
  await put("TC-001", "FAIL", "2,500원으로 나옴");
  await put("TC-002", "PASS", "영수증에는 2500으로 표시됨");
  await put("TC-003", "PASS", "");
  const report = async () => (await fetch(`${HUB}/api/projects/${p.id}/export?type=report-html&runId=${runId}`)).text();
  await p.act("finishManualRun", { runId });
  let html = await report();
  check("[리포트] 결함에 사전 조건을 싣는다", /<dt>사전 조건<\/dt><dd>[^<]+<\/dd><dt>재현 절차/.test(html));
  check("[리포트] 통과한 TC에 적은 메모도 싣고, 적지 않은 것은 비워 둔다", html.includes("영수증에는 2500으로 표시됨") && !html.includes("일치함을 확인"));
  check("[리포트] 전체 TC에서 절차와 기대 결과를 펼쳐 볼 수 있다", (html.match(/<details><summary>/g) ?? []).length === project.tcs.length && html.includes("<dt>기대 결과</dt><dd>2,000원이다"));
  const to = html.match(/<a href="#([^"]+)">TC-001<\/a>/)?.[1];
  check("[리포트] 실패한 TC를 누르면 그 결함으로 간다", !!to && html.includes(`<article id="${to}">`), to);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(4).click();
    await page.getByRole("button", { name: "+ 리포트에 실을 말 적기" }).click();
    await page.getByLabel("리포트에 실을 말").fill("요금 <계산>을 고친 뒤 배포하세요.");
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await page.getByText("리포트에 싣는 말").waitFor();
    html = await report();
    check("[리포트] QA가 적은 말을 리포트 맨 위에 싣는다", html.includes('<p class="w">요금 &#60;계산&#62;을 고친 뒤 배포하세요.</p>') && (await page.getByText("요금 <계산>을").isVisible()));
    const small = await browser.newPage({ viewport: { width: 375, height: 800 } });
    await small.setContent(html);
    const over = await small.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    const wide = await small.locator("table.t").last().locator("tr").nth(1).locator("td").nth(1).evaluate((e) => e.getBoundingClientRect().width);
    await small.locator("details").first().evaluate((e) => { e.open = true; });
    if (process.env.SHOT) await small.screenshot({ path: process.env.SHOT, fullPage: true });
    check("[리포트] 휴대폰에서도 옆으로 넘치지 않고 내용이 한 줄을 다 쓴다", over <= 0 && wide > 300, `${over} / ${Math.round(wide)}`);
    // (사물함 화면 끝)
  } finally {
    await browser.close();
  }
  // (리포트 점검 끝)
  check("[사물함] 인증 방법의 이름이 잘리지 않는다", !/인증으(?!로)/.test(data(7)) && data(7).includes("등록한 사람이 휴대폰 인증 /"), data(7));
  // (사물함 점검 끝)
}

async function ebook() {
  // ── 전자책과 수동 실행 ──
  const p = await create({ name: "전자책 시험", domain: "custom", domainName: "전자책", platforms: ["Android"], targetUrl: "", spec: "# 전자책\n1. 글자 크기를 바꾸면 쪽수가 다시 계산된다.\n2. 책을 다시 열면 마지막으로 읽던 쪽이 열린다.\n3. 화면 오른쪽을 누르면 다음 쪽으로 넘어간다.\n4. 다른 기기에서 읽던 위치를 이어서 볼 수 있다.\n5. 대여한 책은 기간이 끝나면 책장에서 사라진다.\n6. 책 전체에서 단어를 검색할 수 있다.\n7. 책을 다 읽으면 별점을 남기라는 창이 뜬다.\n8. 어두운 곳에서는 자동으로 배경이 검은색으로 바뀐다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  check("[전자책] 글자 크기를 바꿀 때를 보던 자리, 가장 크게, 표시해 둔 것으로 확인", want(1, "가운데쯤").includes("보던 문장이") && want(1, "가장 큰").includes("겹치지") && want(1, "책갈피").includes("같은 문장"), data(1));
  check("[전자책] 읽던 쪽을 강제로 끈 뒤, 처음, 앞으로 되돌아간 뒤로 확인", want(2, "강제로 끈").includes("그대로") && want(2, "한 번도").includes("맨 처음") && want(2, "앞쪽으로").includes("멀리 간 곳이 아니다"), data(2));
  check("[전자책] 다음 쪽으로 넘기기를 빠르게 세 번, 마지막 쪽, 링크 위로 확인", want(3, "빠르게 세 번").includes("건너뛰거나") && want(3, "마지막 쪽").includes("PM에게") && want(3, "링크").includes("넘어가지 않는다"), data(3));
  check("[전자책] 다른 기기에서 이어 보기를 인터넷 없이, 둘 다 켜 둠, 다른 계정으로 확인", want(4, "비행기 모드").includes("더 진행한 곳") && want(4, "동시에").includes("PM에게") && want(4, "다른 계정").includes("보이지"), data(4));
  check("[전자책] 대여 기간이 끝날 때를 직전, 직후, 읽는 도중, 시계를 되돌릴 때로 확인", want(5, "1분 전").includes("아직") && want(5, "1분 뒤").includes("사라진다") && want(5, "하루 전으로").includes("쓸 수 없다"), data(5));
  check("[전자책] 본문 검색을 없을 때, 줄이 바뀌는 곳, 기호로 확인", want(6, "한 번도").includes("없다는 것") && want(6, "바뀌는 곳에 걸친").includes("찾는다") && want(6, "%, *").includes("전부 나오거나"), data(6));
  check("[전자책] 다 읽은 뒤 뜨는 창을 이미 답한 사람, 건너뛰어 끝으로, 끝에서 오갈 때로 확인", want(7, "이미 답한").includes("다시 뜨지") && want(7, "건너뛰고").includes("PM에게") && want(7, "세 번 오감").includes("여러 번 뜨지"), data(7));
  check("[전자책] 어두운 곳에서 바뀌는 것을 다시 밝은 곳, 잠깐 가림, 센서 없음으로 확인", want(8, "다시 밝은").includes("원래대로") && want(8, "1초 가렸다").includes("깜빡") && want(8, "센서가 없는").includes("직접 바꿀"), data(8));
  const q1 = project.analysis.questions.find((q) => q.reqRef === "REQ-001");
  await p.act("answerQuestion", { qid: q1.id, answer: "보던 문장을 유지한다" });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    let asked = "";
    page.on("dialog", (d) => { asked = d.message(); d.accept(); });
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(4).click();
    await page.getByRole("button", { name: /수동 실행$/ }).click();
    const results = async () => (await api(`/api/projects/${p.id}`)).project.runs[0].results;
    const head = page.locator(".panel h3").first();
    const basis = await page.getByLabel("근거").innerText();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
    check("[수동 실행] 확인하는 TC의 기획서 문장과 PM 답변을 함께 보여 준다", basis.includes("글자 크기를 바꾸면") && basis.includes("보던 문장을 유지한다"), basis);
    const first = await head.innerText();
    await page.keyboard.press("Alt+2");
    const warned = await page.getByText("무엇이 달랐는지").isVisible();
    await page.keyboard.type("쪽이 처음으로 돌아감");
    await page.keyboard.press("Alt+2");
    await page.waitForFunction((t) => document.querySelector(".panel.col h3")?.innerText !== t, await page.locator(".panel.col h3").innerText());
    await page.keyboard.press("Alt+1");
    await page.waitForFunction(() => document.body.innerText.includes("TC-002 PASS 기록"));
    const got = (await results()).map((r) => `${r.tcId} ${r.status} ${r.message}`).join(" | ");
    check("[수동 실행] Alt+1·2·3으로 기록하고 다음 TC로 간다. 내용 없는 FAIL은 막는다", !!first && warned && got.includes("TC-001 FAIL 쪽이 처음으로 돌아감") && got.includes("TC-002 PASS"), got);
    const inList = () => page.evaluate(() => { const a = document.querySelector(".table-wrap.fit").getBoundingClientRect(), r = document.querySelector("tr[aria-current]").getBoundingClientRect(); return r.top >= a.top && r.bottom <= a.bottom + 1; });
    let kept = true;
    for (let i = 3; i <= 18; i++) {
      await page.keyboard.press("Alt+1");
      await page.waitForFunction((t) => document.body.innerText.includes(t), `TC-0${String(i).padStart(2, "0")} PASS 기록`);
      kept &&= await inList();
    }
    check("[수동 실행] 열여덟 번째까지 기록해도 지금 TC가 목록에 보인다", kept);
    const rows = page.locator(".table-wrap.fit tbody tr");
    const all = await rows.count();
    await page.getByLabel("남은 TC만 보기").check();
    const few = await rows.count();
    check("[수동 실행] 남은 TC만 볼 수 있다", few === all - 18, `${all} → ${few}`);
    await page.getByLabel("남은 TC만 보기").uncheck();
    const box = page.locator(".panel.col textarea");
    await page.getByRole("button", { name: /모두 BLOCKED/ }).click();
    const why = await page.getByText("무엇이 달랐는지").isVisible();
    await box.fill("테스트 서버가 내려감");
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace(".png", "2.png"), fullPage: true });
    await page.getByRole("button", { name: /모두 BLOCKED/ }).click();
    await page.waitForFunction(() => document.body.innerText.includes("남은 TC 0건"));
    const end = await results();
    check("[수동 실행] 남은 TC를 이유 하나로 모두 BLOCKED로 둔다. 이미 적은 결과는 그대로다", why && asked.includes("테스트 서버가 내려감") && end.length === all && end.filter((r) => r.status === "BLOCKED").length === all - 18 && end.find((r) => r.tcId === "TC-001").status === "FAIL", `${end.length}건`);
    // (전자책 화면 끝)
  } finally {
    await browser.close();
  }
  const odd = [2, 3, 7].map(data).join(" / ").match(/을을|를를|으에서|으는 /);
  check("[전자책] 문장에 조사가 겹치지 않는다", !odd && data(2).includes("않은 책을 엶") && data(3).includes("마지막 쪽에서") && data(7).includes("책을 다 읽는 순간"), odd?.[0]);
  // (전자책 점검 끝)
}

async function todo() {
  // ── 할 일과 좁은 창 ──
  const p = await create({ name: "할 일 시험", domain: "custom", domainName: "할 일", platforms: ["Android"], targetUrl: "", spec: "# 할 일\n1. 할 일을 완료하면 목록 맨 아래로 내려간다.\n2. 마감일이 지난 할 일은 빨간색으로 표시한다.\n3. 할 일을 왼쪽으로 밀면 삭제된다.\n4. 삭제한 할 일은 5초 안에 되돌릴 수 있다.\n5. 하위 할 일을 모두 완료하면 상위 할 일도 완료된다.\n6. 할 일을 끌어서 순서를 바꿀 수 있다.\n7. 제목이 비어 있으면 저장하지 않는다.\n8. 다른 사람에게 할 일을 맡기면 그 사람에게 알림이 간다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  check("[할 일] 끝내면 아래로 가는 것을 여럿, 취소, 빠르게 둘 누를 때로 확인", want(1, "가운데 있는").startsWith("맨 아래로") && want(1, "되돌림").includes("남지 않는다") && want(1, "움직이는 도중").includes("엉뚱한"), data(1));
  check("[할 일] 마감이 지난 것을 어제, 오늘, 켜 둔 채 자정, 흑백 화면으로 확인", want(2, "마감일이 어제").startsWith("빨간색으로") && want(2, "마감일이 오늘").startsWith("아직") && want(2, "흑백").includes("글자나 그림"), data(2));
  check("[할 일] 밀어서 지우기를 조금 밀 때, 되돌릴 때, 비스듬히 넘길 때로 확인", want(3, "끝까지 밂").includes("하나에만") && want(3, "조금 밀다가").includes("제자리") && want(3, "비스듬히").includes("목록만"), data(3));
  check("[할 일] 5초 안에 되돌리기를 4초, 6초, 잇달아 둘, 두 번 누를 때로 확인", want(4, "4초 뒤").includes("자리와 내용") && want(4, "6초 뒤").includes("사라져") && want(4, "두 번 누름").includes("늘지 않는다"), data(4));
  check("[할 일] 하위를 모두 끝낼 때를 하나 남음, 취소, 남은 것을 지울 때로 확인", want(5, "둘 완료").includes("아직") && want(5, "하나를 취소").includes("풀린다") && want(5, "삭제").includes("PM에게"), data(5));
  check("[할 일] 끌어서 순서 바꾸기를 화면 밖, 목록 밖, 다시 켠 뒤로 확인", want(6, "50개일 때").includes("따라 내려가") && want(6, "목록 밖에").includes("사라지지 않는다") && want(6, "껐다 켬").includes("그대로"), data(6));
  check("[할 일] 빈 제목을 빈칸만 넣을 때, 한 글자, 있던 제목을 지울 때로 확인", want(7, "빈칸 세 개").includes("똑같이") && want(7, "한 글자").startsWith("저장된다") && want(7, "지우고 다시").includes("원래 제목이"), data(7));
  check("[할 일] 맡겼을 때 알림을 나에게, 바로 바꿀 때, 내용만 고칠 때로 확인", want(8, "나에게").includes("오지 않는다") && want(8, "바로 다른 사람").includes("PM에게") && want(8, "내용만 고침").includes("다시 가지"), data(8));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 800 } });
    page.on("dialog", (d) => d.accept());
    const open = async (n) => { await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" }); await page.locator(".step").nth(n).click(); };
    const seen = (l) => l.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); });
    await open(3);
    await page.locator("[id^=row-]").first().click();
    const done = page.getByRole("button", { name: "검수하고 다음 →" });
    const top = await seen(done);
    const note = page.getByRole("dialog").getByLabel("비고");
    await note.focus();
    const clear = await note.evaluate((e) => e.getBoundingClientRect().bottom <= document.querySelector(".drawer-foot").getBoundingClientRect().top + 1);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    check("[좁은 창] TC를 열면 내리지 않아도 검수 버튼이 보이고, 마지막 칸을 가리지 않는다", top && clear);
    const line = async (sel, n) => new Set((await page.locator(sel).evaluateAll((l, n) => l.slice(0, n).map((e) => Math.round(e.getBoundingClientRect().top)), n))).size;
    const three = await line(".drawer .thirds > label", 3);
    await open(3);
    const four = await line(".stats .stat", 4);
    await page.goto(HUB, { waitUntil: "networkidle" });
    const home = await line(".grid4 .stat", 4);
    check("[좁은 창] 숫자 카드는 두 줄, REQ·유형·우선순위는 한 줄에 놓인다", three === 1 && four === 2 && home === 2, `${three} / ${four} / ${home}줄`);
    const name = page.locator(`a[href="/projects/${p.id}"]`);
    const lines = async (l) => l.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; });
    const named = await lines(name);
    await open(3);
    const kind = await lines(page.locator(`#row-${of(1)[0].id} td`).nth(2));
    check("[좁은 창] 표의 과제 이름과 분류가 한두 글자씩 끊기지 않는다", named === 1 && kind <= 3, `${named}줄 / ${kind}줄`);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(1);
    const ask = project.analysis.questions[0];
    const row = page.locator("tr").filter({ hasText: ask.question });
    const fits = await row.locator("td").evaluateAll((l) => l.every((e) => e.getBoundingClientRect().right <= innerWidth));
    await row.locator("textarea, input").last().scrollIntoViewIfNeeded();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace(".png", "2.png") });
    const answerable = await seen(row.locator("textarea, input").last());
    check("[좁은 창] 문의표에서 옆으로 넘기지 않고 답을 적는다", fits && answerable);
    // (할 일 화면 끝)
  } finally {
    await browser.close();
  }
  const why = project.analysis.questions.find((q) => q.reqRef === "REQ-001")?.reason ?? "없음";
  check("[할 일] 날짜와 상관없는 문의의 이유에 기준일을 말하지 않는다", !why.includes("기준일") && why.includes("이 경우"), why);
  // (할 일 점검 끝)
}

async function translate() {
  // ── 번역과 기획서 등록 ──
  const spec = "# 번역\n1. 입력을 멈추고 1초가 지나면 자동으로 번역한다.\n2. 화살표를 누르면 원문과 번역문의 언어가 서로 바뀐다.\n3. 원문 언어를 자동으로 감지한다.\n4. 언어 파일을 내려받으면 인터넷 없이도 번역할 수 있다.\n5. 복사 버튼을 누르면 번역문이 클립보드에 복사된다.\n6. 스피커를 누르면 번역문을 읽어 준다.\n7. 회사 이름은 번역하지 않고 그대로 둔다.\n8. 높임말로 번역을 켜고 끌 수 있다.";
  const p = await create({ name: "번역 시험", domain: "custom", domainName: "번역", platforms: ["iOS"], targetUrl: "", spec, policy: "- [번역-1] 원문은 서버에 남기지 않는다" });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  check("[번역] 입력을 멈춘 뒤를 이어서 입력할 때와 답이 거꾸로 올 때로 확인", want(1, "0.8초 간격").includes("동안에는 일어나지") && want(1, "1초 기다림").startsWith("한 번만") && want(1, "고쳐 씀").includes("덮지 않는다"), data(1));
  check("[번역] 서로 바꾸기를 두 번, 빠르게 여러 번, 한쪽이 비었을 때로 확인", want(2, "두 번 바꿈").includes("똑같아진다") && want(2, "다섯 번").includes("어긋나지") && want(2, "비었을 때").includes("PM에게"), data(2));
  check("[번역] 언어 감지를 짧은 글, 섞인 글, 직접 고른 뒤로 확인", want(3, "낱말 하나").includes("PM에게") && want(3, "숫자와 기호").includes("직접 고를") && want(3, "직접 고른 뒤").includes("되돌아가지"), data(3));
  check("[번역] 내려받아 쓰기를 받는 도중 끊김, 공간 부족, 지운 뒤로 확인", want(4, "절반쯤").includes("다 받았다고 하지") && want(4, "모자랄 때").includes("필요한 공간") && want(4, "지우고").startsWith("번역할 수 없다"), data(4));
  check("[번역] 복사를 붙여 넣은 글, 여러 줄, 화면 밖 글로 확인", want(5, "메모장에").includes("다르지 않다") && want(5, "이모지").includes("그대로 붙는다") && want(5, "보이지 않는 긴").includes("모두 복사"), data(5));
  check("[번역] 읽어 주기를 다시 누를 때, 내용이 바뀔 때, 화면을 나갈 때로 확인", want(6, "다시 누름").includes("겹치지는") && want(6, "바뀜").includes("계속 읽지") && want(6, "나감").includes("멈춘다"), data(6));
  check("[번역] 그대로 두는 이름을 문장 속, 보통 말과 같을 때, 여러 번 나올 때로 확인", want(7, "문장 가운데").includes("한 글자도") && want(7, "Apple").includes("PM에게") && want(7, "세 번 나오는").includes("모두 그대로"), data(7));
  check("[번역] 켜고 끄기를 앱을 다시 켠 뒤와 빠르게 여러 번 누를 때로 확인", want(8, "완전히 끄고").includes("남아 있다") && want(8, "다섯 번").includes("실제 동작이 같다") && want(8, "끔").includes("적용되지 않는다"), data(8));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.on("dialog", (d) => d.accept());
    await page.goto(`${HUB}/projects/new`, { waitUntil: "networkidle" });
    const box = page.getByLabel(/^기획서 요구사항/);
    await box.fill("번역 앱 v2");
    const none = await page.getByText("요구사항으로 읽을 문장을 찾지 못했습니다").waitFor({ timeout: 5000 }).then(() => true, () => false);
    await box.fill(`${spec}\n\n## 미결 사항\n- 유료 회원의 글자 수를 늘릴지 논의 필요`);
    const heard = page.locator("details").filter({ hasText: "로 읽었습니다" });
    await heard.locator("summary").click();
    const list = await heard.innerText();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
    check("[등록] 등록하기 전에 요구사항을 어떻게 나눠 읽는지 보여 준다", none && (await heard.locator("ol li").count()) === project.design.requirements.length && list.includes("PM 문의로 올릴 내용") && list.includes("늘릴지"), list.split("\n")[0]);
    await page.getByLabel("다른 과제의 정책 가져오기").selectOption(p.id);
    await page.waitForFunction(() => [...document.querySelectorAll("textarea")].some((t) => t.value.includes("[번역-1]")), undefined, { timeout: 5000 }).catch(() => {});
    const got = await page.getByLabel(/^도메인 정책/).inputValue();
    check("[등록] 다른 과제의 정책을 가져온다", got === "- [번역-1] 원문은 서버에 남기지 않는다" && (await box.inputValue()).includes("화살표를"), got);
    await page.getByLabel("과제 이름").fill("번역 시험");
    const warned = await page.getByText("같은 이름의 과제가 이미 있습니다").waitFor({ timeout: 5000 }).then(() => true, () => false);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace(".png", "2.png"), fullPage: true });
    await page.getByRole("button", { name: "그 과제 열기" }).click();
    await page.waitForURL(`**/projects/${p.id}`);
    await page.goBack();
    // 적던 내용은 화면이 뜬 다음에 되살아나므로 기다렸다가 읽는다
    const still = await box.evaluate(async (el) => { for (let i = 0; i < 50 && !el.value; i++) await new Promise((r) => setTimeout(r, 100)); return el.value; });
    check("[등록] 같은 이름의 과제가 있으면 알리고 열어 준다. 적던 내용은 남는다", warned && still.includes("화살표를"));
    // (번역 화면 끝)
  } finally {
    await browser.close();
  }
  // (번역 점검 끝)
}

async function runner() {
  // ── 달리기 기록과 요구사항 추적 ──
  const p = await create({ name: "달리기 시험", domain: "custom", domainName: "운동 기록", platforms: ["iOS"], targetUrl: "", spec: "# 달리기\n1. 종료 버튼은 2초 동안 길게 눌러야 한다.\n2. 100m보다 짧은 기록은 저장하지 않는다.\n3. 심박수가 180을 넘으면 진동으로 경고한다.\n4. 배터리가 5% 남으면 기록을 저장하고 끝낸다.\n5. 페이스는 1km당 분과 초로 표시한다.\n6. 일주일 연속으로 달리면 연속 기록이 7일이 된다.\n7. 1km를 달릴 때마다 음성으로 페이스를 알려 준다.\n8. 시계와 휴대폰에 같은 운동이 있으면 하나만 남긴다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  check("[달리기] 2초 길게 누르기를 거꾸로 읽지 않고 1.5초, 2초, 5초로 확인", want(1, "1.5초 누르고").startsWith("일어나지 않고") && want(1, "2초 누름").startsWith("일어난다") && want(1, "5초 누름").startsWith("한 번만"), data(1));
  check("[달리기] 100m보다 짧은 기록을 99m, 100m, 101m로 확인", want(2, "99m").startsWith("해당한다") && want(2, "100m").startsWith("해당하지") && want(2, "101m").startsWith("해당하지"), data(2));
  check("[달리기] 단위 없는 심박수 180을 179, 180, 181로 확인", want(3, "심박수 180").startsWith("다음이 일어나지") && want(3, "심박수 181").startsWith("다음이 일어난다") && want(3, "오르내림").includes("PM에게"), data(3));
  check("[달리기] 배터리 5%를 6%, 5%, 건너뛴 때, 충전 중으로 확인", want(4, "배터리 6%").startsWith("다음이 일어나지") && want(4, "배터리 5%").startsWith("다음이 한 번") && want(4, "한 번에 떨어짐").includes("지나지 않아도") && want(4, "꽂은 채").includes("충전 중에도"), data(4));
  check("[달리기] 분과 초를 5분 59.6초와 기록이 0일 때로 확인", want(5, "59.6초").startsWith("5분 60초가 아니라") && want(5, "아직 0").includes("NaN") && want(5, "6분 5초").includes("50초로 읽히지"), data(5));
  check("[달리기] 7일 연속을 하루 빠진 때, 하루에 두 번, 자정을 넘긴 때로 확인", want(6, "6일 연속").startsWith("아직") && want(6, "하루 쉰 뒤").includes("연속이 아니므로") && want(6, "두 번 함").startsWith("하루로") && want(6, "23:50에").includes("이틀로"), data(6));
  check("[달리기] 1km마다를 999m, 2km, 멈췄다 이은 때로 확인", want(7, "999m").startsWith("아직") && want(7, "2km").includes("모두 두 번") && want(7, "이어서 1km").includes("버리지 않는다"), data(7));
  check("[달리기] 두 기기에 겹친 운동을 어긋난 때, 늦게 온 때, 지운 때로 확인", want(8, "시작과 끝이").includes("한 번만") && want(8, "30초").includes("PM에게") && want(8, "하루 뒤").includes("하나만") && want(8, "다시 연결").includes("되살아나지"), data(8));
  const mine = [...of(1), ...of(2)].map((t) => t.id);
  const begun = (await p.act("startManualRun", { tcIds: mine })).project.runs[0];
  for (const id of mine) await p.act("recordManual", { runId: begun.id, tcId: id, ...(id === of(1)[1].id ? { status: "FAIL", message: "2초 눌러도 끝나지 않음" } : { status: "PASS" }) });
  await p.act("finishManualRun", { runId: begun.id });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.on("dialog", (d) => d.accept());
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(2).click();
    const line = (id) => page.locator("tr").filter({ has: page.getByLabel(`${id} 범위`) });
    const [bad, good, idle] = await Promise.all(["REQ-001", "REQ-002", "REQ-003"].map((id) => line(id).innerText()));
    check("[추적] 요구사항마다 TC 수와 결과, 결함이 보인다", bad.includes("5건 실패 있음") && bad.includes("결함 1건") && good.includes("3건 모두 통과") && idle.includes("미실행"), [bad, good, idle].map((x) => x.match(/\d건 [가-힣 ]+/)?.[0]).join(" / "));
    const sheet = (await (await fetch(HUB + (await page.getByRole("link", { name: "추적표 CSV" }).getAttribute("href")))).text()).split("\r\n");
    check("[추적] 요구사항 추적표를 CSV로 받는다", sheet.length === 9 && sheet[0].includes("기획서 문장") && sheet[1].includes("진행") && /,5,0,4,1,0,0,실패 있음,/.test(sheet[1]) && sheet[3].includes("미실행"), sheet[1].slice(0, 90));
    const rows = () => page.locator('select[aria-label$=" 범위"]').count();
    await page.getByLabel("요구사항 고르기").selectOption("fail");
    const failing = await rows();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
    await page.getByLabel("요구사항 고르기").selectOption("idle");
    const idling = await rows();
    await page.getByLabel("요구사항 검색").fill("배터리 저장");
    const found = await rows();
    await page.getByLabel("요구사항 검색").fill("없는 말");
    await page.getByRole("button", { name: "전체 보기" }).click();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace(".png", "2.png"), fullPage: true });
    check("[추적] 요구사항을 실패한 것, 미실행, 글자로 거른다", failing === 1 && idling === 6 && found === 1 && (await rows()) === 8, `${failing} / ${idling} / ${found}`);
    // (달리기 화면 끝)
  } finally {
    await browser.close();
  }
  // (달리기 점검 끝)
}

async function webtoon() {
  // ── 웹툰과 첫 화면 ──
  const p = await create({ name: "웹툰 시험 과제", domain: "custom", domainName: "웹툰", platforms: ["iOS"], targetUrl: "", spec: "# 웹툰\n1. 기다리면 무료 작품은 23시간마다 한 회차를 무료로 볼 수 있다.\n2. 대여한 회차는 3일 동안 볼 수 있다.\n3. 이어보기를 누르면 마지막으로 본 곳부터 보여 준다.\n4. 회차를 끝까지 보면 다음 회차로 넘어간다.\n5. 19세 이상 작품은 성인 인증을 해야 볼 수 있다.\n6. 댓글은 좋아요가 많은 순으로 3개를 먼저 보여 준다.\n7. 미리보기 회차는 공개일이 되면 무료로 바뀐다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  check("[웹툰] 23시간마다 무료를 22시간 59분과 쌓이는지로 확인", want(1, "22시간 59분").includes("아직") && want(1, "쓴 지 23시간").includes("다시") && want(1, "46시간").includes("PM에게") && want(1, "시계를").includes("서버 시각"), data(1));
  check("[웹툰] 대여 3일을 끝나기 직전, 직후, 보던 중으로 확인", want(2, "2일 23시간 59분").startsWith("볼 수 있고") && want(2, "3일 1분").startsWith("볼 수 없고") && want(2, "2분 기다림").includes("보던 것까지"), data(2));
  check("[웹툰] 이어보기를 강제 종료, 끝까지 본 뒤, 다른 기기로 확인", want(3, "강제로").includes("처음이 아니라") && want(3, "끝까지 간").includes("다음 것") && want(3, "처음 여는").includes("맨 처음"), data(3));
  check("[웹툰] 다음 회차로 넘어가기를 마지막 회차와 유료 회차로 확인", want(4, "마지막 회차").includes("마지막이라는") && want(4, "유료일 때").includes("돈이 빠지지"), `${data(4)} | ${project.analysis.questions.find((q) => q.reqRef === "REQ-004")?.question}`);
  check("[웹툰] 성인 작품을 인증 전, 생일 전날과 당일, 주소로 바로 연 때로 확인", want(5, "성인 인증 전에").includes("보이지 않는다") && want(5, "하루 전").includes("볼 수 없다") && want(5, "로그아웃").includes("다른 사람이"), data(5));
  check("[웹툰] 좋아요 순 3개를 2개, 4개, 3번째와 4번째가 같을 때로 확인", want(6, "댓글이 2개").includes("빈 자리") && want(6, "댓글이 4개").includes("더 보기") && want(6, "4번째의").includes("새로 고쳐도"), data(6));
  check("[웹툰] 공개일에 무료로 바뀌는 때를 자정 앞뒤, 결제 도중으로 확인", want(7, "전날 23:59에").includes("돈이 빠지지") && want(7, "공개일 00:00").includes("내지 않아도") && want(7, "하루 전에 산").includes("산 기록"), data(7));
  const tcIds = project.tcs.slice(0, 3).map((t) => t.id);
  const begun = (await p.act("startManualRun", { tcIds })).project.runs[0];
  await p.act("recordManual", { runId: begun.id, tcId: tcIds[0], status: "PASS" });
  await p.act("recordManual", { runId: begun.id, tcId: tcIds[1], status: "FAIL", message: "다른 회차가 열림" });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.on("dialog", (d) => d.accept());
    const row = () => page.locator("tr").filter({ has: page.locator(`a[href="/projects/${p.id}"]`) });
    await page.goto(HUB, { waitUntil: "networkidle" });
    const going = await row().innerText();
    await p.act("finishManualRun", { runId: begun.id });
    await page.goto(HUB, { waitUntil: "networkidle" });
    const ended = await row().innerText();
    check("[첫 화면] 마지막 실행이 어디까지 됐고 어떻게 끝났는지 보인다", going.includes("수동 2/3") && ended.includes("통과 1") && ended.includes("실패 1"), `${going.match(/수동 [^\s]+/)?.[0]} → ${ended.match(/통과[^\t]*/)?.[0]}`);
    await p.act("rename", { fields: { name: "웹툰 새 이름" } });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const renamed = await row().getByText("웹툰 새 이름").waitFor({ timeout: 5000 }).then(() => true, () => false);
    check("[첫 화면] 다른 창에서 바꾼 내용이 창으로 돌아오면 보인다", renamed);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
    await row().getByRole("button", { name: /보관$/ }).click();
    await row().waitFor({ state: "detached" });
    await page.getByRole("button", { name: /보관한 과제 \d+개/ }).click();
    const kept = await row().count();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace(".png", "2.png"), fullPage: true });
    const inside = (await p.get()).project;
    const twin = await api("/api/projects", { copyOf: p.id });
    made.getStore().push(twin.id);
    const copied = (await api(`/api/projects/${twin.id}`)).project.archivedAt;
    await row().getByRole("button", { name: /꺼내기$/ }).click();
    await page.getByRole("heading", { name: "과제 목록" }).waitFor().catch(() => {});
    const out = (await p.get()).project;
    check("[첫 화면] 끝난 과제를 보관했다가 그대로 꺼낸다. 복제본은 보관되지 않는다", kept === 1 && !!inside.archivedAt && inside.tcs.length === project.tcs.length && !copied && !out.archivedAt, `TC ${out.tcs.length}건`);
    // (웹툰 화면 끝)
  } finally {
    await browser.close();
  }
  // (웹툰 점검 끝)
}

async function remit() {
  // ── 송금과 기획서 이력 ──
  const spec = "# 송금\n1. 하루에 최대 200만 원까지 보낼 수 있다.\n2. 잔액이 부족하면 연결된 계좌에서 만 원 단위로 충전한다.\n3. 같은 사람에게 같은 금액을 1분 안에 다시 보내면 한 번 더 묻는다.\n4. 연락처로 보낸 돈은 24시간 안에 받지 않으면 돌려준다.\n5. 송금 내역은 최근 3개월을 먼저 보여 준다.\n6. 자주 보내는 사람을 맨 위에 고정할 수 있다.";
  const p = await create({ name: "송금 시험", domain: "finance", platforms: ["iOS"], targetUrl: "", spec });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  check("[송금] 하루 한도를 나눠 보낸 합계와 날이 바뀐 때로 확인", want(1, "뒤 500,000원").includes("0원이 된다") && want(1, "뒤 500,001원").startsWith("막히고") && want(1, "다음 날 00:00").includes("다시 시작"), data(1));
  check("[송금] 만 원 단위 충전을 1원, 만 원, 만 1원 부족할 때로 확인", want(2, "1원 부족").startsWith("10,000원을 충전") && want(2, "10,000원 부족").includes("0원") && want(2, "10,001원 부족").startsWith("20,000원을"), data(2));
  check("[송금] 1분 안에 다시 보내기를 59초, 61초와 하나만 다른 때로 확인", want(3, "59초 뒤").startsWith("다음이 일어난다") && want(3, "61초 뒤").startsWith("다음이 일어나지 않") && want(3, "다른 금액").includes("않는다") && want(3, "다른 사람").includes("않는다"), data(3));
  check("[송금] 24시간 안에 받지 않은 돈을 23시간 59분과 늦게 받은 때로 확인", want(4, "23시간 59분").startsWith("그대로 되고") && want(4, "그대로 둠").includes("한 번만") && want(4, "24시간 1분").startsWith("되지 않고"), data(4));
  check("[송금] 최근 3개월을 꼭 3개월 전과 하루 더 지난 날로 확인", want(5, "꼭 3개월 전").startsWith("처음 화면에") && want(5, "하루 더 지난").includes("기간을 넓히면") && !data(5).includes("두 번"), data(5));
  const look = await create({ name: "송금 조회 시험", domain: "finance", platforms: ["iOS"], targetUrl: "", spec: "# 송금 조회\n1. 결제 내역은 카드별로 나눠 보여 준다.\n2. 고른 카드로 결제한다." });
  const seen = (await pipeline(look)).project.tcs;
  const doubled = seen.filter((t) => t.testData.includes("두 번")).map((t) => t.reqId).join();
  check("[송금] 내역을 보기만 하는 문장에는 중복 요청 TC를 만들지 않는다", doubled === "REQ-002", doubled);
  check("[송금] 맨 위 고정을 둘 고정, 풀었을 때, 새것이 생긴 때로 확인", want(6, "더 고정함").includes("둘 다") && want(6, "고정을 풂").includes("원래 순서") && want(6, "새로 생김").includes("새것보다 위"), data(6));
  await p.act("reviseSpec", { spec: spec.replace("200만 원", "300만 원"), policy: "" });
  await p.act("reviseSpec", { spec: spec.replace("200만 원", "300만 원").replace("3개월", "6개월"), policy: "" });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.on("dialog", (d) => d.accept());
    const open = async () => { await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" }); await page.locator(".step").nth(0).click(); };
    await open();
    const box = page.locator("details").filter({ hasText: "이전 내용과 비교" });
    await box.locator("summary").click();
    const one = await box.innerText();
    await box.getByLabel("견줄 이전 내용").selectOption("1");
    const two = await box.innerText();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
    check("[이력] 두 번 전 기획서와도 견준다", !one.includes("− 1. 하루에 최대 200만") && one.includes("− 5.") && two.includes("− 1. 하루에 최대 200만") && two.includes("− 5."), `${one.split("−").length - 1}줄 → ${two.split("−").length - 1}줄`);
    await box.getByRole("button", { name: "이 내용으로 되돌리기" }).click();
    const loaded = await page.getByRole("textbox", { name: "기획서", exact: true }).inputValue();
    const untouched = (await p.get()).project.spec.includes("300만");
    await page.getByRole("button", { name: "저장하고 다시 분석" }).click();
    await page.getByText("기획서를 바꾸고 다시 분석했습니다").first().waitFor();
    const after = (await p.get()).project;
    check("[이력] 이전 기획서로 되돌린다. 저장 전에는 바뀌지 않는다", loaded.includes("200만") && untouched && after.spec === spec && after.specHistory.length === 3, `이력 ${after.specHistory.length}개`);
    await open();
    await page.getByRole("button", { name: "기획서 수정" }).click();
    await page.getByRole("textbox", { name: "기획서", exact: true }).fill(`${spec.replace("3개월", "1년")}\n7. 보낸 뒤에는 취소할 수 없다.`);
    const notice = await page.getByLabel("바뀌는 요구사항").innerText();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace(".png", "2.png"), fullPage: true });
    check("[이력] 저장하기 전에 바뀌는 요구사항을 미리 보여 준다", notice.includes("5개는 그대로") && notice.includes("1개는 바뀌고") && notice.includes("1개는 새로") && !notice.includes("사라") && notice.includes("→ 송금 내역은 최근 1년"), notice.split("\n")[0]);
    // (송금 화면 끝)
  } finally {
    await browser.close();
  }
  // (송금 점검 끝)
}

async function dating() {
  // ── 소개팅과 TC 검수 ──
  const p = await create({ name: "소개팅 시험", domain: "custom", domainName: "소개팅", platforms: ["Android"], targetUrl: "", spec: "# 소개팅\n1. 하루에 추천 상대를 5명까지 보여 주고, 다음 날 낮 12시에 새로 채운다.\n2. 서로 좋아요를 누르면 대화방이 열린다.\n3. 마지막 접속이 1시간 이내면 접속 중으로 표시한다.\n4. 차단한 상대에게는 내 프로필이 보이지 않는다.\n5. 프로필 사진은 심사를 통과해야 공개된다.\n6. 누가 좋아요를 보냈는지는 유료 회원만 볼 수 있다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  check("[소개팅] 하루 몫을 다 본 뒤와 새로 채우는 시각 앞뒤로 확인", want(1, "더 넘김").includes("언제 새로") && want(1, "11:59").includes("아직") && want(1, "다음 날 12:00").includes("새 5명이") && !asked(1).includes("벗어나면"), `${data(1)} | ${asked(1)}`);
  check("[소개팅] 서로 누른 때를 한쪽만, 거의 동시에, 먼저 취소한 때로 확인", want(2, "나만 좋아요를 누름").includes("일어나지 않는다") && want(2, "동시에").includes("한 번만") && want(2, "상대가 먼저 좋아요").includes("대화방이 열린다") && asked(2).includes("취소하면"), `${data(2)} | ${asked(2)}`);
  check("[소개팅] 1시간 이내를 59분, 60분, 61분으로 확인", want(3, "59분 전").includes("해당한다") && want(3, "60분 전").includes("해당한다") && want(3, "61분 전").includes("일어나지 않는다"), data(3));
  check("[소개팅] 차단을 링크로 바로 열 때, 보던 중, 푼 뒤로 확인", want(4, "링크를").includes("보이지 않는다") && want(4, "보고 있는 동안").includes("다시 들어오면") && want(4, "풀고").includes("다시 보인다"), `${data(4)} | ${asked(4)}`);
  check("[소개팅] 심사 전, 통과, 떨어짐, 통과한 뒤 바꾼 때를 확인", want(5, "기다림").includes("남에게는") && want(5, "심사 통과").startsWith("공개된다") && want(5, "떨어짐").includes("이유") && want(5, "바꿈").includes("다시 심사를"), `${data(5)} | ${asked(5)}`);
  check("[소개팅] 유료 회원만 되는 것을 무료, 방금 가입, 해지한 뒤로 확인", want(6, "무료 회원").includes("응답에 그대로") && want(6, "하루 남음").includes("남은 기간까지") && want(6, "끝난 다음 날").includes("더는"), `${data(6)} | ${asked(6)}`);
  await p.act("answerQuestion", { qid: project.analysis.questions.find((q) => q.reqRef === "REQ-002").id, answer: "대화방이 닫히고 상대에게는 알리지 않는다" });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.on("dialog", (d) => d.accept());
    const open = async () => { await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" }); await page.locator(".step").nth(3).click(); };
    const state = async () => (await p.get()).project.tcs;
    await open();
    await page.locator(`#row-${of(2)[0].id}`).click();
    const basis = await page.getByLabel("근거").innerText();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    check("[검수] 기획서 문장과 PM 답변을 보며 검수한다", basis.includes("서로 좋아요를 누르면 대화방이 열린다") && basis.includes("상대에게는 알리지 않는다"), basis.split("\n")[1]);
    await open();
    const [t1, t2, t3] = (await state()).map((t) => t.id);
    await page.locator(`#row-${t1}`).click();
    await page.getByRole("dialog").getByLabel("비고").fill("키보드로 고침");
    await page.keyboard.press("Control+s");
    await page.getByText("저장했습니다").first().waitFor();
    await page.keyboard.press("Control+Enter");
    await page.getByRole("dialog", { name: `${t2} 편집` }).waitFor();
    await page.keyboard.press("Control+Enter");
    await page.getByRole("dialog", { name: `${t3} 편집` }).waitFor();
    const done = (await state()).filter((t) => t.status === "reviewed").map((t) => t.id);
    check("[검수] Ctrl+S로 저장하고 Ctrl+Enter로 이어서 검수한다", done.join() === [t1, t2].join() && (await state())[0].note === "키보드로 고침", done.join());
    await open();
    const [a, b, c] = (await state()).slice(5, 8).map((t) => t.id);
    for (const x of [a, b]) await page.getByLabel(`${x} 고르기`).check();
    const closed = await page.getByRole("dialog").count();
    await page.getByLabel("고른 TC 우선순위").selectOption("Low");
    await page.getByText("우선순위를 바꿨습니다").first().waitFor();
    // 골라 둔 것이 걸러져 안 보이면 바꾸지 않는다
    for (const x of [b, c]) await page.getByLabel(`${x} 고르기`).check();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace(".png", "2.png"), fullPage: true });
    await page.getByLabel("TC 검색").fill(b);
    await page.getByRole("group", { name: "고른 TC" }).getByRole("button", { name: "삭제" }).click();
    await page.getByText("1건을 삭제했습니다").first().waitFor();
    const now2 = Object.fromEntries((await state()).map((t) => [t.id, `${t.priority} ${t.status}`]));
    check("[검수] 여러 TC를 골라 우선순위를 바꾸고 지운다. 안 보이는 것은 그대로", closed === 0 && now2[a] === "Low draft" && now2[b] === "Low deleted" && now2[c].endsWith("draft"), `${now2[a]} / ${now2[b]} / ${now2[c]}`);
    await open();
    const target = (await state())[9];
    await page.locator(`#row-${target.id}`).click();
    await page.getByRole("dialog").getByRole("textbox", { name: "기대 결과", exact: true }).fill("잘못 고친 내용");
    await page.keyboard.press("Control+s");
    await page.getByRole("button", { name: "AI 초안으로 되돌리기" }).click();
    await page.getByText("AI 초안으로 되돌렸습니다").first().waitFor();
    const back = (await state())[9];
    const field = await page.getByRole("dialog").getByRole("textbox", { name: "기대 결과", exact: true }).inputValue();
    check("[검수] 잘못 고친 TC를 AI 초안으로 되돌린다", back.expected === target.expected && !back.edited && field === target.expected, field.slice(0, 40));
    // (소개팅 화면 끝)
  } finally {
    await browser.close();
  }
  // (소개팅 점검 끝)
}

async function parcel() {
  // ── 택배와 결함 정리 ──
  const p = await create({ name: "택배 시험", domain: "custom", domainName: "택배", platforms: ["Android"], targetUrl: "", spec: "# 택배\n1. 운송장 번호는 숫자 12자리다.\n2. 배송 상태는 접수, 이동 중, 배송 중, 배송 완료 순서로 바뀐다.\n3. 오후 2시 전에 접수하면 그날 출발한다.\n4. 가로, 세로, 높이의 합이 160cm를 넘으면 추가 요금 3,000원을 받는다.\n5. 제주와 도서 산간은 배송비 3,000원이 더 붙는다.\n6. 기사 전화번호는 배송 당일에만 보인다.\n7. 주소를 바꾸는 것은 출발 전까지만 할 수 있다.\n8. 일요일과 공휴일에는 배송하지 않는다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  check("[택배] 번호를 실제 숫자로, 0으로 시작하거나 글자가 섞인 것도 확인", of(1).some((t) => t.testData === "123456789012") && want(1, "012345678901").includes("맨 앞의 0") && want(1, "1234-5678-9012").includes("하이픈") && want(1, "A").includes("받아들여지지 않고"), `${data(1)} | ${asked(1)}`);
  check("[택배] 상태를 한 단계씩, 건너뛸 때와 늦게 온 소식까지 확인", want(2, "접수 상태에서").includes('"이동 중"으로') && want(2, "배송 중 상태에서").includes('"배송 완료"로') && want(2, "늦게 들어옴").includes("되돌아가지") && asked(2).includes("거치지 않고"), `${data(2)} | ${asked(2)}`);
  check("[택배] 접수 마감 뒤에는 막지 않고 다음 날로 넘어가는 것으로 확인", want(3, "13:59에 접수").startsWith("그날 출발한다") && want(3, "14:00에 접수").includes("다음 날") && want(3, "금요일").includes("PM에게") && asked(3).includes("쉬는 날"), `${data(3)} | ${asked(3)}`);
  check("[택배] 합으로 정한 기준을 변마다 나눈 값과 요금으로 확인", want(4, "가로 60cm, 세로 50cm, 높이 50cm").includes("붙지 않는다") && want(4, "가로 61cm").includes("3,000원이 한 번") && want(4, "가로 151cm").includes("합으로 따져") && !asked(4).includes("벗어나면"), `${data(4)} | ${asked(4)}`);
  check("[택배] 제주, 울릉도, 서울과 주소를 바꾼 때의 배송비를 확인", want(5, "제주시").includes("3,000원 더해지고") && want(5, "울릉도").includes("한 번만") && want(5, "받는 곳: 서울").includes("더해지지") && asked(5).includes("무료배송"), `${data(5)} | ${asked(5)}`);
  check("[택배] 당일에만 보이는 것을 전날, 당일, 다음 날로 확인", want(6, "전날 23:59").includes("보이지 않는다") && want(6, "당일 00:00").includes("전화번호가 보인다") && want(6, "다음 날 00:00").includes("보이지 않는다"), `${data(6)} | ${asked(6)}`);
  check("[택배] '바꾸는 것은 출발 전까지만'을 출발 앞뒤로 확인", data(7).includes("출발이 일어나기 직전") && asked(7).includes("출발 전까지"), `${data(7)} | ${asked(7)}`);
  check("[택배] 쉬는 날과 하는 날, 대체공휴일을 확인", of(8).some((t) => t.testData === "일요일" && t.expected.startsWith("배송하지 않는다")) && of(8).some((t) => t.testData === "토요일" && t.expected.includes("평소처럼")) && asked(8).includes("대체공휴일"), `${data(8)} | ${asked(8)}`);
  // 일곱 건을 실패로 기록해 결함을 쌓는다
  const fail = async (ids, message) => {
    const run = (await p.act("startManualRun", { tcIds: ids })).project.runs[0];
    for (const id of ids) await p.act("recordManual", { runId: run.id, tcId: id, status: "FAIL", message: `${message} ${id}` });
    return (await p.act("finishManualRun", { runId: run.id })).project;
  };
  const ids = project.tcs.slice(0, 7).map((t) => t.id);
  const stacked = await fail(ids, "화면이 비어 있음");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on("dialog", (d) => d.accept());
    const open = async () => { await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" }); await page.locator(".step").nth(5).click(); };
    await open();
    await page.getByLabel(/^메모/).first().fill("서버 점검 시간이라 결함 아님");
    const target = stacked.defects.find((d) => d.severity === "Critical") ?? stacked.defects.find((d) => d.severity === "Major") ?? stacked.defects[0];
    await page.getByRole("button", { name: "기각", exact: true }).first().click();
    await page.getByText("기각했습니다").first().waitFor();
    const closed = (await p.get()).project.defects.find((d) => d.id === target.id);
    await fail([closed.tcId], "또 비어 있음");
    await open();
    await page.getByRole("button", { name: "펼치기" }).first().waitFor();
    for (const b of await page.getByRole("button", { name: "펼치기" }).all()) await page.getByRole("button", { name: "펼치기" }).first().click();
    const told = await page.getByText("그때 남긴 메모").count();
    const csv = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=defects-csv`)).text();
    check("[결함 정리] 기각한 이유를 남기고, 다시 실패하면 그 이유를 보여 준다", closed.status === "dismissed" && closed.note.startsWith("서버 점검") && told === 1 && csv.includes("서버 점검 시간이라"), `${closed.status}, ${told}곳`);
    await open();
    await page.getByLabel("결함 검색").waitFor();
    const typed = page.locator(".panel input[style*='700']").first();
    const before = await typed.inputValue();
    await typed.fill("고치던 제목");
    await page.getByLabel("결함 검색").fill(ids[4]);
    const some = await page.locator(".panel input[style*='700']:visible").count();
    await page.getByLabel("결함 검색").fill("없는 말");
    const none = await page.getByText("찾는 결함이 없습니다.").count();
    await page.getByLabel("결함 검색").fill("");
    check("[결함 정리] 결함이 많으면 찾아서 보고, 고치던 내용은 남는다", some === 1 && none === 1 && (await typed.inputValue()) === "고치던 제목" && before !== "고치던 제목", `${some}건, 없음 안내 ${none}`);
    await open();
    const now1 = (await p.get()).project.defects.filter((d) => d.status === "draft");
    const [keep, dup] = [now1.find((d) => d.tcId === ids[4]), now1.find((d) => d.tcId === ids[5])];
    await page.getByLabel("결함 검색").fill(ids[5]);
    if (await page.getByRole("button", { name: "펼치기" }).locator("visible=true").count()) await page.getByRole("button", { name: "펼치기" }).locator("visible=true").click();
    await page.getByLabel("같은 결함으로 묶기").locator("visible=true").selectOption(keep.id);
    await page.getByText("하나로 묶었습니다").first().waitFor();
    if (process.env.SHOT) { await page.getByLabel("결함 검색").fill(ids[4]); await page.getByRole("button", { name: "펼치기" }).locator("visible=true").click(); await page.screenshot({ path: process.env.SHOT }); }
    await p.act("updateDefect", { defectId: keep.id, patch: { status: "resolved" } });
    const after = await fail([ids[5]], "또 비어 있음");
    const root = after.defects.find((d) => d.id === keep.id);
    const html = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=report-html`)).text();
    check("[결함 정리] 묶은 TC가 다시 실패하면 새로 만들지 않고 남긴 결함을 다시 연다", after.defects.find((d) => d.id === dup.id).duplicateOf === keep.id && root.status === "draft" && !!root.reopenedRunId && root.seen === 2 && !after.defects.some((d) => d.tcId === ids[5] && d.status === "draft") && html.includes("실패 1건을 고쳐야") && html.includes(root.title.slice(0, 20)), `${root.status}, ${root.seen}회`);
    await p.act("updateDefect", { defectId: dup.id, patch: { status: "draft" } });
    check("[결함 정리] 묶음을 풀 수 있다", !(await p.get()).project.defects.find((d) => d.id === dup.id).duplicateOf);
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    await p.act("addDefect", { patch: { title: "지도가 흔들림", actual: "지도가 좌우로 흔들린다" } });
    await open();
    await page.getByLabel("결함 검색").fill("흔들림");
    if (await page.getByRole("button", { name: "펼치기" }).locator("visible=true").count()) await page.getByRole("button", { name: "펼치기" }).locator("visible=true").click();
    await page.getByLabel("지도가 흔들림 화면 이미지").setInputFiles({ name: "지도.png", mimeType: "image/png", buffer: png });
    await page.getByText("화면을 붙였습니다").first().waitFor();
    const url = (await p.get()).project.defects.find((d) => d.title === "지도가 흔들림").screenshot;
    const ok = (await fetch(HUB + url)).status;
    await page.getByRole("button", { name: "화면 빼기" }).locator("visible=true").click();
    await page.getByText("화면을 뺐습니다").first().waitFor();
    check("[결함 정리] 직접 찾은 결함에 화면을 붙이고 뺀다", ok === 200 && (await fetch(HUB + url)).status === 404, url);
    // (택배 화면 끝)
  } finally {
    await browser.close();
  }
  // (택배 점검 끝)
}

async function calendar() {
  // ── 캘린더와 수동 실행 증적 ──
  const p = await create({ name: "캘린더 시험", domain: "custom", domainName: "캘린더", platforms: ["Android"], targetUrl: "", spec: "# 캘린더\n1. 초대받은 사람은 수락, 거절, 미정 중 하나로 답한다.\n2. 일정은 매주, 매월, 매년 반복할 수 있다.\n3. 매월 31일에 반복하는 일정은 31일이 없는 달에는 마지막 날에 표시한다.\n4. 종료 시각은 시작 시각보다 늦어야 한다.\n5. 같은 시간에 일정이 겹치면 나란히 표시한다.\n6. 반복 일정을 지울 때 이 일정만 지울지 앞으로의 일정도 지울지 고른다.\n7. 일정을 끌어서 다른 날로 옮길 수 있다.\n8. 음력 생일을 등록하면 해마다 양력 날짜로 바꿔 표시한다.\n9. 알림 소리는 미정이다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  check("[캘린더] 답으로 고르는 '미정'은 정하지 않은 것으로 보지 않는다", !asked(1).includes("정의해 주세요") && want(1, "미정으로 답함").includes('"미정"') && want(1, "답하지 않은").includes("구분된다") && asked(9).includes("정의해 주세요"), `${data(1)} | ${asked(1)}`);
  check("[캘린더] 반복 종류마다 넘어가는 날짜로 확인", want(2, "매주").includes("같은 요일") && want(2, "2월 29일").includes("윤년이 아닌") && of(2).length >= 3, `${data(2)} | ${asked(2)}`);
  check("[캘린더] 31일이 없는 달과 그다음 달을 확인", want(3, "4월").includes("4월 30일") && want(3, "2월(윤년)").includes("29일") && want(3, "2월을 지난").includes("다시 31일"), data(3));
  check("[캘린더] 종료 시각을 같은 때, 1분 앞뒤, 자정을 넘긴 때로 확인", want(4, "1분 늦은").startsWith("저장된다") && want(4, "1분 빠른").includes("저장되지 않고 종료 시각을") && want(4, "23:30").includes("날짜까지") && asked(4).includes("같으면"), `${data(4)} | ${asked(4)}`);
  check("[캘린더] 시간이 겹치는 것은 시각으로 확인", want(5, "10:59~12:00").includes("해당한다") && want(5, "11:00~12:00").includes("일어나지 않는다"), data(5));
  check("[캘린더] 반복 일정을 이것만, 뒤까지, 취소로 나눠 확인", want(6, "만'으로").includes("앞뒤 일정은 그대로") && want(6, "'앞으로'까지").includes("지난 일정은 남는다") && want(6, "창을 닫음").includes("지워지지 않는다"), data(6));
  check("[캘린더] ㄹ 받침 뒤에는 '로'를 붙인다", data(1).includes("거절로 답함") && !project.tcs.some((t) => /[절날칠글]으로/.test(t.testData + t.expected)), data(1));
  check("[캘린더] 끌어 옮기기를 제자리, 밖, 다음 달로도 확인", want(7, "다른 날로 끌어").includes("놓은 곳") && want(7, "옮길 수 없는").includes("일정이 사라지지") && want(7, "다음 달").includes("PM에게"), data(7));
  check("[캘린더] 음력을 해마다 다른 양력 날짜와 윤달로 확인", want(8, "8월 15일").includes("10월 6일") && want(8, "윤달").includes("윤달이 없는") && asked(8).includes("윤달"), `${data(8)} | ${asked(8)}`);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on("dialog", (d) => d.accept());
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(4).click();
    await page.getByRole("button", { name: /수동 실행$/ }).click();
    await page.getByLabel("확인한 기기·버전").fill("Galaxy S25, Android 16, 앱 2.3.1");
    await page.getByLabel(/^실제 결과/).fill("겹친 일정이 가려진다");
    await page.getByRole("button", { name: "FAIL", exact: true }).click();
    await page.getByText("FAIL 기록").first().waitFor();
    const kept = await page.getByLabel("확인한 기기·버전").inputValue();
    // 앞서 기록한 TC에 화면을 붙이고, 다른 TC에는 붙여 넣는다
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const rows = page.locator("tr[aria-label$='열기']");
    await rows.first().click();
    await page.getByLabel("화면 이미지").setInputFiles({ name: "겹침.png", mimeType: "image/png", buffer: png });
    await page.getByAltText(/에 붙인 화면/).waitFor();
    await page.getByRole("button", { name: "FAIL", exact: true }).click();
    await page.getByAltText(/에 붙인 화면/).waitFor({ state: "detached" });
    await page.getByLabel(/^실제 결과/).evaluate((el, b64) => {
      const dt = new DataTransfer();
      dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "clip.png", { type: "image/png" }));
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }, png.toString("base64"));
    await page.getByAltText(/에 붙인 화면/).waitFor();
    await page.getByRole("button", { name: "PASS", exact: true }).click();
    await page.getByText("PASS 기록").first().waitFor();
    const run = (await p.get()).project.runs[0];
    const [bad, good] = run.results.sort((a, b) => (a.status < b.status ? -1 : 1));
    const seen = await Promise.all([bad, good].map((r) => fetch(HUB + r.screenshot).then((x) => x.status)));
    // 화면을 뺀 뒤 다시 기록하면 파일도 지워진다
    await p.act("recordManual", { runId: run.id, tcId: good.tcId, status: "PASS", shot: null });
    const gone = (await fetch(HUB + good.screenshot)).status;
    const odd = await refused(() => p.act("recordManual", { runId: run.id, tcId: good.tcId, status: "PASS", shot: "data:image/png;base64,PGh0bWw+" }));
    check("[수동 증적] 고르거나 붙여 넣은 화면이 저장되고, 빼면 지워진다", seen.join() === "200,200" && gone === 404 && !!odd, `${seen.join()} → ${gone}, ${odd}`);
    await rows.nth(1).click();
    await page.getByRole("button", { name: "기록 지우기" }).click();
    await page.getByText("기록을 지웠습니다").first().waitFor();
    const left = (await p.get()).project.runs[0].results;
    check("[수동 증적] 잘못 누른 기록을 지워 대기로 되돌린다", left.length === 1 && (await rows.nth(1).innerText()).includes("대기"), await rows.nth(1).innerText());
    // (캘린더 화면 끝)
    let warned = "";
    page.on("dialog", (d) => { warned = d.message(); });
    await rows.nth(2).click();
    await page.getByLabel("화면 이미지").setInputFiles({ name: "x.png", mimeType: "image/png", buffer: png });
    await page.getByAltText(/에 붙인 화면/).waitFor();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
    await page.getByRole("button", { name: "수동 실행 마무리" }).click();
    await page.getByText("수동 실행을 마무리했습니다").first().waitFor();
    const end = (await p.get()).project;
    const html = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=report-html&runId=${end.runs[0].id}`)).text();
    check("[수동 증적] 확인한 기기가 다음 TC에 이어지고 결함과 리포트에 들어간다", kept.startsWith("Galaxy S25") && end.defects[0].environment.includes("Galaxy S25") && html.includes("확인한 기기 Galaxy S25"), end.defects[0].environment);
    check("[수동 증적] 붙인 화면이 결함과 리포트에 들어간다", end.defects[0].screenshot === bad.screenshot && html.includes("data:image/png;base64,"), end.defects[0].screenshot);
    check("[수동 증적] 저장하지 않은 화면이 있으면 마무리 전에 알린다", /TC-003에 붙이거나 뺀 화면/.test(warned), warned);
    // (캘린더 마무리 끝)
  } finally {
    await browser.close();
  }
  check("[캘린더] 절차에 '답함으로 수행한다'처럼 적지 않는다", of(1)[0].steps.includes("다음과 같이 한다: 수락으로 답함") && of(5)[0].steps.includes("10:59~12:00으로 수행한다") && !project.tcs.some((t) => /[함됨봄김남]으로 수행/.test(t.steps)), of(1)[0].steps.split("\n")[1]);
  // (캘린더 점검 끝)
}

async function navigation() {
  // ── 내비게이션과 과제 복제·넘기기 ──
  const p = await create({ name: "내비 시험", domain: "custom", domainName: "내비게이션", platforms: ["Android"], targetUrl: "", spec: "# 내비\n1. 최근 목적지는 20개까지 저장하고 넘으면 오래된 것부터 지운다.\n2. 목적지 30m 안에 들어오면 안내를 끝낸다.\n3. 경로에서 50m 이상 벗어나면 자동으로 경로를 다시 찾는다.\n4. 터널에 들어가 GPS가 끊기면 마지막 속도로 위치를 추정한다.\n5. 도착 예정 시각은 1분마다 다시 계산한다.\n6. 무료 도로 우선을 켜면 유료 도로를 피한다.\n7. 해가 지면 화면이 어두운 색으로 바뀐다.\n8. 음성 안내 중에 음악 소리를 줄인다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  check("[내비] 21개째에는 가장 오래된 것이 지워지는 것으로 확인", want(1, "21개").includes("맨 처음 것만 사라지고") && want(1, "목적지 20개").includes("모두 남아") && want(1, "다시 씀").includes("두 번 나오지") && !asked(1), `${data(1)} | ${asked(1)}`);
  check("[내비] 30m 안에 들어오면 끝낸다에서 벗어난 때의 문구를 묻지 않는다", !asked(2) && want(2, "31m").includes("일어나지 않는다") && want(2, "30m").includes("해당한다"), asked(2) || data(2));
  check("[내비] 위치가 잠깐 튄 때와 인터넷 없이 벗어난 때를 확인", want(3, "49m").includes("일어나지 않는다") && want(3, "50m").includes("다음이 일어난다") && want(3, "튀") === "없음" && want(3, "멀리 찍혔다가").includes("PM에게"), data(3));
  check("[내비] GPS가 다시 잡힐 때와 멈춘 채 끊길 때를 확인", want(4, "다시 잡힘").includes("진짜 위치") && want(4, "멈춰 있는데").includes("저절로") && asked(4).includes("오래"), `${data(4)} | ${asked(4)}`);
  check("[내비] 1분마다 다시 계산하는 값을 화면을 켜 둔 때와 돌아온 때로 확인", want(5, "켜 둔 채").includes("바뀐 값") && want(5, "돌아옴").includes("새 값"), data(5));
  check("[내비] 피할 길밖에 없는 때를 묻고, 켬과 끔을 나눠 확인", want(6, "우선을 켬").includes("유료 도로가 나오지") && want(6, "우선을 끔").includes("함께 나온다") && asked(6).includes("하나도 없으면"), `${data(6)} | ${asked(6)}`);
  check("[내비] 해가 지기 직전과 직후, 다시 뜬 뒤를 확인", want(7, "지기 1분 전").includes("일어나지 않는다") && want(7, "진 1분 뒤").includes("다음이 일어난다") && want(7, "뜬 뒤").includes("원래대로"), `${data(7)} | ${asked(7)}`);
  check("[내비] 안내가 끝나거나 연달아 나온 뒤 소리가 돌아오는지 확인", want(8, "안내 끝남").includes("처음 크기") && want(8, "연달아").includes("점점 더") && asked(8).includes("통화 중"), `${data(8)} | ${asked(8)}`);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on("dialog", (d) => d.accept());
    const one = project.tcs[0];
    await p.act("updateTc", { tcId: one.id, patch: { note: "손본 메모" } });
    await p.act("addDefect", { patch: { title: "흔들림", actual: "화살표가 흔들린다" } });
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "복제" }).click();
    await page.waitForURL((u) => !u.pathname.endsWith(p.id));
    const copyId = new URL(page.url()).pathname.split("/").pop();
    const made = (await api(`/api/projects/${copyId}`)).project;
    await api(`/api/projects/${copyId}`, null, "DELETE");
    check("[과제] 복제하면 TC와 고친 내용은 가져가고 실행과 결함은 비운다", made.name === "내비 시험 (복사본)" && made.tcs[0].note === "손본 메모" && made.tcs.length === project.tcs.length && !made.defects.length && !made.runs.length && (await p.get()).project.defects.length === 1, `${made.name}, TC ${made.tcs.length}건`);
    await p.act("updateSettings", { fields: { targetUrl: "https://staging.example.com", setup: [{ type: "goto", target: "/login" }, { type: "fill", target: "label=비밀번호", value: "plain-secret" }] } });
    const run = (await p.act("startManualRun", { tcIds: [one.id] })).project.runs[0];
    await p.act("recordManual", { runId: run.id, tcId: one.id, status: "FAIL", message: "안 지워짐" });
    await p.act("finishManualRun", { runId: run.id });
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    const link = await page.getByRole("link", { name: "과제 파일로 내보내기" }).getAttribute("href");
    const body = await (await fetch(HUB + link)).text();
    await page.goto(HUB, { waitUntil: "networkidle" });
    let warned = "";
    page.on("dialog", (d) => { warned = d.message(); });
    await page.getByLabel("과제 파일").setInputFiles({ name: "내비.qahub.json", mimeType: "application/json", buffer: Buffer.from(body) });
    await page.waitForURL(/projects\/PRJ-/);
    const newId = new URL(page.url()).pathname.split("/").pop();
    const got = (await api(`/api/projects/${newId}`)).project;
    await api(`/api/projects/${newId}`, null, "DELETE");
    check("[과제] 파일로 내보내 가져오면 답변·TC·실행·결함이 그대로이고 비밀번호는 가린다", got.id !== p.id && got.tcs.length === project.tcs.length && got.tcs[0].note === "손본 메모" && got.runs[0].results[0].message === "안 지워짐" && got.runs[0].id !== run.id && got.defects.some((d) => d.runId === got.runs[0].id) && !body.includes("plain-secret") && got.setup[1].value === "{{TEST_PASSWORD}}", `TC ${got.tcs.length}, 실행 ${got.runs.length}, 결함 ${got.defects.length}`);
    check("[과제] 가져오기 전에 테스트 계정이 입력될 주소를 보여 준다", warned.includes("https://staging.example.com") && warned.includes("테스트 계정"), warned.split("\n")[0] || "묻지 않음");
    let refused = 0;
    const count = (await api("/api/projects")).length;
    const good = JSON.parse(body);
    for (const bad of [{ a: 1 }, { ...good, version: 2 }, { ...good, project: { ...good.project, tcs: [{ id: 1 }] } }, { ...good, project: { ...good.project, tcs: "없음" } }]) {
      const res = await fetch(`${HUB}/api/projects`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: bad }) });
      if (res.status === 400) refused++;
    }
    check("[과제] 다른 파일이나 손상된 파일은 받지 않는다", refused === 4, `4건 중 ${refused}건 거절`);
    // (내비 화면 끝)
  } finally {
    await browser.close();
  }
  // (내비 점검 끝)
}

async function weather() {
  // ── 날씨 앱과 PM 문의표 다듬기 ──
  const p = await create({ name: "날씨 시험", domain: "custom", domainName: "날씨", platforms: ["Android"], targetUrl: "", spec: "# 날씨\n1. 미세먼지 농도는 0~30 좋음, 31~80 보통, 81~150 나쁨, 151 이상 매우 나쁨으로 표시한다.\n2. 시간별 예보는 24시간까지 옆으로 밀어서 본다.\n3. 영하 기온은 앞에 - 를 붙여 표시한다.\n4. 기온은 섭씨와 화씨로 바꿔 볼 수 있다.\n5. 인터넷이 끊기면 마지막으로 받은 날씨와 받은 시각을 보여 준다.\n6. 폭염 특보가 발효되면 화면 맨 위에 특보를 표시하고 해제되면 사라진다.\n7. 위젯은 1시간마다 새로 고친다.\n8. 관심 지역은 최대 10곳까지 등록하고 끌어서 순서를 바꾼다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  const grade = (v) => of(1).find((t) => t.testData === v)?.expected ?? "없음";
  check("[날씨] 등급이 바뀌는 자리마다 맞는 등급", grade("30").startsWith('"좋음"으로') && grade("31").startsWith('"보통"으로') && grade("150").startsWith('"나쁨"') && grade("151").startsWith('"매우 나쁨"') && !asked(1).includes("벗어나면(예"), `${data(1)} | ${asked(1)}`);
  check("[날씨] 24시간 예보는 실패가 아니라 맨 앞과 맨 끝, 날짜가 바뀌는 곳을 확인", want(2, "끝까지").includes("24시간째까지") && want(2, "밤 12시").includes("날짜") && !asked(2), `${data(2)} | ${asked(2)}`);
  check("[날씨] 0과 -1, 반올림하면 -0이 되는 값을 확인", want(3, "-0.4").includes("-0이 아니라") && want(3, "-1").includes("-1로") && of(3).some((t) => t.testData === "0"), data(3));
  check("[날씨] 섭씨와 화씨를 계산한 값과 다른 화면으로 확인", want(4, "0℃").includes("32℉") && want(4, "-40℃").includes("-40℉") && want(4, "위젯").includes("모두 화씨"), data(4));
  check("[날씨] 받은 것이 없는 채 끊겼을 때와 다시 연결했을 때", want(5, "받은 뒤 인터넷").includes("마지막 날씨가") && want(5, "처음 엶").includes("빈 화면") && asked(5).includes("한 번도 날씨를"), `${data(5)} | ${asked(5)}`);
  check("[날씨] 특보를 발효 전, 발효, 보는 중, 해제로 확인", want(6, "없는 상태").includes("빈 자리도") && want(6, "켜 둔 채").includes("표시된다") && want(6, "특보 해제").includes("사라지고") && asked(6).includes("두 가지"), `${data(6)} | ${asked(6)}`);
  check("[날씨] 위젯은 앱을 열지 않은 때와 기기를 다시 켠 뒤로 확인", want(7, "열지 않은 채 값이").includes("바뀐 값") && want(7, "껐다 켬").includes("비지 않고"), data(7));
  check("[날씨] 개수 제한에 이어 적은 순서 바꾸기도 확인", of(8).some((t) => t.expected.includes("순서를 바꾼다") && t.type === "기능") && of(8).some((t) => t.testData === "11곳"), of(8).map((t) => t.expected.slice(0, 24)).join(" / "));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on("dialog", (d) => d.accept());
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(1).click();
    await page.getByRole("button", { name: "문의 추가" }).click();
    await page.getByLabel("물어볼 내용").fill("관심 지역이 하나도 없으면 무엇을 보여 주나요?");
    await page.getByLabel("관련 요구사항").selectOption("REQ-008");
    await page.getByRole("button", { name: "추가", exact: true }).click();
    await page.getByText("문의를 추가했습니다").first().waitFor();
    const [first] = (await p.get()).project.analysis.questions;
    await page.getByLabel(`${first.id} 우선순위`).selectOption("P2");
    await page.getByText("우선순위를 바꿨습니다").first().waitFor();
    await page.locator("tr", { has: page.getByLabel(`${first.id} 우선순위`) }).getByRole("button", { name: "묻지 않기" }).click();
    await page.getByText("묻지 않음").first().waitFor();
    // 기획서 앞에 한 줄이 늘어 번호가 밀려도 이어진다
    await p.act("reviseSpec", { spec: project.spec.replace("# 날씨\n1.", "# 날씨\n0. 앱을 열면 오늘 날씨가 먼저 나온다.\n1."), policy: "" });
    const qs = (await p.get()).project.analysis.questions;
    const mine = qs.find((q) => q.manual);
    const old = qs.find((q) => q.question === first.question);
    check("[문의] 직접 넣은 문의와 바꾼 우선순위, 묻지 않기가 다시 분석해도 남는다", mine?.reqRef === "REQ-009" && mine.basis.includes("관심 지역") && old.priority === "P2" && old.status === "dropped", `${mine?.id} ${mine?.reqRef} / ${old?.id} ${old?.priority} ${old?.status}`);
    await p.act("answerQuestion", { qid: mine.id, answer: "지역을 추가하라는 안내와 버튼을 보여 준다" });
    await p.act("design", {});
    const reqs = (await p.get()).project.design.requirements;
    check("[문의] 직접 넣은 문의의 답은 원래 문장을 바꾸지 않고 새 요구사항이 된다", reqs.some((r) => r.description.includes("지역을 추가하라는")) && reqs.find((r) => r.id === "REQ-009").expected.includes("10곳"), reqs.at(-1).description);
    // (날씨 화면 끝)
  } finally {
    await browser.close();
  }
  // (날씨 점검 끝)
}

async function wedding() {
  // ── 모바일 청첩장과 테스트 설계 손보기 ──
  const p = await create({ name: "청첩장 시험", domain: "custom", domainName: "청첩장", platforms: ["Android"], targetUrl: "", spec: "# 청첩장\n1. 청첩장 주소는 예식 후 6개월 동안 열린다.\n2. 방명록은 작성할 때 정한 비밀번호로만 지울 수 있다.\n3. 예식일까지 남은 날을 D-day로 보여 준다.\n4. 계좌번호 복사 버튼을 누르면 계좌번호가 복사된다.\n5. 동반 인원은 본인을 포함해 최대 5명까지 입력할 수 있다.\n6. 카카오톡으로 공유하면 대표 사진과 예식 날짜가 미리보기로 나온다.\n7. 배경 음악은 처음에 꺼져 있고 버튼을 눌러야 나온다.\n8. 오시는 길에 지도를 보여 준다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  check("[청첩장] 6개월 동안은 5개월이 아니라 하루 전과 다음 날로", want(1, "6개월이 되기 하루 전").includes("적용된다") && want(1, "6개월이 지난 다음 날").includes("지나") && !data(1).includes("5개월"), data(1));
  check("[청첩장] 글마다 정한 비밀번호는 로그인 실패가 아니라 틀린 비밀번호와 다른 글의 비밀번호로 확인", !of(2).some((t) => t.expected.includes("로그인")) && want(2, "틀린 비밀번호").includes("그대로 남는다") && want(2, "다른 방명록").includes("되지 않는다") && asked(2).includes("잊어버려"), `${data(2)} | ${asked(2)}`);
  check("[청첩장] 남은 날을 전날, 당일, 다음 날로 확인", want(3, "하루 전").includes("D-1") && want(3, "당일").includes("D-DAY") && want(3, "다음 날").includes("음수") && asked(3).includes("지난 뒤"), `${data(3)} | ${asked(3)}`);
  check("[청첩장] 복사한 값을 다른 앱에 붙여 넣어 확인", want(4, "붙여 넣기").includes("계좌번호와 한 글자도") && want(4, "두 번째").includes("두 번째 것이"), `${data(4)} | ${want(4, "붙여 넣기")}`);
  check("[청첩장] 본인을 넣어 5명이면 다른 사람은 4명까지", want(5, "다른 사람 4명").includes("모두 5명") && want(5, "다른 사람 5명").includes("막히고") && want(5, "혼자").startsWith("된다"), `${data(5)} | ${asked(5)}`);
  check("[청첩장] 바꾼 뒤 다시 공유했을 때 옛 미리보기가 나오지 않는지 확인", want(6, "다시 공유").includes("바꾼 내용") && want(6, "로그인하지 않은").includes("바로 열린다") && asked(6).includes("먼저 보낸"), `${data(6)} | ${asked(6)}`);
  check("[청첩장] 처음에 꺼진 것을 처음, 켠 뒤, 다시 들어온 뒤로 확인", want(7, "아무것도 누르지").includes("꺼져 있다") && want(7, "눌러 켬").includes("켜지고") && asked(7).includes("다시 들어오면"), `${data(7)} | ${asked(7)}`);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on("dialog", (d) => d.accept());
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(2).click();
    const map = project.design.requirements.find((r) => r.id === "REQ-008");
    await page.getByLabel("REQ-008 리스크").selectOption("R1");
    await page.getByText("REQ-008의 리스크를 바꿨습니다").first().waitFor();
    await page.getByLabel("REQ-001 범위").selectOption("제외");
    await page.getByText("REQ-001의 범위를 바꿨습니다").first().waitFor();
    await page.getByRole("button", { name: "TC 다시 생성" }).click();
    await page.getByText("TC를 다시 생성했습니다").first().waitFor();
    const got = (await p.get()).project;
    check("[설계] QA가 정한 범위와 리스크로 TC를 만든다", map.risk !== "R1" && got.tcs.some((t) => t.reqId === "REQ-008" && t.risk === "R1" && (t.type === "예외" || t.type === "경계값")) && !got.tcs.some((t) => t.reqId === "REQ-001") && got.design.gate.passed && !got.design.tcsBehind, `${map.risk} → R1, TC ${project.tcs.length}건 → ${got.tcs.length}건`);
    await p.act("design", {});
    const again = (await p.get()).project.design;
    check("[설계] 다시 설계해도 QA가 정한 것이 이어진다", again.requirements.find((r) => r.id === "REQ-008").risk === "R1" && again.requirements.find((r) => r.id === "REQ-001").scope === "제외" && again.gate.passed);
    await p.act("decideReq", { reqId: "REQ-001", patch: { scope: "진행" } });
    const back = (await p.get()).project.design;
    check("[설계] 뺐던 요구사항을 다시 넣으면 계획도 돌아온다", back.gate.passed && back.matrix.some((m) => m.reqId === "REQ-001" && m.planned === 3), back.matrix.filter((m) => m.reqId === "REQ-001").map((m) => `${m.axis} ${m.planned}`).join());
  } finally {
    await browser.close();
  }
  // (청첩장 점검 끝)
}

async function music() {
  // ── 음악 스트리밍과 TC를 엑셀에서 고쳐 오기 ──
  const p = await create({ name: "음악 시험", domain: "custom", domainName: "음악", platforms: ["Android"], targetUrl: "", spec: "# 음악\n1. 30초 이상 들어야 재생 횟수로 집계된다.\n2. 무료 회원은 한 시간에 6곡까지 건너뛸 수 있다.\n3. 무료 회원은 3곡마다 광고를 한 번 듣는다.\n4. 한 계정은 동시에 한 기기에서만 재생할 수 있다.\n5. 다운로드한 곡은 30일마다 한 번 인터넷에 연결해야 계속 들을 수 있다.\n6. 전화가 오면 재생을 멈추고 통화가 끝나면 이어서 재생한다.\n7. 이어폰을 빼면 재생을 멈춘다.\n8. 재생목록에는 같은 곡을 중복해서 담을 수 없다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  check("[음악] 30초를 못 채우면 오류가 아니라 세지 않는 것으로 확인", !want(1, "29초").includes("실패 안내") && want(1, "29초") !== "없음" && !asked(1), `${want(1, "29초")} | ${want(1, "30초")}`);
  check("[음악] 한 시간에 6곡을 6곡째와 7곡째, 한 시간 뒤로 확인", want(2, "6곡째").startsWith("된다") && want(2, "7곡째").includes("막히고") && want(2, "한 시간이 지남").includes("다시") && asked(2).includes("다음 정각이 되면"), `${data(2)} | ${asked(2)}`);
  check("[음악] 3곡마다를 2곡, 3곡, 6곡으로 확인", want(3, "2곡을 끝낸").includes("아직") && want(3, "3곡을 끝낸").includes("다음이 일어난다") && want(3, "6곡을").includes("두 번째"), data(3));
  check("[음악] 한 기기만을 두 번째 기기와 꺼진 기기로 확인", want(4, "다른 기기에서 시작").includes("함께 재생되지 않고") && want(4, "전원이 꺼진").includes("막혀 있지 않다") && asked(4).includes("다른 기기"), `${data(4)} | ${asked(4)}`);
  check("[음악] 30일마다 연결을 하루 전과 하루 넘김, 다시 연결로 확인", want(5, "되기 하루 전").includes("다음이 된다") && want(5, "하루 넘김").includes("막히고") && want(5, "다시 인터넷에 연결") !== "없음", data(5));
  check("[음악] 직접 멈춰 둔 음악은 통화가 끝나도 저절로 켜지지 않는지 확인", want(6, "직접 멈춰 둔").includes("저절로") && want(6, "거절하거나").includes("이어진다"), data(6));
  check("[음악] 이어폰은 선을 뽑을 때와 블루투스가 끊길 때 모두 확인", want(7, "유선").includes("스피커로") && want(7, "블루투스").includes("스피커로") && asked(7).includes("다시 연결하면"), `${data(7)} | ${asked(7)}`);
  check("[음악] 이미 담긴 곡과 이름만 같은 곡을 나눠 확인", want(8, "이미 담긴").includes("하나만") && want(8, "이름은 같지만").includes("담긴다") && asked(8).includes("한꺼번에"), `${data(8)} | ${asked(8)}`);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on("dialog", (d) => d.accept());
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(3).click();
    await page.getByLabel("TC 검색").fill("이어폰");
    const link = page.getByRole("link", { name: /^보이는 \d+건 CSV/ });
    const [label, href] = [await link.textContent(), await link.getAttribute("href")];
    const text = await (await fetch(HUB + href)).text();
    const ids = [...text.matchAll(/^\uFEFF?(TC-\d+),/gm)].map((m) => m[1]);
    check("[엑셀] 찾아서 추린 TC만 내보낸다", label.includes(`${ids.length}건`) && ids.length > 0 && ids.length < project.tcs.length, `${project.tcs.length}건 중 ${ids.length}건`);
    const csv = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=tc-csv`)).text();
    const [one, two] = [project.tcs[0], project.tcs[1]];
    const lines = csv.split("\r\n");
    const edited = [lines[0], lines[1].replace(",기능,", ",경계값,").replace(one.expected, '"쉼표, 줄바꿈\n그리고 ""따옴표"""'), ',REQ-003,Android,음악,광고,엑셀에서 넣음,예외,High,R2,,광고 차단 중,1. 재생한다,광고가 나온다'].join("\r\n");
    const pickFile = (name, text) => page.getByLabel("엑셀에서 고친 파일").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(text) });
    await pickFile("tc.csv", edited);
    await page.getByText("1건을 고치고 1건을 추가했습니다").first().waitFor();
    const after = (await p.get()).project;
    const added = after.tcs.at(-1);
    check("[엑셀] 고친 CSV를 가져오면 바뀐 칸만 고치고 새 줄은 추가한다", after.tcs[0].expected === '쉼표, 줄바꿈\n그리고 "따옴표"' && after.tcs[0].steps === one.steps && after.tcs[1].expected === two.expected && after.tcs.length === project.tcs.length + 1 && added.origin === "manual" && added.priority === "High", `${project.tcs.length}건 → ${after.tcs.length}건`);
    let said = "";
    page.on("dialog", (d) => { said = d.message(); });
    await pickFile("tc.csv", [lines[0], lines[1].replace(/,(High|Medium|Low),/, ",급함,")].join("\r\n"));
    await page.waitForTimeout(500);
    check("[엑셀] 쓸 수 없는 값이 있으면 어디인지 알리고 아무것도 바꾸지 않는다", said.includes(one.id) && said.includes('"급함"') && (await p.get()).project.tcs[0].priority === one.priority, said.split("\n")[2]);
    // 엑셀 파일(.xlsx): 글은 공유 문자열로, 숫자만 있는 칸은 숫자로 저장된다
    const X = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const strings = ["TC-ID", "테스트 데이터", "기대 결과", "비고", two.id, "첫 줄\n둘째 줄 & <기호>", "다시 확인"];
    const s = (r, i) => `<c r="${r}" t="s"><v>${i}</v></c>`;
    const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const book = zip({
      "xl/workbook.xml": `<workbook ${X}><sheets><sheet name="TC" sheetId="1" r:id="r1"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/sharedStrings.xml": `<sst ${X}>${strings.map((t) => `<si><t xml:space="preserve">${esc(t)}</t></si>`).join("")}</sst>`,
      "xl/worksheets/sheet1.xml": `<worksheet ${X}><sheetData><row r="1">${s("A1", 0)}${s("B1", 1)}${s("C1", 2)}${s("D1", 3)}</row><row r="2">${s("A2", 4)}<c r="B2"><v>30</v></c>${s("C2", 5)}${s("D2", 6)}</row></sheetData></worksheet>`,
    });
    await page.getByLabel("엑셀에서 고친 파일").setInputFiles({ name: "tc.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: book });
    await page.getByText("1건을 고치고 0건을 추가했습니다").first().waitFor();
    const sheet = (await p.get()).project.tcs[1];
    check("[엑셀] .xlsx 파일의 줄바꿈과 숫자 칸도 그대로 가져온다", sheet.testData === "30" && sheet.expected === "첫 줄\n둘째 줄 & <기호>" && sheet.note === "다시 확인" && sheet.steps === two.steps, JSON.stringify([sheet.testData, sheet.expected]));
    await p.act("generateTcs", { force: true });
    await page.reload({ waitUntil: "networkidle" });
    await page.locator(".step").nth(3).click();
    const before = JSON.stringify((await p.get()).project.tcs);
    await pickFile("tc.csv", edited);
    await page.waitForTimeout(500);
    check("[엑셀] TC를 다시 만들기 전에 받은 파일은 가져오지 않는다", said.includes("다시 만들기 전에") && JSON.stringify((await p.get()).project.tcs) === before, said.split("\n")[2]);
    // (음악 화면 끝)
  } finally {
    await browser.close();
  }
  // (음악 점검 끝)
}

async function photos() {
  // ── 사진 공유 SNS와 결함 리포트 ──
  const p = await create({ name: "사진 시험", domain: "community", platforms: ["Android"], targetUrl: "", spec: "# 사진\n1. 스토리는 24시간 뒤에 사라진다.\n2. 신고가 5건 쌓이면 글을 자동으로 숨긴다.\n3. 탈퇴하면 30일 동안 보관한 뒤 모두 지운다.\n4. 차단하면 서로의 글과 댓글이 보이지 않는다.\n5. 좋아요를 한 번 더 누르면 취소된다.\n6. 아이디는 영문 소문자와 숫자, 밑줄만 쓸 수 있다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  check("[SNS] 24시간 뒤에 사라지는 글을 직전과 정각, 공유 주소로 확인", want(1, "되기 1분 전").includes("아직 보인다") && want(1, "꼭 24시간이").includes("보이지 않는다") && want(1, "공유 주소").includes("보이지 않는다"), data(1));
  check("[SNS] 신고 5건을 4건과 5건, 한 사람이 여러 번으로 확인", want(2, "사람의 신고 4건").includes("아직") && want(2, "다른 사람의 신고 5건").includes("숨긴다") && asked(2).includes("한 사람이"), `${data(2)} | ${asked(2)}`);
  check("[SNS] 보관 기간이 끝나기 전에는 남고, 끝나면 지워지는지 확인", want(3, "되기 하루 전").includes("남아 있다") && want(3, "지난 다음 날").includes("모두 지워져") && asked(3).includes("탈퇴한 뒤"), `${data(3)} | ${asked(3)}`);
  check("[SNS] 차단은 차단당한 쪽에서도 확인", want(4, "차단당한 계정").includes("보이지 않고") && want(4, "차단을 푼 뒤").includes("다시 보인다"), data(4));
  check("[SNS] 다시 누르면 취소되는 것을 빠르게 여러 번 눌러 확인", want(5, "두 번 누름").includes("처음으로") && want(5, "다섯 번").includes("1만"), data(5));
  check("[SNS] 쓸 수 있는 글자와 없는 글자를 종류별로 확인", want(6, "abc123_").includes("저장된다") && want(6, "abcABC").includes("저장되지 않고") && want(6, "가나다").includes("한글은 쓸 수 없다"), data(6));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(5).click();
    await page.getByRole("button", { name: "직접 찾은 결함 적기" }).click();
    await page.getByLabel("제목").fill("사진을 돌리면 화면이 멈춤");
    await page.getByLabel("관련 요구사항").selectOption("REQ-001");
    await page.getByLabel("재현 절차").fill("사진을 연다\n오른쪽으로 돌린다");
    await page.getByLabel("실제 결과").fill("화면이 멈춘다");
    await page.getByRole("button", { name: "추가", exact: true }).click();
    await page.getByText("QA가 직접 발견", { exact: false }).first().waitFor();
    const [d] = (await p.get()).project.defects;
    await p.act("generateTcs", { force: true });
    check("[결함] TC 없이 직접 찾은 결함을 적는다", d.title === "사진을 돌리면 화면이 멈춤" && d.reqId === "REQ-001" && d.steps.length === 2 && !(await p.get()).project.defects[0].outdated, d.tcId);
    for (const [title, severity, status] of [["사소한 것", "Trivial"], ["고친 것", "Critical", "resolved"], ["급한 것", "Critical"]]) {
      const made = (await p.act("addDefect", { patch: { title, actual: "다름" } })).project.defects[0];
      await p.act("updateDefect", { defectId: made.id, patch: { severity, ...(status && { status }) } });
    }
    const text = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=defects-md`)).text();
    const order = [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    check("[결함] 내보낸 문서는 열린 것 먼저, 심각한 것부터", order.join() === "급한 것,사진을 돌리면 화면이 멈춤,사소한 것,고친 것", order.join());
    const run = (await p.act("startManualRun", { tcIds: [(await p.get()).project.tcs[0].id] })).project.runs[0];
    await p.act("recordManual", { runId: run.id, tcId: run.tcIds[0], status: "PASS", message: "" });
    await p.act("finishManualRun", { runId: run.id });
    const html = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=report-html&runId=${run.id}`)).text();
    check("[결함] 직접 찾은 결함도 결과 리포트에 나온다", html.includes("사진을 돌리면 화면이 멈춤") && !html.includes("고친 것"));
    // (SNS 화면 끝)
  } finally {
    await browser.close();
  }
  // (SNS 점검 끝)
}

async function football() {
  // ── 축구 리그와 실행 화면 ──
  const p = await create({ name: "축구 시험", domain: "custom", domainName: "스포츠", platforms: ["Android"], targetUrl: "", spec: "# 축구\n1. 이기면 3점, 비기면 1점, 지면 0점을 준다.\n2. 승점이 같으면 골득실, 다득점 순으로 순위를 정한다.\n3. 경고 2장을 받으면 다음 경기에 나올 수 없다.\n4. 경기 시작 10분 전까지 7명이 모이지 않으면 몰수패로 처리한다.\n5. 경기 결과는 심판이 입력하고 양 팀 주장이 모두 확인해야 확정된다.\n6. 하위 2팀은 다음 시즌에 강등된다.\n7. 등번호는 1번부터 99번까지 쓸 수 있고 같은 팀에서 겹칠 수 없다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  check("[축구] 이길 때, 비길 때, 질 때를 따로 확인", of(1).length === 3 && want(1, "이기면").includes("3점") && want(1, "비기면").includes("1점") && want(1, "지면").includes("0점"), `${data(1)} | ${want(1, "비기면")}`);
  check("[축구] 승점이 같을 때 다음 기준과, 모두 같을 때를 확인", want(2, "승점은 같고 골득실은 다른").includes("골득실이 앞선") && asked(2).includes("모두 같으면"), `${data(2)} | ${asked(2)}`);
  check("[축구] '경고 2장을 받으면'을 1장과 2장으로 확인", want(3, "경고 1장").includes("아직") && want(3, "경고 2장").includes("나올 수 없다"), data(3));
  check("[축구] 정한 시각의 인원을 6명과 7명으로 확인", want(4, "10분 전에 6명").includes("몰수패") && want(4, "10분 전에 7명").includes("일어나지 않는다"), data(4));
  check("[축구] 한쪽만 확인했을 때와 거절했을 때를 확인", want(5, "한쪽만 확인").includes("아직") && asked(5).includes("거절하거나"), `${data(5)} | ${asked(5)}`);
  check("[축구] '하위 2팀'을 2번째와 3번째, 동점으로 확인", want(6, "아래에서 2번째 팀").includes("강등된다") && want(6, "아래에서 3번째 팀").includes("되지 않는다") && asked(6).includes("순위가 같으면"), `${data(6)} | ${asked(6)}`);
  check("[축구] 숫자 범위에 이어 적은 '겹칠 수 없다'도 확인", of(7).some((t) => t.expected.includes("겹칠 수 없다") && !t.expected.includes("99번")), of(7).map((t) => t.depth3).join(" / "));
  const run = (await p.act("startManualRun", { tcIds: project.tcs.map((t) => t.id) })).project.runs[0];
  for (const [i, t] of project.tcs.entries()) await p.act("recordManual", { runId: run.id, tcId: t.id, status: i === 1 ? "FAIL" : i === 2 ? "BLOCKED" : "PASS", message: i === 1 || i === 2 ? "다름" : "" });
  await p.act("finishManualRun", { runId: run.id });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(4).click();
    const all = await page.locator("tr.clickable").count();
    await page.getByLabel("실패·BLOCKED 2건만 보기").check();
    check("[실행] 결과에서 실패·BLOCKED만 모아 본다", all === project.tcs.length && (await page.locator("tr.clickable").count()) === 2, `${all}건 중 ${await page.locator("tr.clickable").count()}건`);
    // (축구 화면 끝)
    await page.getByRole("button", { name: "실패·BLOCKED 2건만 다시" }).click();
    await page.getByText("남은 TC 2건").waitFor();
    const next = (await p.get()).project.runs[0];
    check("[실행] 직접 해 본 TC도 실패한 것만 다시 한다", next.tcIds.join() === [project.tcs[1].id, project.tcs[2].id].join(), next.tcIds.join());
  } finally {
    await browser.close();
  }
  // (축구 점검 끝)
}

async function park() {
  // ── 놀이공원과 PM 문의표 ──
  const p = await create({ name: "놀이공원 시험", domain: "custom", domainName: "놀이공원", platforms: ["Android"], targetUrl: "", spec: "# 놀이공원\n1. 표는 산 날부터 1년 안에 쓸 수 있다.\n2. 만 36개월 미만은 무료로 입장한다.\n3. 연간 회원은 동반 1인까지 30% 할인받는다.\n4. 우선 탑승권은 하루에 3개 놀이기구까지 쓸 수 있다.\n5. 대기 시간은 5분마다 새로 고친다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  check("[놀이공원] '1년 안에'를 하루 차이로 확인", want(1, "1년이 되는 날").startsWith("허용된다") && want(1, "1년이 지난 다음 날").includes("허용되지 않") && asked(1).includes("다음 날") && !data(1).includes("0년"), `${data(1)} | ${asked(1)}`);
  check("[놀이공원] 무료 나이가 아니면 돈을 내면 되므로 묻지 않는다", !asked(2) && want(2, "36개월").includes("무료"), asked(2) || "묻지 않음");
  check("[놀이공원] 할인 인원을 넘으면 막지 않고 제값을 받는다", want(3, "2인").includes("나머지 1인은 제값") && !asked(3), `${data(3)} | ${want(3, "2인")}`);
  check("[놀이공원] '3개 놀이기구까지'를 3개와 4개로 확인", want(4, "3개").startsWith("허용된다") && want(4, "4개").includes("허용되지 않"), data(4));
  check("[놀이공원] 저절로 새로 고치는 값을 켜 둔 화면과 끊긴 인터넷에서 확인", want(5, "켜 둔 채").includes("대기 시간이 바뀐 값") && want(5, "끊긴").includes("마지막 값"), data(5));
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
    const page = await context.newPage();
    const first = project.analysis.questions[0];
    await p.act("answerQuestion", { qid: first.id, answer: "오류 문구를 띄웁니다" });
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(1).click();
    const box = page.locator("tbody textarea").first();
    await box.fill("오류 문구를 빨간색으로 띄웁니다");
    await page.locator("select").first().selectOption("open");
    check("[문의표] 적던 답은 '미답변만'을 골라도 사라지지 않는다", (await box.inputValue()) === "오류 문구를 빨간색으로 띄웁니다", await box.inputValue());
    await box.press("Control+Enter");
    await page.getByText("답변 저장", { exact: true }).waitFor();
    check("[문의표] Ctrl+Enter로 답을 저장", (await p.get()).project.analysis.questions[0].answer === "오류 문구를 빨간색으로 띄웁니다");
    const open = (await p.get()).project.analysis.questions.filter((q) => q.status === "open");
    await page.getByRole("button", { name: "메신저용으로 복사" }).click();
    await page.getByText(`${open.length}건 복사함`).waitFor();
    const pasted = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, "");
    check("[문의표] 미답변 문의만 메신저용 글로 복사", pasted.startsWith(`[놀이공원 시험] 기획서에서 확인할 것 ${open.length}건`) && open.every((q) => pasted.includes(q.question)) && !pasted.includes(`${first.id}.`), pasted.slice(0, 160));
    for (const q of open) await p.act("answerQuestion", { qid: q.id, answer: "\"다시 시도해 주세요\" 문구를 띄웁니다" });
    await page.reload({ waitUntil: "networkidle" });
    await page.locator(".step").nth(1).click();
    await page.locator("select").first().selectOption("open");
    check("[문의표] 남은 문의가 없으면 다음 할 일을 알린다", await page.getByText("모든 문의에 답이 있습니다").isVisible());
    // (놀이공원 화면 끝)
  } finally {
    await browser.close();
  }
  // (놀이공원 점검 끝)
}

async function meal() {
  // ── 학교 급식과 과제 관리 ──
  const p = await create({ name: "급식 시험", domain: "custom", domainName: "급식", platforms: ["Android"], targetUrl: "", spec: "# 급식\n1. 결석하면 이틀 전까지 알려야 급식비를 돌려받는다.\n2. 한 끼는 4,500원이고 셋째 자녀부터는 무료다.\n3. 식단은 영양사만 고칠 수 있다.\n4. 식단표는 매주 금요일 오후 5시에 다음 주 것이 올라온다.\n5. 남은 음식 양은 g 단위로 소수점 첫째 자리까지 적는다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  check("[급식] 말로 적은 '이틀 전까지'도 경계로 확인", want(1, "이틀 전 23:59").includes("돌려받는다") && want(1, "하루 전 00:00").includes("되지 않고") && asked(1).includes("하루 전이 되어"), `${data(1)} | ${asked(1)}`);
  check("[급식] '셋째부터'를 둘째와 셋째로 확인", want(2, "둘째 자녀").includes("아직") && want(2, "셋째 자녀").includes("무료다"), data(2));
  check("[급식] '영양사만 고칠 수'는 다른 사람으로도 확인", !want(3, "맞지 않는 계정").includes("없음") && of(3).some((t) => t.type === "예외"), data(3));
  check("[급식] 매주 정해진 시각의 1분 전과 정각", want(4, "금요일 16:59").includes("아직") && want(4, "금요일 17:00").includes("한 번") && asked(4).includes("금요일이 공휴일이면"), data(4));
  check("[급식] 소수점 자리를 넘겨 적었을 때를 묻는다", want(5, "12.3").includes("그대로") && asked(5).includes("12.34처럼"), `${data(5)} | ${asked(5)}`);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "이름 바꾸기" }).click();
    await page.getByLabel("과제 이름").fill("급식 신청 v2");
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "급식 신청 v2" }).waitFor();
    const list = await (await fetch(`${HUB}/api/projects`)).json();
    check("[과제] 이름을 바꾸면 목록에도 바뀐다", list.some((x) => x.id === p.id && x.name === "급식 신청 v2"));
    let said = "";
    page.on("dialog", (d) => { said = d.message(); d.accept(); });
    await page.route(`**/api/projects/${p.id}`, (r) => (r.request().method() === "DELETE" ? r.fulfill({ status: 500, json: { error: "디스크가 가득 찼습니다." } }) : r.continue()));
    await page.getByRole("button", { name: "삭제", exact: true }).first().click();
    const failed = page.getByText("삭제하지 못했습니다");
    await failed.waitFor();
    check("[과제] 지울 내용을 알려 주고, 못 지우면 알린다", said.includes("급식 신청 v2") && said.includes(`TC ${project.tcs.length}건`), said);
    for (let i = 0; i < 14; i++) await p.act("rename", { fields: { name: `급식 ${i}` } });
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: /이전 기록 \d+건 더 보기/ }).click();
    check("[과제] 활동 로그의 이전 기록도 볼 수 있다", (await page.locator(".events li").count()) > 14, String(await page.locator(".events li").count()));
    // (급식 화면 끝)
  } finally {
    await browser.close();
  }
  // (급식 점검 끝)
}

async function salon() {
  // ── 미용실 예약과 TC 검수 ──
  const p = await create({ domain: "booking", platforms: ["Android"], targetUrl: "", spec: "# 미용실\n1. 예약 시간 3시간 전까지 취소하면 예약금을 전액 돌려주고, 그 뒤에는 돌려주지 않는다.\n2. 마지막 예약은 문 닫기 1시간 전까지 받는다.\n3. 같은 디자이너의 같은 시간에는 한 명만 예약할 수 있다.\n4. 첫 방문 고객은 20% 할인받는다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  check("[미용실] '그 뒤에는'에 적힌 규칙을 기대 결과로 쓴다", want(1, "2시간 전").includes("돌려주지 않는다") && !want(1, "2시간 전").includes("전액") && !asked(1), want(1, "2시간 전"));
  check("[미용실] 1시간 전의 바로 뒤는 0시간 전이 아니라 59분 전", want(2, "59분 전").includes("허용되지 않") && !`${data(2)}${asked(2)}`.includes("0시간 전"), data(2));
  check("[미용실] 같은 시간에 두 사람이 동시에 예약", want(3, "동시에 예약").includes("한 명만") && data(3).includes("디자이너와 시간") && want(3, "먼저 예약한").includes("막힌다") && want(3, "취소한").includes("다시"), data(3));
  check("[미용실] 첫 방문 할인을 두 번째 방문과 취소 뒤에도 확인", want(4, "한 번 방문한").includes("혜택 없이") && asked(4).includes("첫 방문을 취소한 뒤"), `${data(4)} | ${asked(4)}`);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(3).click();
    const box = page.getByLabel("TC 검색");
    const count = () => page.locator("tr.clickable").count();
    await box.fill("REQ-003 동시에");
    check("[TC 검수] 떨어진 낱말로도 찾는다", (await count()) === 1, String(await count()));
    await box.fill("없는 낱말");
    const none = await page.getByText("조건에 맞는 TC가 없습니다").isVisible();
    await page.getByRole("button", { name: "전체 보기" }).click();
    check("[TC 검수] 찾는 TC가 없으면 알리고 전체로 돌아간다", none && (await count()) === project.tcs.length, String(await count()));
    await p.act("setTcStatus", { tcId: project.tcs[0].id, patch: { status: "reviewed" } });
    await page.reload({ waitUntil: "networkidle" });
    await page.locator(".step").nth(3).click();
    await page.getByLabel("상태 고르기").selectOption("draft");
    const left = await count();
    await page.getByLabel("상태 고르기").selectOption("reviewed");
    check("[TC 검수] 초안과 검수 완료를 나눠 본다", left === project.tcs.length - 1 && (await count()) === 1, `초안 ${left}`);
    // (미용실 화면 끝)
  } finally {
    await browser.close();
  }
  // (미용실 점검 끝)
}

async function apartment() {
  // ── 아파트 관리 ──
  const p = await create({ domain: "custom", domainName: "주거", platforms: ["Android"], targetUrl: "", spec: "# 아파트\n1. 투표율이 50%를 넘어야 안건이 통과된다.\n2. 택배함에 물건이 72시간 넘게 있으면 관리실로 옮긴다.\n3. 관리비는 매월 25일까지 내야 하고, 늦으면 하루에 0.05%씩 연체료가 붙는다.\n4. 방문 차량은 한 세대에 한 달 60시간까지 무료로 주차할 수 있다.\n5. 투표는 세대당 한 표만 할 수 있다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  check("[아파트] '50%를 넘어야'는 50%에서 안 되고 51%에서 된다", want(1, "50%").includes("허용되지 않") && want(1, "51%").startsWith("허용된다"), data(1));
  check("[아파트] 옮기지 않으면 그만인 시간은 묻지 않는다", !asked(2) && want(2, "73시간").includes("관리실로 옮긴다"), asked(2) || "묻지 않음");
  check("[아파트] 늦게 내면 막지 않고 연체료를 날짜만큼 더한다", want(3, "25일 23:59").includes("붙지 않는다") && want(3, "26일").includes("50원") && want(3, "27일").includes("100원") && asked(3).includes("공휴일"), `${data(3)} | ${asked(3)}`);
  check("[아파트] 무료 시간을 넘기면 막힌다고 단정하지 않고 묻는다", want(4, "61시간").includes("무료가 아니다") && want(4, "다음 달").includes("다시 60시간") && asked(4).includes("요금을 받는지"), `${data(4)} | ${asked(4)}`);
  check("[아파트] 세대당 한 표를 다른 가족과 동시 시도로 확인", want(5, "같은 세대의 다른 사람").includes("한 표만 남는다") && want(5, "동시에").includes("하나만"), data(5));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${HUB}/projects/new`, { waitUntil: "networkidle" });
    const stopped = await page.evaluate(() => {
      const data = new DataTransfer();
      data.items.add(new File(["# 끌기\n1. 이름은 10자까지 쓴다."], "끌어온 기획.txt"));
      const box = document.querySelector("textarea");
      return ["dragover", "drop"].every((type) => !box.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true })));
    });
    await page.waitForFunction(() => document.querySelector("textarea").value, null, { timeout: 5000 }).catch(() => {});
    const got = await page.locator("textarea").first().inputValue();
    check("[파일] 끌어다 놓은 기획서를 읽고 화면을 떠나지 않는다", stopped && got.startsWith("# 끌기") && (await page.getByPlaceholder("예: 회원가입").inputValue()) === "끌어온 기획", got.slice(0, 40));
  } finally {
    await browser.close();
  }
  // (아파트 점검 끝)
}

async function blood() {
  // ── 헌혈 예약 ──
  const p = await create({ domain: "health", platforms: ["Android"], targetUrl: "", spec: "# 헌혈\n1. 체중이 남자는 50kg, 여자는 45kg 이상이어야 한다.\n2. 전혈 헌혈을 하면 8주 뒤부터 다시 헌혈할 수 있다.\n3. 해외에서 돌아온 지 4주가 지나지 않으면 예약할 수 없다.\n4. 예약 시간보다 15분 늦으면 자동으로 취소된다.\n5. 문진표는 헌혈 당일에만 작성할 수 있다.\n6. 예약 하루 전 오후 6시에 확인 문자를 보낸다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  check("[헌혈] 남자와 여자의 기준을 섞지 않는다", want(1, "여자 45kg").startsWith("허용된다") && want(1, "남자 45kg").includes("허용되지 않는다") && want(1, "남자 49kg").includes("허용되지 않고") && asked(1).includes("남자 49kg"), data(1));
  check("[헌혈] 기다려야 하는 기간의 하루 전과 되는 날", want(2, "8주가 되기 하루 전").includes("막히고") && want(3, "꼭 4주가 된 때").startsWith("허용된다"), `${data(2)} | ${data(3)}`);
  check("[헌혈] 15분 늦으면을 14분과 15분으로", want(4, "14분 늦은").includes("아직") && want(4, "15분 늦은").includes("취소된다"), data(4));
  check("[헌혈] 당일에만 되는 것은 전날과 다음 날에 막힌다", want(5, "전날 23:59").includes("막히고") && want(5, "당일 23:59").startsWith("허용된다") && want(5, "다음 날").startsWith("막힌다"), data(5));
  check("[헌혈] 보낼 시각이 지난 뒤에 잡은 예약을 묻는다", asked(6).includes("오후 6시가 지난 뒤에 잡은 예약은") && want(6, "취소한 사람").includes("받지 않는다"), asked(6));
  // 과제가 많을 때 찾아서 열고 돌아오기
  const extra = [];
  for (let i = 0; i < 6; i++) extra.push(await create({ name: `찾기 시험 ${i}`, spec: "# 가\n1. 이름은 10자까지 쓴다." }));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(HUB, { waitUntil: "networkidle" });
    await page.getByLabel("과제 검색").fill("찾기 시험 3");
    await page.getByLabel("정렬").selectOption("name");
    await page.getByRole("link", { name: "찾기 시험 3" }).click();
    await page.waitForURL(/projects/);
    await page.goBack();
    const box = page.getByLabel("과제 검색");
    await box.waitFor();
    await page.getByRole("link", { name: "찾기 시험 3" }).waitFor();
    check("[첫 화면] 과제를 열었다가 돌아와도 검색과 정렬이 그대로", (await box.inputValue()) === "찾기 시험 3" && (await page.getByLabel("정렬").inputValue()) === "name" && (await page.locator("tr.clickable").count()) === 1, await box.inputValue());
  } finally {
    await browser.close();
  }
  // (헌혈 점검 끝)
}

async function support() {
  // ── 고객센터 상담: 닫은 결함이 다시 실패할 때 ──
  const p = await create({ domain: "saas", platforms: ["Android"], targetUrl: "", spec: "# 상담\n1. 욕설을 3번 하면 상담을 끝낼 수 있다.\n2. 대기 인원이 20명을 넘으면 예상 대기 시간을 보여 준다.\n3. 상담원이 3분 동안 답하지 않으면 다른 상담원에게 넘긴다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  const fail = async (message) => {
    const run = (await p.act("startManualRun", { tcIds: [project.tcs[0].id] })).project.runs[0];
    await p.act("recordManual", { runId: run.id, tcId: project.tcs[0].id, status: "FAIL", message });
    return (await p.act("finishManualRun", { runId: run.id })).project;
  };
  const first = (await fail("상담이 끝나지 않음")).defects[0];
  await p.act("updateDefect", { defectId: first.id, patch: { status: "resolved" } });
  const again = await fail("상담이 끝나지 않음");
  const report = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=report-html&runId=${again.runs[0].id}`)).text();
  const closed = (await p.act("updateDefect", { defectId: first.id, patch: { status: "resolved" } })).project.defects[0];
  check("[상담] 해결로 닫은 결함이 다시 실패하면 재발로 알린다", again.defects.length === 1 && again.defects[0].reopenedRunId === again.runs[0].id && report.includes("해결 뒤 다시 발생") && !closed.reopenedRunId, again.defects[0].status);
  await p.act("updateDefect", { defectId: first.id, patch: { status: "dismissed" } });
  const fresh = (await fail("상담이 끝나지 않음")).defects;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(5).click();
    const hint = page.getByText("전에 기각했습니다");
    await hint.waitFor();
    check("[상담] 전에 기각한 것과 같은 실패라고 알려 준다", fresh.length === 2 && fresh[0].waivedId === first.id && (await hint.innerText()).includes("그때와 같습니다"), await hint.innerText());
  } finally {
    await browser.close();
  }
  check("[상담] '3번 하면'을 2번과 3번으로 나눠 확인", want(1, "욕설을 2번").includes("아직") && want(1, "욕설을 3번").includes("끝낼 수 있다"), data(1));
  check("[상담] 보여 주지 않으면 그만인 값은 묻지 않는다", !asked(2).includes("20명") && data(2).includes("21명"), asked(2) || "묻지 않음");
  check("[상담] 답하면 기다리는 시간을 다시 센다", want(3, "2분째에 한 번 답").includes("마지막 답부터 3분이"), data(3));
  // (상담 점검 끝)
}

async function cafe() {
  // ── 카페 멤버십 + 정책 문서 ──
  const p = await create({ domain: "commerce", platforms: ["Android"], targetUrl: "", spec: "# 카페\n1. 쿠폰은 발급일로부터 30일 동안 쓸 수 있다.\n2. 1년 동안 30잔 이상 마시면 골드 등급이 된다.\n3. 스탬프 10개를 모으면 무료 음료 쿠폰을 준다.\n4. 생일 쿠폰은 생일 7일 전에 발급한다.\n5. 매장이 문을 닫으면 앱 주문을 받지 않는다.", policy: "- 쿠폰 유효기간은 발급일로부터 60일이다." });
  const clash = (await p.act("analyze")).project.analysis.questions.find((q) => q.category === "정책 충돌");
  await p.act("answerQuestion", { qid: clash.id, answer: "정책이 맞아요" });
  await p.act("design");
  const project = (await p.act("generateTcs", { force: true })).project;
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  check("[카페] 정책이 맞다고 답하면 값만 바뀌고 경계값은 남는다", project.design.requirements[0].description === "쿠폰은 발급일로부터 60일 동안 쓸 수 있다." && data(1) === "59일 / 60일 / 61일", data(1));
  check("[카페] 1년 동안 30잔은 기간과 수를 함께 확인", want(2, "안에 29잔").includes("일어나지 않는다") && want(2, "오래된 1잔").includes("세지 않아") && !data(2).includes("하루 전") && !asked(2).includes("29잔"), data(2));
  check("[카페] 스탬프를 넘겨 모으면 남은 것이 사라지지 않는다", want(3, "9개에서 한 번에 2개").includes("남은 1개가") && want(3, "스탬프 20개").includes("두 번"), data(3));
  check("[카페] 생일 7일 전 발급을 하루 앞뒤와 날짜 변경으로 확인", data(4).includes("8일, 7일, 6일") && data(4).includes("변경한 대상"), data(4));
  check("[카페] 주문하는 도중에 매장이 닫힌 경우도 확인", want(5, "닫힌 뒤").includes("결제되지 않는다") && !data(5).includes("1초 안에"), data(5));
  // (카페 점검 끝)
}

async function scooter() {
  // ── 공유 킥보드 ──
  const p = await create({ domain: "mobility", platforms: ["Android"], targetUrl: "", spec: "# 킥보드\n1. 밤 10시부터 새벽 6시까지는 기본 요금이 1,500원이다.\n2. 잠금 해제 요금은 1,000원이고, 1분마다 150원씩 붙는다.\n3. 최고 속도는 시속 25km이며, 어린이 보호구역에서는 시속 15km로 줄어든다.\n4. 만 16세 이상이고 면허를 등록한 사람만 빌릴 수 있다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  check("[킥보드] 밤 요금 시간 밖은 이용 금지가 아니라 평소 요금", want(1, "21:59").includes("평소 요금") && want(1, "05:59").includes("1,500원") && !data(1).includes("허용되지") && asked(1).includes("도중에 22시가 되면"), asked(1));
  check("[킥보드] 기본 요금에 1분마다 붙는 금액을 계산", want(2, "10분 이용").startsWith("2,500원") && want(2, "1분 이용").startsWith("1,150원"), data(2));
  check("[킥보드] 구역 안팎과 드나들 때의 속도를 나눠 확인", want(3, "안에서 끝까지").includes("15km") && want(3, "밖에서 끝까지").includes("25km") && want(3, "들어간 순간").includes("갑자기 멈추지"), data(3));
  check("[킥보드] 나이는 맞지만 면허가 없는 사람도 확인", want(4, "면허를 등록하지 않은 사람").includes("허용되지 않고") && data(4).includes("15세"), data(4));
  await p.act("startManualRun");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator("button", { hasText: "④ 실행" }).click();
    const title = page.locator(".panel h3").first();
    await page.getByRole("row", { name: "TC-003 열기" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: /TC-003/ }).waitFor();
    check("[킥보드] 수동 실행의 TC를 키보드로 연다", (await title.innerText()).startsWith("TC-003"), await title.innerText());
    const [list, panel] = [await page.locator(".table-wrap.fit").boundingBox(), await page.locator(".grid2 > .panel").last().boundingBox()];
    check("[킥보드] 휴대폰 너비에서는 목록 아래에 기록란", panel.y >= list.y + list.height && panel.width > 300, `${Math.round(panel.width)}px`);
    // (킥보드 화면 끝)
  } finally {
    await browser.close();
  }
  // (킥보드 점검 끝)
}

async function childcare() {
  // ── 어린이집 알림장 ──
  const p = await create({ domain: "custom", domainName: "보육", platforms: ["Android"], targetUrl: "", spec: "# 알림장\n1. 사진은 한 번에 30장까지 올릴 수 있고, 다른 아이 얼굴은 흐리게 처리한다.\n2. 등원하면 보호자에게 5분 이내에 알림을 보낸다.\n3. 알림장은 퇴소 후 1년 동안 보관하고 삭제한다.\n4. 공지를 읽지 않은 보호자에게 24시간 뒤 다시 알린다." });
  const { project, design } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const data = (n) => of(n).map((t) => t.testData).join(" / ");
  const want = (n, v) => of(n).find((t) => t.testData.includes(v))?.expected ?? "없음";
  check("[알림장] 숫자 조건 뒤에 이어 적힌 규칙도 확인", design.gate.score === 100 && of(1).some((t) => t.type === "기능" && t.expected === "다른 아이 얼굴은 흐리게 처리한다") && of(1).length === 4, of(1).map((t) => t.depth3).join(" / "));
  check("[알림장] '5분 이내에 알림을 보낸다'는 넣는 값이 아니라 걸린 시간", of(2).length > 0 && !data(2).includes("6분") && of(2).some((t) => t.expected.includes("5분 이내에 끝난다")), data(2));
  check("[알림장] 1년 보관은 0년이 아니라 하루 전과 다음 날로", !data(3).includes("0년") && want(3, "하루 전").includes("적용된다") && want(3, "다음 날").includes("지나"), data(3));
  check("[알림장] 그 사이에 읽은 사람에게는 다시 알리지 않는다", want(4, "24시간 안에 한 보호자").includes("다시 알리지 않는다") && want(4, "24시간이 지나도").includes("한 번"), data(4));
  // (알림장 점검 끝)
}

async function subscription() {
  // ── 정기배송: 수동 실행 화면 ──
  const p = await create({ domain: "commerce", platforms: ["Android"], targetUrl: "", spec: "# 정기배송\n1. 건너뛰기는 연속 2회까지만 할 수 있다.\n2. 결제에 실패하면 다음 날 다시 결제하고, 3회 모두 실패하면 구독을 일시정지한다.\n3. 첫 구독은 30% 할인하고, 두 번째 배송부터는 10% 할인한다.\n4. 배송지를 바꾸면 다음 배송부터 적용된다." });
  const { project } = await pipeline(p);
  const data = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`).map((t) => t.testData).join(" / ");
  const want = (n, v) => project.tcs.find((t) => t.reqId === `REQ-00${n}` && t.testData.includes(v))?.expected ?? "없음";
  await p.act("startManualRun");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const note = page.locator("textarea").first();
    const open = async () => { await page.goto(`${HUB}/projects/${p.id}`); await page.locator("button", { hasText: "④ 실행" }).click(); await note.waitFor(); await page.waitForTimeout(300); };
    const click = (name) => page.getByRole("button", { name, exact: true }).click();
    await open();
    await note.fill("건너뛰기 버튼이 눌리지 않음");
    await open();
    const again = await note.inputValue();
    await click("FAIL");
    await page.getByRole("heading", { name: /TC-002/ }).waitFor();
    await open();
    await page.locator("tr", { hasText: "TC-003" }).click();
    check("[정기배송] 적던 실제 결과가 새로고침 뒤에도 남고, 기록하면 비워진다", again === "건너뛰기 버튼이 눌리지 않음" && (await note.inputValue()) === "" && (await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("qa-hub:memo")).length)) === 0, again);
    await click("BLOCKED");
    await page.keyboard.type("결제 수단 없음");
    check("[정기배송] 비운 채 BLOCKED를 누르면 바로 적을 수 있게 입력란으로", (await note.inputValue()) === "결제 수단 없음", await note.inputValue());
    // (정기배송 화면 끝)
  } finally {
    await browser.close();
  }
  check("[정기배송] 3회 모두 실패와 마지막 성공을 나눠 확인", want(2, "2회 실패하고 3회째에 성공").includes("일어나지 않는다") && want(2, "3회 모두 실패").includes("일시정지"), data(2));
  check("[정기배송] 첫 번째와 두 번째부터의 할인을 나눠 확인", want(3, "첫 구독").includes("7,000원") && want(3, "세 번째").includes("9,000원"), data(3));
  check("[정기배송] 진행 중인 배송과 다음 배송을 나눠 확인", want(4, "이번 배송이 시작된 뒤").includes("바꾸기 전 값") && want(4, "처음 오는 배송").includes("바꾼 값"), data(4));
  check("[정기배송] 연속 한도는 끊었다가 다시 셀 때도 확인", data(1).includes("한 번 쉬고 다시 2회") && data(1).includes("3회"), data(1));
  // (정기배송 점검 끝)
}

async function kiosk() {
  // ── 매장 키오스크 ──
  const lines = ["한 번에 최대 20개까지 주문할 수 있다.", "카드 결제에 3번 실패하면 직원 호출 화면을 띄운다.", "주류를 담으면 성인 인증을 해야 결제할 수 있다.", "60초 동안 화면을 만지지 않으면 처음 화면으로 돌아간다.", "영업 종료 30분 전부터는 주문을 받지 않는다."];
  const spec = (list) => "# 키오스크\n" + list.map((x, i) => `${i + 1}. ${x}`).join("\n");
  const p = await create({ domain: "commerce", platforms: ["Web"], targetUrl: "", spec: spec(lines) });
  const { project } = await pipeline(p);
  const data = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`).map((t) => t.testData).join(" / ");
  const asked = (n) => project.analysis.questions.filter((q) => q.reqRef === `REQ-00${n}`).map((q) => q.question).join(" / ");
  // 마침표와 띄어쓰기만 다듬은 요구사항은 답변과 검수가 풀리지 않아야 한다
  await p.act("answerQuestion", { qid: project.analysis.questions.find((q) => q.reqRef === "REQ-001").id, answer: "담기 버튼이 비활성화됩니다" });
  await p.act("design");
  let v = (await p.act("generateTcs", { force: true })).project;
  await p.act("setTcStatus", { tcId: "*", tcIds: v.tcs.filter((t) => ["REQ-001", "REQ-002"].includes(t.reqId)).map((t) => t.id), patch: { status: "reviewed" } });
  await p.act("reviseSpec", { spec: spec(["한 번에 최대 20개까지  주문할 수 있다", lines[1].replace("3번", "5번"), ...lines.slice(2)]), policy: v.policy });
  await p.act("design");
  v = (await p.act("generateTcs", { force: true })).project;
  const kept = v.tcs.filter((t) => t.reqId === "REQ-001");
  check("[키오스크] 마침표·띄어쓰기만 바뀌면 답변과 검수를 이어받는다", v.analysis.questions.some((q) => q.reqRef === "REQ-001" && q.answer === "담기 버튼이 비활성화됩니다") && kept.length > 0 && kept.every((t) => t.status === "reviewed") && v.tcs.filter((t) => t.reqId === "REQ-002").every((t) => t.status !== "reviewed"), kept.map((t) => t.status).join(", "));
  check("[키오스크] 성인 인증을 로그인으로 읽지 않는다", data(3).includes("미성년자") && !data(3).includes("비밀번호"), data(3));
  check("[키오스크] 평소대로인 값의 안내 문구를 묻지 않는다", !asked(2).includes("2번") && !asked(5).includes("31분") && asked(1).includes("21개"), asked(1));
  check("[키오스크] 끝나기 직전에 만지면 시간을 다시 센다", data(4).includes("59초째에 한 번 조작") && data(4).includes("60초"), data(4));
  // (키오스크 점검 끝)
}

async function budget() {
  // ── 가계부 ──
  const p = await create({ domain: "finance", platforms: ["Android"], targetUrl: "", spec: "# 가계부\n1. 한 달 예산의 80%를 쓰면 경고 알림을, 100%를 넘으면 초과 알림을 보낸다.\n2. 매달 말일에 고정 지출이 자동으로 등록된다.\n3. 이번 달 지출은 지난달 같은 날짜까지의 지출과 비교해 보여 준다.\n4. 외화 지출은 원화로 바꾸고 소수점은 반올림한다." });
  const { project } = await pipeline(p);
  const at = (n, v) => project.tcs.find((t) => t.reqId === `REQ-00${n}` && t.testData.includes(v))?.expected ?? "없음";
  const data = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`).map((t) => t.testData).join(" / ");
  check("[가계부] 80% 경고와 100% 초과를 단계로 나눠 확인", at(1, "79%").includes("아무 일도") && project.tcs.some((t) => t.testData === "80%" && t.expected.includes("경고 알림")) && project.tcs.some((t) => t.testData === "100%" && t.expected.includes("초과 알림\"은 아직")) && at(1, "101%").includes("초과 알림"), data(1));
  check("[가계부] 달마다 다른 말일", at(2, "2월 29일(윤년)").includes("한 번씩") && at(2, "말일 전날").includes("아직"), data(2));
  check("[가계부] 지난달에 없는 날짜를 묻는다", at(3, "4월 15일").includes("3월 15일까지") && project.analysis.questions.some((q) => q.reqRef === "REQ-003" && q.question.includes("3월 31일")), data(3));
  check("[가계부] 소수점 반올림을 실제 금액으로", at(4, "1,234.5원").startsWith("1,235원") && at(4, "1,234.4원").startsWith("1,234원"), data(4));
  // (가계부 점검 끝)
}

async function messenger() {
  // ── 메신저 ──
  const p = await create({ domain: "community", platforms: ["Android"], targetUrl: "", spec: "# 메신저\n1. 채팅방을 나가면 대화 내용이 모두 삭제되고 복구할 수 없다.\n2. 안 읽은 메시지가 100개를 넘으면 99+로 표시한다.\n3. 인터넷이 끊기면 메시지를 보관했다가 다시 연결되면 순서대로 보낸다.\n4. 차단한 사람이 보낸 메시지는 보이지 않는다.\n5. 알림이 99개를 넘으면 99+로 표시한다." });
  const { project } = await pipeline(p);
  const at = (n, v) => project.tcs.find((t) => t.reqId === `REQ-00${n}` && t.testData.includes(v))?.expected ?? "없음";
  const data = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`).map((t) => t.testData).join(" / ");
  check("[메신저] 되돌릴 수 없는 동작을 막힌 동작으로 읽지 않는다", !project.tcs.some((t) => t.reqId === "REQ-001" && t.expected.includes("막히고")) && at(1, "려고 할 때").includes("다시 묻고") && at(1, "실제로 한").includes("삭제되고"), data(1));
  const plus = project.analysis.questions.filter((q) => ["REQ-002", "REQ-005"].includes(q.reqRef));
  check("[메신저] 100개 초과와 99+가 어긋난 것만 묻는다", plus.length === 1 && plus[0].reqRef === "REQ-002" && plus[0].question.includes("100개일 때"), plus.map((q) => q.question).join(" / "));
  check("[메신저] 끊겼다가 연결되면 순서대로 한 번씩만", at(3, "3건을 처리한 뒤").includes("한 번씩만") && at(3, "껐다 켠 뒤").includes("사라지지 않고"), data(3));
  check("[메신저] 차단 중과 해제 뒤를 나눠 확인", at(4, "차단한 사람이 새로 보낸").includes("보이지 않는다") && at(4, "차단을 푼 뒤").includes("다시 보인다"), data(4));
  // (메신저 점검 끝)
}

async function approval() {
  // ── 전자결재 ──
  const p = await create({ domain: "saas", targetUrl: "", spec: "# 전자결재\n1. 첨부 파일은 개당 20MB, 최대 5개까지 올릴 수 있다.\n2. 상신한 문서는 첫 결재 전까지만 회수할 수 있다.\n3. 승인이 끝난 문서는 PDF로만 내려받을 수 있다.\n4. 본인이 올린 문서는 본인이 승인할 수 없다." });
  const { project } = await pipeline(p);
  const at = (n, v) => project.tcs.find((t) => t.reqId === `REQ-00${n}` && t.testData.startsWith(v))?.expected ?? "없음";
  const data = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`).map((t) => t.testData).join(" / ");
  check("[결재] 개당 20MB와 최대 5개를 모두 확인", at(1, "20MB").startsWith("허용된다") && at(1, "21MB").includes("허용되지 않고") && at(1, "6개").includes("허용되지 않고"), data(1));
  check("[결재] 첫 결재 전과 뒤를 나눠 확인", at(2, "첫 결재가 일어나기 직전").startsWith("허용된다") && at(2, "첫 결재가 끝난 직후").includes("허용되지 않고") && project.analysis.questions.some((q) => q.reqRef === "REQ-002" && q.question.includes("첫 결재 뒤")), data(2));
  check("[결재] PDF로만 내려받기", at(3, "PDF 형식으로").includes("내용이 화면과 같다") && at(3, "PDF 말고").includes("막힌다"), data(3));
  check("[결재] 자기 문서를 자기가 승인하는 데이터", at(4, "문서 하나와, 그 문서를 올린 계정").includes("막히고"), data(4));
  // (전자결재 점검 끝)
}

async function medicine() {
  // ── 복약 알림: 반복 알림, 3일치, 자정, 시간대, 볼 수만 있는 권한 ──
  const p = await create({ domain: "health", platforms: ["Android"], targetUrl: "", spec: "# 복약\n1. 30분 안에 확인하지 않으면 10분 간격으로 3번 더 알린다.\n2. 남은 약이 3일치 이하이면 재구매 알림을 보낸다.\n3. 복용 기록은 당일 자정까지만 고칠 수 있다.\n4. 해외에서는 현지 시각을 기준으로 알림을 보낸다.\n5. 보호자는 가족의 복용 기록을 볼 수 있지만 고칠 수는 없다.\n6. 휴대폰이 무음이어도 알림 소리가 난다.\n7. 14세 미만은 보호자 동의가 있어야 가입할 수 있다." });
  const { project } = await pipeline(p);
  const at = (n, v) => project.tcs.find((t) => t.reqId === `REQ-00${n}` && t.testData.startsWith(v))?.expected ?? "없음";
  const data = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`).map((t) => t.testData).join(" / ");
  check("[복약] 반복 알림이 3번에서 멈추는지", at(1, "아무것도 하지 않고 40분").includes("3번까지만") && !at(1, "29분").includes("제한"), at(1, "29분"));
  check("[복약] '3일치 이하'를 날수로 읽는다", at(2, "3일치").startsWith("조건에 해당") && at(2, "4일치").includes("일어나지 않는다"), data(2));
  check("[복약] 당일 자정과 시간대", at(3, "당일 23:59").startsWith("허용된다") && at(3, "다음 날 00:00").includes("허용되지 않고") && at(4, "한국은").includes("현지 날짜"), data(3));
  check("[복약] 볼 수는 있고 고칠 수는 없다", at(5, "보호자 계정으로 가족의 복용 기록을 볼").includes("볼 수 있다") && at(5, "보호자 계정으로 고칠").includes("고칠 수 없고") && at(6, "휴대폰 설정: 무음").startsWith("알림 소리가 난다"), data(5));
  check("[복약] 14세 미만만 보호자 동의가 필요하다", at(7, "13세, 보호자 동의 없음").includes("가입할 수 없다") && at(7, "14세").includes("보호자 동의 없이도 가입할 수 있다") && !project.analysis.questions.some((q) => q.reqRef === "REQ-007"), data(7));
}

async function ticket() {
  // ── 공연 예매: 취소 수수료표, 시작 전 마감, 한 가지 방법으로만 ──
  const run = async (lines) => {
    const p = await create({ domain: "booking", targetUrl: "", spec: "# 예매\n" + lines.map((l, i) => `${i + 1}. ${l}`).join("\n") });
    const { project } = await pipeline(p);
    return { p, project, at: (n, v) => project.tcs.find((t) => t.reqId === `REQ-00${n}` && t.testData === v)?.expected ?? "없음", data: (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`).map((t) => t.testData).join(" / ") };
  };
  const a = await run(["취소 수수료는 공연 10일 전까지 무료, 9일 전부터 7일 전까지 10%, 6일 전부터 1일 전까지 30%이다.", "공연 당일에는 취소할 수 없다.", "예매는 공연 시작 1시간 전에 마감된다.", "휠체어석은 전화로만 예매할 수 있다.", "결제 금액이 0원이면 결제 단계를 건너뛴다.", "대기 순번이 되면 5분 안에 입장해야 하고, 지나면 맨 뒤로 간다."]);
  check("[공연] 취소 수수료표를 구간마다 확인", a.at(1, "공연 10일 전").includes("무료") && a.at(1, "공연 9일 전").includes("10%로") && a.at(1, "공연 7일 전").includes("10%로") && a.at(1, "공연 6일 전").includes("30%로") && a.at(1, "공연 당일").includes("취소할 수 없다"), a.data(1));
  check("[공연] 당일 규칙이 따로 있으면 수수료표를 묻지 않는다", !a.project.analysis.questions.some((q) => q.reqRef === "REQ-001"));
  check("[공연] 시작 1시간 전 마감, 전화로만, 0원", a.at(3, "공연 시작 1시간 1분 전").includes("아직") && a.at(3, "정확히 공연 시작 1시간 전").includes("마감되어") && a.at(4, "전화 말고 다른 방법으로 예매 시도").includes("전화로 예매하라는") && a.at(5, "결제 금액 1원").includes("일어나지 않는다") && a.at(6, "6분").includes("맨 뒤로"), a.data(4));
  const b = await run(["환불은 7일 전까지 전액, 6~3일 전 50%, 당일 불가이다.", "예약은 3일 전부터 1일 전까지 할 수 있다."]);
  const asked = b.project.analysis.questions.find((q) => q.reqRef === "REQ-001" && q.category === "경계값")?.question ?? "없음";
  check("[공연] '6~3일 전' 표기와 표에 빠진 날을 묻는다", b.at(1, "6일 전").includes("50%로") && b.at(1, "당일").includes("되지 않는다") && asked.includes("2일 전부터 1일 전") && b.data(2).includes("3일 전"), asked);
  await b.p.act("answerQuestions", { answers: [{ qid: b.project.analysis.questions[0].id, answer: "아직 논의 중이에요" }] });
  const csv = await (await fetch(`${HUB}/api/projects/${b.project.id}/export?type=questions-csv`)).text();
  check("[공연] 문의표 CSV에도 '다시 확인'으로 나온다", csv.includes("논의 중이에요,다시 확인"));
}

async function auction() {
  // ── 온라인 경매: 다른 값과의 차이, 마감 직전, 못 미친 목표 ──
  const p = await create({ domain: "commerce", targetUrl: "", spec: "# 경매\n1. 입찰 금액은 현재가보다 1,000원 이상 높아야 한다.\n2. 마감 5분 전에 입찰이 들어오면 마감이 5분 연장된다.\n3. 최저 낙찰가에 도달하지 못하면 유찰된다.\n4. 판매자는 자신의 상품에 입찰할 수 없다." });
  const { project } = await pipeline(p);
  const at = (n, v) => project.tcs.find((t) => t.reqId === `REQ-00${n}` && t.testData === v)?.expected ?? "없음";
  check("[경매] '현재가보다 1,000원 이상'은 차이로 읽는다", at(1, "현재가보다 999원 높은 값").includes("허용되지 않고") && at(1, "현재가보다 1,000원 높은 값").startsWith("허용된다") && at(1, "현재가와 같은 값").includes("허용되지 않는다"), project.tcs.filter((t) => t.reqId === "REQ-001").map((t) => t.testData).join(" / "));
  check("[경매] 마감 5분 전의 경계와 다시 연장", at(2, "마감 5분 1초 전").includes("일어나지 않는다") && at(2, "정확히 마감 5분 전").startsWith("조건에 해당") && at(2, "마감 1초 뒤").includes("일어나지 않는다") && at(2, "한 번 늘어난 뒤, 새 마감 1초 전").includes("다시 늘어난다"), project.tcs.filter((t) => t.reqId === "REQ-002").map((t) => t.testData).join(" / "));
  check("[경매] 최저가에 못 미쳤을 때만 유찰", at(3, "최저 낙찰가에 조금 모자란 상태").startsWith("조건에 해당") && at(3, "최저 낙찰가에 꼭 맞는 상태").includes("일어나지 않는다"));
  check("[경매] 자기 상품에 입찰하는 데이터", at(4, "판매자 계정과 그 사람의 상품").includes("막히고"));
}

async function meetingRoom() {
  // ── 회의실 예약: PM이 실제로 쓰는 말로 답했을 때 ──
  const p = await create({ domain: "saas", targetUrl: "", spec: "# 회의실 예약\n1. 한 번에 최대 3시간까지 예약할 수 있다.\n2. 예약은 최대 2주 전부터 할 수 있다.\n3. 반복 예약은 최대 12회까지 만들 수 있다.\n4. 참석자는 최대 30명까지 초대할 수 있다.\n5. 노쇼가 3번 쌓이면 예약할 수 없다.\n6. 앱을 강제로 종료해도 작성 중인 예약이 유지된다." });
  const { questions } = (await p.act("analyze")).project.analysis;
  const q = (n) => questions.find((x) => x.reqRef === `REQ-00${n}` && x.category === "경계값").id;
  const { project: answered } = await p.act("answerQuestions", { answers: [
    { qid: q(1), answer: '4시간으로 늘리고, 넘으면 "최대 4시간까지 예약할 수 있어요" 띄워 주세요' },
    { qid: q(2), answer: "예약 버튼이 눌리지 않게 막아 주세요" },
    { qid: q(3), answer: "넵 확인했습니다!" },
    { qid: q(4), answer: "아직 논의 중이에요" },
  ] });
  const state = (n) => answered.analysis.questions.find((x) => x.id === q(n)).status;
  check("[회의실] '넵'과 '논의 중'은 답변으로 치지 않는다", [1, 2, 3, 4].map(state).join() === "answered,answered,open,open", [1, 2, 3, 4].map(state).join());
  await p.act("design");
  const { design, tcs } = (await p.act("generateTcs", { force: true })).project;
  const at = (n, s) => tcs.find((t) => t.reqId === `REQ-00${n}` && t.testData.startsWith(s))?.expected ?? "없음";
  check("[회의실] '4시간으로 늘리고'라고 답하면 기준 값이 바뀐다", design.requirements[0].description.includes("최대 4시간까지") && at(1, "4시간").startsWith("허용된다") && at(1, "5시간").includes("띄워 주세요"), at(1, "5시간"));
  check("[회의실] '예'로 시작하는 답변을 버리지 않는다", at(2, "3주 전").includes("예약 버튼이 눌리지 않게"), at(2, "3주 전"));
  check("[회의실] 정해지지 않은 답변은 설계에 넣지 않는다", !JSON.stringify([design, tcs]).match(/논의 중|확인했습니다/));
  check("[회의실] 3번 쌓이면의 경계와 웹에서의 종료", at(5, "2번").includes("받지 않는다") && at(5, "3번").startsWith("조건에 해당") && at(6, "브라우저 탭을 닫고") !== "없음", tcs.filter((t) => t.reqId === "REQ-006").map((t) => t.testData).join(" / "));
}

async function delivery() {
  // ── 음식 배달: 구간 요금 계산, 할인 전 금액 기준, 기기 권한, 상황이 적힌 규칙 ──
  const p = await create({ domain: "commerce", targetUrl: "", platforms: ["Android", "iOS"], spec: "# 배달\n1. 최소 주문 금액은 15,000원이며, 쿠폰 할인 전 금액을 기준으로 한다.\n2. 배달비는 거리 2km까지 3,000원이고 이후 500m마다 500원이 추가된다.\n3. 조리가 시작되면 주문을 취소할 수 없다.\n4. 품절된 메뉴는 장바구니에 담을 수 없다.\n5. 한 번에 한 가게의 메뉴만 담을 수 있으며, 다른 가게 메뉴를 담으면 기존 장바구니를 비울지 묻는다.\n6. 위치 권한을 거부하면 주소를 직접 입력한다.\n7. 앱을 강제로 종료해도 장바구니가 유지된다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}` && t.platform === "iOS");
  const at = (n, s) => of(n).find((t) => t.testData.startsWith(s))?.expected ?? "없음";
  check("[배달] 구간마다 배달비를 계산", at(2, "2,000m").startsWith("3,000원이다") && at(2, "2,500m").startsWith("3,500원이다") && at(2, "3,000m").startsWith("4,000원이다") && at(2, "2,001m").includes("PM 확인"), at(2, "3,000m"));
  check("[배달] 할인 전 금액으로 최소 주문을 판단", at(1, "할인 전 15,000원").includes("허용된다"), at(1, "할인 전 15,000원"));
  check("[배달] 막혀야 하는 상태와 상황을 적어 준다", at(3, '"조리가 시작되면"') !== "없음" && at(4, "품절된 메뉴") !== "없음" && at(5, "상황: 다른 가게 메뉴를 담으면") !== "없음", [3, 4, 5].map((n) => of(n)[0]?.testData).join(" / "));
  check("[배달] 위치 권한은 사용자 역할이 아니라 기기 권한", of(6).some((t) => t.depth3 === "거부했다가 다시 허용") && !project.analysis.questions.some((q) => q.question.includes("역할별")));
  check("[배달] 앱을 종료한 뒤의 유지", of(7).length === 2 && at(7, "작업 목록에서").startsWith("장바구니가 유지된다"));
}

async function lecture() {
  // ── 온라인 강의: 넘었을 때의 동작이 적힌 제한, 문제 수, 함께 걸린 조건, 남는 점수 ──
  const p = await create({ domain: "education", targetUrl: "", spec: "# 온라인 강의\n1. 동시에 2대까지 재생할 수 있고, 3대째 재생하면 먼저 재생하던 기기가 멈춘다.\n2. 퀴즈는 10문제 중 7문제 이상 맞히면 통과한다.\n3. 퀴즈는 3번까지 다시 풀 수 있으며 가장 높은 점수를 반영한다.\n4. 수강 시작 후 7일 이내이고 진도율이 10% 미만이면 전액 환불한다.\n5. 최종 점수는 마지막 점수를 반영한다.\n6. 로그인은 4회까지 시도할 수 있고, 다섯 회째 실패하면 잠긴다." });
  const { project } = await pipeline(p);
  const at = (n, s) => project.tcs.find((t) => t.reqId === `REQ-00${n}` && t.testData.startsWith(s));
  check("[강의] 3대째의 동작이 적혀 있으면 그대로 기대하고 묻지 않는다", !!at(1, "3대")?.expected.includes("적용된다: 3대째 재생하면 먼저") && !!at(6, "5회")?.expected.includes("다섯 회째 실패하면 잠긴다") && !project.analysis.questions.some((q) => q.category === "경계값" && ["REQ-001", "REQ-006"].includes(q.reqRef)), at(1, "3대")?.expected);
  check("[강의] 문제 수의 경계", ["6문제", "7문제", "8문제"].every((v) => at(2, v)) && !!at(2, "6문제")?.expected.includes("일어나지 않는다"), at(2, "6문제")?.expected);
  check("[강의] 여러 번 풀었을 때 남는 점수", !!at(3, "70점, 90점")?.expected.startsWith("90점이 남는다") && !!at(5, "70점, 90점")?.expected.startsWith("80점이 남는다"), `${at(3, "70점, 90점")?.expected} / ${at(5, "70점, 90점")?.expected}`);
  check("[강의] 함께 걸린 조건은 한쪽만 벗어나게", at(4, "8일")?.testData === "8일 (10% 미만 조건은 맞춰 둔다)" && at(4, "8일").expected.includes("일어나지 않는다") && !!at(4, "10%")?.testData.includes("7일 이내 조건"), `${at(4, "8일")?.testData} → ${at(4, "8일")?.expected}`);
}

async function hotel() {
  // ── 숙소 예약: 이름 없는 +/− 버튼, 두 달짜리 달력, 늦게 뜨는 결과, 붙임 빈칸, 가려진 버튼 ──
  const month=(m,n)=>`<div class="m"><h4>2027년 ${m}월</h4><table>${[0,1,2,3].map(w=>`<tr>${[1,2,3,4,5,6,7].map(d=>`<td><button class="d" data-d="2027-0${m}-${String(w*7+d).padStart(2,"0")}">${w*7+d}</button></td>`).join("")}</tr>`).join("")}</table></div>`;
  const PAGE=`<title>숙소</title><style>#cal{display:none;position:absolute;background:#fff;border:1px solid}#cal.on{display:flex}#toast{position:fixed;bottom:9px;opacity:0;visibility:hidden}#toast.on{opacity:1;visibility:visible}</style>
<label>여행지<input id="q" placeholder="도시, 숙소 이름"></label>
<label>체크인<input id="ci" readonly placeholder="날짜 선택"></label><label>체크아웃<input id="co" readonly placeholder="날짜 선택"></label>
<div id="cal">${month(1)}${month(2)}</div>
<div class="r"><span>성인</span><button class="mi">−</button><b id="a">2</b><button class="pl">+</button></div>
<div class="r"><span>아동</span><button class="mi">−</button><b id="c">0</b><button class="pl">+</button></div>
<label>1박 최대 요금<input id="pr" type="range" min="50000" max="500000" step="10000" value="500000"></label><output id="po">500,000원</output>
<button id="go">검색</button><p role="status" id="st"></p><div id="list"></div><div id="toast"></div>
<script>const $=i=>document.getElementById(i);let act;const T=m=>{toast.textContent=m;toast.className="on";setTimeout(()=>{toast.className="";toast.textContent=""},1500)};
ci.onclick=co.onclick=e=>{act=e.target;cal.className="on"};document.querySelectorAll(".d").forEach(b=>b.onclick=()=>{act.value=b.dataset.d;if(act===ci){act=co}else cal.className=""});
document.querySelectorAll(".r").forEach(r=>{const v=r.querySelector("b");r.querySelector(".pl").onclick=()=>{if(+$("a").textContent+ +$("c").textContent>=4)return T("최대 4명까지 예약할 수 있습니다");v.textContent=+v.textContent+1};r.querySelector(".mi").onclick=()=>{if(+v.textContent>(v.id=="a"?1:0))v.textContent=v.textContent-1}});
pr.oninput=()=>po.textContent=(+pr.value).toLocaleString()+"원";
go.onclick=()=>{if(!ci.value)return T("체크인 날짜를 골라 주세요");st.textContent="검색 중";setTimeout(()=>{st.textContent="숙소 2곳";list.innerHTML='<article><h3>바다 호텔</h3><p>1박&nbsp;120,000원</p><button>찜하기</button></article><article><h3>숲속 펜션</h3><p>1박 90,000원</p><button>찜하기</button></article>';list.querySelectorAll("button").forEach(b=>b.onclick=()=>T("찜 목록에 담았습니다"))},4000)}</script>`;
  const server = http.createServer((q, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(PAGE + (q.url === "/ad" ? '<div id="ad" style="position:fixed;inset:0;background:#fff">광고</div>' : ""));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const p = await create({ spec: "# 숙소 예약\n1. 인원은 최대 4명까지 선택할 수 있다.\n2. 체크인 날짜를 골라야 검색할 수 있다.", targetUrl: `http://127.0.0.1:${server.address().port}/` });
    await p.act("scanScreen", { path: "/" });
    const { screenMap } = await wait(p, (x) => x.scan.status !== "queued" && x.scan.status !== "running");
    check("[숙소] 이름 없는 +/− 버튼을 가까운 글자로 구분", ["near=성인 >> role=button:+ ", "near=아동 >> role=button:− "].every((t) => screenMap.includes(t)) && screenMap.includes("직접 입력 불가") && screenMap.includes("슬라이더 (50000~500000)"), screenMap);
    const { project } = await pipeline(p);
    const ids = project.tcs.slice(0, 5).map((t) => t.id);
    const click = (target) => ({ type: "click", target });
    const home = { type: "goto", target: "/" };
    const kid = click("near=아동 >> role=button:+");
    const plans = [
      [home, kid, kid, kid, { type: "expectText", target: "css=#c", value: "2" }, { type: "expectText", target: "css=#a", value: "2" }],
      [home, click("label=체크인"), click("near=2027년 2월 >> role=button:10"), click("near=2027년 2월 >> role=button:12"), { type: "expectValue", target: "label=체크인", value: "2027-02-10" }, click("role=button:검색"), { type: "expectText", target: "css=#st", value: "숙소 2곳" }, { type: "expectContains", target: "row=바다 호텔 >> css=p", value: "1박 120,000원" }],
      [home, { type: "fill", target: "label=체크인", value: "2027-02-10" }, { type: "expectVisible", target: "label=체크인" }],
      [{ type: "goto", target: "/ad" }, click("role=button:검색"), { type: "expectVisible", target: "role=button:검색" }],
      [home, click("label=체크인"), click("role=button:10"), { type: "expectVisible", target: "label=체크인" }],
    ];
    for (const [i, actions] of plans.entries()) await p.act("updateTc", { tcId: ids[i], patch: { actions } });
    await p.act("startRun", { tcIds: ids });
    const run = (await wait(p, (x) => x.runs[0]?.status === "done" || x.runs[0]?.status === "error")).runs[0];
    const r = ids.map((id) => run.results.find((x) => x.tcId === id));
    check("[숙소] 아동만 늘리고 4명에서 멈춤", r[0]?.status === "PASS", r[0]?.message);
    check("[숙소] 달력에서 2월 10일을 고르고, 4초 걸리는 검색 결과를 기다림", r[1]?.status === "PASS", r[1]?.message);
    check("[숙소] 직접 입력할 수 없는 칸과 가려진 버튼은 까닭을 알려 준다", r[2]?.message.includes("직접 입력할 수 없는 칸") && r[3]?.message.includes("가리고 있어") && r[3].message.includes('id="ad"'), `${r[2]?.message} / ${r[3]?.message}`);
    check("[숙소] 같은 날짜가 둘이면 달을 지정하라고 제안", !!r[4]?.message.includes("near=2027년 2월 >> role=button:10"), r[4]?.message);
    const shot = HUB + r[0].screenshot;
    const before = (await fetch(shot)).status;
    await api(`/api/projects/${p.id}`, undefined, "DELETE");
    check("[삭제] 과제를 지우면 실행 화면 사진도 지워진다", before === 200 && (await fetch(shot)).status === 404, String(before));
  } finally {
    server.close();
  }
}

async function parking() {
  // ── 주차장: 파워포인트에서 온 글의 분석, 요금 상한과 대상 할인 ──
  const p = await create({ domain: "mobility", targetUrl: "", platforms: ["Android"], spec: "# 주차장\n- 하루 요금은 최대 20,000원이다.\n- 경차는 요금을 50% 할인한다.\n### 화면\n결제하기 · 취소 · 차량 번호\n\n## 정기권\n- 정기권은 최대 3대까지 등록한다." });
  const { project } = await pipeline(p);
  const at = (n, s) => project.tcs.find((t) => t.reqId === `REQ-00${n}` && t.testData.startsWith(s))?.expected ?? "없음";
  check("[주차장] 화면에 적힌 글은 요구사항이 되지 않는다", project.design.requirements.length === 3, project.design.requirements.map((r) => r.description).join(" / "));
  check("[주차장] 요금 상한을 넘으면 그만큼만, 할인은 대상만", at(1, "계산한 요금 20,001원").startsWith("요금이 20,000원이다") && at(2, "경차, 원래").startsWith("5,000원이다") && at(2, "경차에 해당하지 않는").startsWith("10,000원 그대로"), `${at(1, "계산한 요금 20,001원")} / ${at(2, "경차, 원래")}`);
}

async function telecom() {
  // ── 통신 요금제 + 팀 정책: 단위와 기간이 다르게 적힌 충돌 ──
  const p = await create({ domain: "general", targetUrl: "",
    spec: "# 요금제\n1. 요금제는 한 달에 2번까지 변경할 수 있다.\n2. 약정 기간은 24개월이다.\n3. 청소년 요금제는 만 19세 미만만 가입할 수 있다.\n4. 본인 인증은 하루 최대 5회까지 할 수 있다.\n5. 데이터 사용량이 80%와 100%에 도달하면 문자를 보낸다.",
    policy: "- [POL-01] 요금제 변경은 한 달에 1회까지만 가능하다.\n- [POL-02] 약정 기간은 2년이다.\n- [POL-03] 미성년자 가입에는 법정대리인 동의가 필요하다.\n- [POL-04] 본인 인증은 한 달에 최대 5회까지 할 수 있다.\n- [POL-05] 사무실 냉방은 26도 이상으로 한다." });
  const { analysis } = (await p.act("analyze")).project;
  const clash = analysis.questions.filter((q) => q.category === "정책 충돌");
  const asked = (s) => analysis.questions.find((q) => q.question.includes(s));
  check("[요금제] '2번'과 '1회', '하루'와 '한 달'의 충돌", clash.length === 2 && clash[0].reqRef === "REQ-001" && clash[1].reqRef === "REQ-004", clash.map((q) => q.question).join(" / "));
  check("[요금제] 24개월과 2년은 같고, 관련 있는 정책만 묻는다", !asked("[POL-01]") && !asked("[POL-02]") && !!asked("[POL-03]") && !asked("[POL-05]") && !analysis.policyGaps.some((g) => g.includes("POL-02")), analysis.policyGaps.join(" / "));
  await p.act("answerQuestions", { answers: clash.map((q) => ({ qid: q.id, answer: "정책이 맞습니다" })) });
  await p.act("design");
  const { design, tcs } = (await p.act("generateTcs", { force: true })).project;
  const text = design.requirements.map((r) => r.description).join(" / ");
  check("[요금제] 답변대로 요구사항과 TC가 바뀜", text.includes("한 달에 1회까지") && text.includes("본인 인증은 한 달에 최대 5회까지") && !text.includes("2번") && tcs.some((t) => t.reqId === "REQ-001" && t.testData === "2회" && t.expected.includes("허용되지 않고")), text);
  check("[요금제] 기준에 닿을 때마다 한 번씩", ["80%", "100%"].every((x) => tcs.some((t) => t.reqId === "REQ-005" && t.testData.startsWith(`${x}에 막`))) && tcs.some((t) => t.reqId === "REQ-005" && t.expected.startsWith("같은 기준으로 다시")));
}

async function petcare() {
  // ── 반려동물 돌봄: 등록 화면에서 적다가 다른 화면에 다녀옴 ──
  const spec = "반려동물 돌봄\n- 돌봄은 1회 30분 단위로 예약하며 최대 8시간까지 가능하다.\n- 산책 중에는 5분마다 위치를 보호자에게 보낸다.\n- 공휴일에는 요금에 30%를 더한다.\n- 별점은 1점부터 5점까지 0.5점 단위로 준다.";
  const browser = await chromium.launch();
  let id;
  try {
    const page = await browser.newPage();
    page.on("dialog", (d) => d.accept());
    const text = page.getByRole("textbox", { name: /^기획서/ });
    const send = page.getByRole("button", { name: "등록하고 분석 시작" });
    await page.goto(`${HUB}/projects/new`, { waitUntil: "networkidle" });
    await text.fill(spec);
    await page.getByLabel("Android").check();
    await page.locator(`a[href="/"]`).first().click();
    await page.waitForURL(`${HUB}/`);
    await page.goBack();
    const back = await page.getByText("적던 내용을 이어서 불러왔습니다").waitFor({ timeout: 8000 }).then(() => true, () => false);
    check("[반려동물] 다른 화면에 다녀와도 적던 글과 고른 것이 남는다", back && (await text.inputValue()) === spec && (await page.getByLabel("Android").isChecked()) && (await send.isEnabled()));
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: "처음부터 쓰기" }).click();
    check("[반려동물] 처음부터 다시 쓰기", (await text.inputValue()) === "" && !(await send.isEnabled()));
    await text.fill(spec);
    await send.click();
    await page.waitForURL(/projects\/PRJ/, { timeout: 30000 });
    id = page.url().match(/PRJ-\w+/)[0];
    await page.goto(`${HUB}/projects/new`, { waitUntil: "networkidle" });
    check("[반려동물] 등록한 뒤에는 빈 화면에서 시작", (await text.inputValue()) === "");
    await api(`/api/projects/${id}`, { type: "design" });
    const { tcs } = (await api(`/api/projects/${id}`, { type: "generateTcs", force: true })).project;
    const at = (n, data) => tcs.find((t) => t.reqId === `REQ-00${n}` && t.testData === data)?.expected ?? "없음";
    check("[반려동물] 30분·0.5점 단위의 다음 값과 맞지 않는 값", at(1, "8시간 30분").includes("허용되지 않고") && at(1, "7시간 45분").includes("저장되지 않는다") && at(4, "5.5점").includes("허용되지 않고") && at(4, "1.25점").includes("저장되지 않는다"), tcs.filter((t) => ["REQ-001", "REQ-004"].includes(t.reqId)).map((t) => t.testData).join(" / "));
    check("[반려동물] 5분마다 보내는 간격, 공휴일 요금 계산", tcs.some((t) => t.reqId === "REQ-002" && t.testData.includes("연속으로 전송된")) && at(3, "공휴일, 원래 요금 10,000원").startsWith("13,000원"), at(3, "공휴일, 원래 요금 10,000원"));
  } finally {
    await browser.close();
    if (id) await api(`/api/projects/${id}`, undefined, "DELETE");
  }
}

async function donation() {
  // ── 기부: 키보드로 TC를 열고, 검수하며 넘어가고, 비슷한 TC를 복제 ──
  const p = await create({ domain: "general", targetUrl: "", spec: "# 기부\n1. 정기 기부는 매월 5일, 15일, 25일 중에서 결제일을 고른다.\n2. 목표 금액을 달성하면 모금을 마감한다.\n3. 기부금 영수증은 다음 해 1월 15일부터 발급한다.\n4. 일부 단체는 정기 기부를 받지 않는다." });
  const first = (await pipeline(p)).project;
  const of = (n) => first.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const qs = first.analysis.questions;
  check("[기부] '15일부터'는 모호한 표현이 아니고, '일부 단체'는 묻는다", !qs.some((q) => q.reqRef === "REQ-003" && q.question.includes("'일부'")) && qs.some((q) => q.reqRef === "REQ-004" && q.question.includes("'일부'")));
  check("[기부] 결제일마다, 목표에 모자람·꼭 맞음·넘김", ["5일", "15일", "25일"].every((x) => of(1).some((t) => t.testData === x)) && of(2).length === 3 && of(2)[0].expected.includes("일어나지 않는다"), [...of(1), ...of(2)].map((t) => t.testData).join(" / "));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
    const asked = [];
    page.on("dialog", (d) => { asked.push(d.message()); return d.accept(); });
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(3).click();
    const drawer = page.getByRole("dialog");
    const shown = (id) => page.getByRole("dialog", { name: `${id} 편집` }).waitFor({ timeout: 8000 }).then(() => true, () => false);
    await page.locator("#row-TC-001").focus();
    await page.keyboard.press("Enter");
    const opened = await shown("TC-001");
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace(/(\.png)?$/, "-tc.png") });
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });
    check("[기부] 키보드로 열고 닫으면 보던 줄로 돌아온다", opened && (await page.evaluate(() => document.activeElement?.id)) === "row-TC-001");
    await page.keyboard.press("Enter");
    await drawer.getByLabel("비고").fill("확인함");
    await drawer.getByRole("button", { name: /검수하고 다음/ }).click();
    const moved = await shown("TC-002");
    const t1 = (await p.get()).project.tcs[0];
    check("[기부] 고친 내용을 저장하고 검수한 뒤 다음 초안으로", moved && t1.status === "reviewed" && t1.note === "확인함" && !asked.length, asked.join());
    await drawer.getByRole("button", { name: "다음 TC" }).click();
    await shown("TC-003");
    await drawer.getByRole("button", { name: "복제" }).click();
    const last = `TC-${String(first.tcs.length + 1).padStart(3, "0")}`;
    await shown(last);
    const copy = (await p.get()).project.tcs.at(-1);
    const from = first.tcs[2];
    check("[기부] 복제한 TC는 내용이 같고 QA가 쓴 초안", copy.id === last && copy.steps === from.steps && copy.expected === from.expected && copy.reqId === from.reqId && copy.status === "draft" && copy.origin === "manual", copy.note);
    await drawer.getByRole("button", { name: "✕ 닫기" }).click();
    await page.getByLabel("TC 검색").fill("선택하지 않은");
    await page.locator("#row-TC-001").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
    const found = await page.locator("tbody tr").allInnerTexts();
    check("[기부] 테스트 데이터로도 찾는다", found.length === 1 && found[0].startsWith("TC-004"), found.map((x) => x.slice(0, 6)).join());
    const emptied = (await p.act("updateTc", { tcId: "TC-001", patch: { expected: "" } })).project.tcs[0];
    check("[기부] 기대 결과를 비우면 검수 완료가 풀린다", emptied.status === "draft");
  } finally {
    await browser.close();
  }
}

async function rental() {
  // ── 렌터카: 테스트를 두 번 하고 결과 리포트와 결함 파일을 팀에 보냄 ──
  const p = await create({ domain: "mobility", targetUrl: "", platforms: ["Android"], spec: "# 렌터카\n1. 만 21세 이상이고 면허 취득 후 1년이 지나야 빌릴 수 있다.\n2. 반납이 30분 넘게 늦으면 1시간 요금을 더 받는다.\n3. 최소 대여 시간은 4시간이다.\n4. 차량은 경차, 중형, SUV 중에서 고른다.\n5. 최대 할인 금액은 5,000원이다." });
  const first = (await pipeline(p)).project;
  const at = (n, data) => first.tcs.find((t) => t.reqId === `REQ-00${n}` && t.testData === data)?.expected ?? "없음";
  check("[렌터카] 지나야·넘게·최소 시간의 경계", at(1, "0년").includes("허용되지 않고") && at(2, "30분").includes("일어나지 않는다") && at(2, "31분").startsWith("조건에 해당") && at(3, "3시간").includes("허용되지 않고"), [at(1, "0년"), at(2, "30분"), at(3, "3시간")].join(" / "));
  check("[렌터카] 더 받는 조건의 반대쪽은 묻지 않고, 할인 상한은 입력값이 아니다", !first.analysis.questions.some((q) => /30분/.test(q.question)) && first.analysis.questions.some((q) => q.question.includes('"최소 4시간"')) && at(5, "5,001원") === "없음", first.analysis.questions.map((q) => q.question.slice(0, 20)).join(" / "));
  const round = async (results) => {
    const runId = (await p.act("startManualRun")).project.runs[0].id;
    for (const [tcId, message] of results) await p.act("recordManual", { runId, tcId, status: message ? "FAIL" : "PASS", message });
    await p.act("finishManualRun", { runId });
    return runId;
  };
  const one = await round([["TC-001", "첫 실행: <b>오류</b>\n둘째 줄"], ["TC-002", "기획대로인 동작"], ["TC-003", ""]]);
  await round([["TC-001", "둘째 실행에서 본 것"]]);
  const wrong = (await p.get()).project.defects.find((d) => d.tcId === "TC-002");
  await p.act("updateDefect", { defectId: wrong.id, patch: { status: "dismissed" } });
  const file = async (type) => (await fetch(`${HUB}/api/projects/${p.id}/export?type=${type}&runId=${one}`)).text();
  const html = await file("report-html");
  const articles = html.split("<article ").slice(1);
  check("[렌터카] 지난 실행의 리포트에도 그때의 결함이 남는다", articles.length === 1 && articles[0].includes("첫 실행") && !articles[0].split("실제 결과")[1].includes("둘째 실행"), `결함 ${articles.length}건`);
  check("[렌터카] 기각한 실패를 따로 알린다", html.includes("실패 1건을 고쳐야") && html.includes("기각했습니다: TC-002"));
  await round([["TC-001", "<b>오류</b>\n둘째 줄"]]);
  const text = await file("defects-md");
  check("[렌터카] 마크다운에서 태그와 줄바꿈이 사라지지 않는다", text.includes("\\<b>오류\\</b>  \n둘째 줄"), text.split("**실제 결과**")[1]?.slice(0, 40));
}

async function laundry() {
  // ── 세탁 수거: 두 명이 수동 실행을 나눠 함 → 서로의 결과와 메모를 지우지 않는다 ──
  const p = await create({ domain: "general", targetUrl: "", platforms: ["Android"], spec: "# 세탁\n1. 수거는 최소 3시간 전까지 신청한다.\n2. 세탁물은 수거 후 48시간 이내에 배송한다.\n3. 분실 시 세탁비의 20배까지 보상한다.\n4. 환불은 7일 이내에 신청한다." });
  const first = (await pipeline(p)).project;
  const of = (n) => first.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  check("[세탁] 회사가 지킬 기한은 걸린 시간을 재고, 늦으면 어떻게 할지 묻는다", of(2).some((t) => t.depth3 === "약속한 기한 확인") && first.analysis.questions.some((q) => /48시간 이내"를 지키지 못하면/.test(q.question)) && of(4).some((t) => t.testData === "8일" && t.expected.includes("허용되지 않고")), of(2).map((t) => t.expected).join());
  check("[세탁] 보상 한도를 넘으면 한도만큼", of(3).some((t) => t.testData.includes("21배") && t.expected.includes("20배이다")), of(3).at(-1)?.expected);
  check("[세탁] 절차의 조사", first.tcs[0].steps.includes("2시간 전으로 수행한다"), first.tcs[0].steps.split("\n")[1]);
  const browser = await chromium.launch();
  try {
    const open = async () => {
      const page = await browser.newPage();
      page.asked = [];
      page.on("dialog", (d) => { page.asked.push(d.message()); return page.refuse ? d.dismiss() : d.accept(); });
      await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
      await page.locator(".step").nth(4).click();
      return page;
    };
    const [A, B] = [await open(), await open()];
    const press = async (x, name) => {
      const done = x.waitForResponse((r) => r.request().method() === "POST");
      await x.getByRole("button", { name, exact: true }).click();
      return (await done).status();
    };
    const start = (x) => x.getByRole("button", { name: /건 수동 실행$/ }).click();
    const run = async () => (await p.get()).project.runs[0];
    const pass = (x) => x.getByRole("button", { name: "PASS", exact: true });
    const row = (x, id) => x.locator("tbody tr", { hasText: id });
    await start(A);
    await pass(A).waitFor();
    await start(B).catch(() => {});
    const from = Date.now();
    const joined = await pass(B).waitFor({ timeout: 30000 }).then(() => true, () => false);
    const runs = (await p.get()).project.runs.length;
    check("[세탁] 이미 시작한 수동 실행에 함께 들어간다", joined && runs === 1, `${joined} · ${Date.now() - from}ms · 실행 ${runs}개`);
    // B의 자동 갱신을 막아, 서로 모르는 채 같은 TC를 기록한 상황을 만든다
    await B.evaluate(() => Object.defineProperty(document, "hidden", { value: true, configurable: true }));
    await A.locator("textarea").first().fill("2시간 전에도 신청됨");
    await press(A, "FAIL");
    const refused = await press(B, "PASS");
    const kept = (await run()).results[0];
    check("[세탁] 나중 PASS가 먼저 적은 FAIL을 말없이 지우지 않는다", refused === 409 && kept.status === "FAIL" && kept.message === "2시간 전에도 신청됨", `${refused} ${kept.status}`);
    await row(B, "TC-001").getByText("FAIL").waitFor({ timeout: 5000 });
    B.refuse = true;
    await pass(B).click();
    B.refuse = false;
    check("[세탁] 남이 적은 결과를 바꿀 때는 묻는다", B.asked.some((m) => m.includes("이미 FAIL로 기록돼") && m.includes("2시간 전에도 신청됨")) && (await run()).results[0].status === "FAIL", B.asked.at(-1));
    await B.evaluate(() => { delete document.hidden; });
    await row(B, "TC-003").click();
    await B.locator("textarea").first().fill("B가 적던 내용");
    await press(A, "PASS");
    check("[세탁] 다른 사람의 기록이 저절로 보이고, 적던 글은 그대로", await row(B, "TC-002").getByText("PASS").waitFor({ timeout: 9000 }).then(() => true, () => false) && (await B.locator("textarea").first().inputValue()) === "B가 적던 내용");
    await press(A, "수동 실행 마무리");
    check("[세탁] 다른 창에서 마무리해도 적던 글을 보여 준다", await B.getByRole("alert").getByText("B가 적던 내용").waitFor({ timeout: 9000 }).then(() => true, () => false));
    const done = await run();
    const again = await p.act("finishManualRun", { runId: done.id }).then(() => "", (e) => e.message);
    const { defects } = (await p.get()).project;
    check("[세탁] 두 번 마무리해도 결함은 한 번만 센다", /이미 마무리/.test(again) && defects.length === 1 && (defects[0].seen ?? 1) === 1, again);
  } finally {
    await browser.close();
  }
}

async function charger() {
  // ── 전기차 충전: "최대 2시간 전부터", "80%가 되면", 반경 안, 단가, 상태 표시 ──
  const p = await create({ domain: "mobility", targetUrl: "", platforms: ["Android"], spec: "# 충전\n1. 충전 예약은 최대 2시간 전부터 할 수 있다.\n2. 급속 충전 요금은 1kWh당 347원이다.\n3. 배터리가 80%가 되면 급속 충전을 멈춘다.\n4. 충전이 끝난 뒤 15분이 지나면 1분마다 100원의 점유 요금이 붙는다.\n5. 지도에는 반경 5km 안의 충전소를 가까운 순으로 보여 준다.\n6. 충전기 상태는 사용 가능, 충전 중, 고장 중 하나로 표시한다.\n7. 주차는 최대 2시간까지 할 수 있다." });
  const { project } = await pipeline(p);
  const of = (n) => project.tcs.filter((t) => t.reqId === `REQ-00${n}`);
  const at = (n, data) => of(n).find((t) => t.testData === data)?.expected ?? "없음";
  const qs = project.analysis.questions;
  check("[충전] '최대 2시간 전부터'는 시점, '최대 2시간'은 한도", at(1, "3시간 전").startsWith("조건(") && at(7, "3시간").includes("허용되지 않고"), at(7, "3시간"));
  check("[충전] '80%가 되면'의 경계와 단가 계산", at(3, "79%").includes("다음이 일어나지 않는다") && at(3, "80%").startsWith("조건에 해당") && at(2, "3kWh").startsWith("1,041원이다"), at(2, "3kWh"));
  check("[충전] 반경 밖은 나오지 않고, 순서도 확인", at(5, "6km").includes("다음이 일어나지 않는다") && of(5).some((t) => t.depth3 === "순서 확인"), at(5, "6km"));
  check("[충전] 상태마다 표시와 바뀌는 순간", of(6).length >= 4 && of(6).some((t) => t.expected.startsWith('"고장"으로 표시된다')) && of(6).some((t) => t.depth3 === "화면을 연 사이에 바뀜"), of(6).map((t) => t.depth3).join());
  check("[충전] 뻔한 문의는 묻지 않고 조사도 바르게", !qs.some((q) => /지나면|되면|5km/.test(q.question)) && qs.some((q) => q.question.startsWith("1분을 다 채우지")), qs.filter((q) => q.reqRef).map((q) => q.question.slice(0, 24)).join(" / "));
}

async function editor() {
  // ── TC 편집 창: 액션 순서, 가져오기, 이 TC만 실행, 실행 중 편집 보존 ──
  const server = http.createServer((_, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    // 심은 결함: 상한 20자를 막지 않는다
    res.end('<label>지원 동기<textarea id="m"></textarea></label><button onclick="msg.textContent=m.value.length>=10?\'완료\':\'짧음\'">지원하기</button><p id="msg" data-testid="result"></p>');
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch();
  try {
    const p = await create({ spec: "# 입사 지원\n1. 지원 동기는 10자 이상 20자 이하로 입력한다.", targetUrl: `http://127.0.0.1:${server.address().port}/` });
    const { project } = await pipeline(p);
    const by = (s) => project.tcs.find((t) => t.testData === s).id;
    const [base, over] = [by("10자"), by("21자")];
    await p.act("updateTc", { tcId: base, patch: { actions: [{ type: "goto", target: "/" }, { type: "click", target: "role=button:지원하기" }, { type: "fill", target: "label=지원 동기", value: "가나다라마바사아자차" }, { type: "expectText", target: "result", value: "완료" }] } });
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    page.on("dialog", (d) => d.accept());
    await page.goto(`${HUB}/projects/${p.id}`, { waitUntil: "networkidle" });
    await page.locator(".step").nth(3).click();
    const row = (id) => page.locator("tbody tr").filter({ hasText: id }).click();
    const drawer = page.locator(".drawer");
    const verdict = async () => { await drawer.locator(".badge.PASS,.badge.FAIL,.badge.BLOCKED").waitFor({ timeout: 300000 }); return drawer.locator(".badge.PASS,.badge.FAIL,.badge.BLOCKED").innerText(); };
    await row(base);
    await drawer.getByLabel("3번 액션 위로").click();
    await drawer.getByRole("button", { name: /이 TC만 실행/ }).click();
    // 실행 중에 다른 TC를 편집한다: 새로고침이 여러 번 지나가도 남아야 한다
    await drawer.getByText("워커 대기 중").or(drawer.getByText("실행 중")).or(drawer.locator(".badge.PASS")).first().waitFor();
    await drawer.getByRole("button", { name: /닫기/ }).click();
    await row(over);
    await drawer.getByLabel("다른 TC에서 액션 가져오기").selectOption(base);
    await wait(p, (x) => x.runs[0].status === "done");
    await page.waitForTimeout(2500);
    const typed = await drawer.getByLabel("2번 액션 값").inputValue({ timeout: 3000 }).catch(() => "");
    check("[편집] 가져온 액션을 글자 수에 맞추고, 실행 중 새로고침에도 지키기", typed.length === 21, `${typed.length}자`);
    check("[편집] 순서를 바꾼 액션으로 이 TC만 실행", (await p.get()).project.runs[0].results.map((r) => r.tcId + r.status).join() === `${base}PASS`);
    await drawer.getByLabel("4번 액션 종류").selectOption("expectNotText");
    await drawer.getByRole("button", { name: /이 TC만 실행/ }).click();
    check("[편집] 가져온 액션으로 심은 결함 찾기", (await verdict()) === "FAIL");
    check("[편집] 저장하면 저장 단추가 꺼짐", await drawer.getByRole("button", { name: "저장", exact: true }).isDisabled());
  } finally {
    await browser.close();
    server.close();
  }
}

function boundaries() {
  // ── 5. 경계값: 실제 숫자와 조건 안/밖 판정 ──
  const show = (t) => boundPoints(extractBounds(t)).map((p) => p.value + (p.inside ? "○" : "×")).join(" ");
  const CASES = {
    "비밀번호는 8자 이상 20자 이하로 입력한다": "7자× 8자○ 9자○ 19자○ 20자○ 21자×",
    "월 10,000원 이상 500,000원 이하, 1,000원 단위": "9,000원× 10,000원○ 11,000원○ 499,000원○ 500,000원○ 501,000원×",
    "30분 미만이면 무료": "29분○ 30분× 31분×",
    "점수가 90점 초과": "89점× 90점× 91점○",
    "하루 최대 4회까지": "3회○ 4회○ 5회×",
    "우대금리는 최대 0.5%p": "0.4%p○ 0.5%p○ 0.6%p×",
    "5회 연속 틀리면 잠근다": "4회× 5회○ 6회○",
    "1회 200만원 이하": "1,999,999원○ 2,000,000원○ 2,000,001원×",
    "체크인 7일 전까지 취소하면 전액 환불한다": "6일 전× 7일 전○ 8일 전○",
    "체크인 3일 전 ~ 6일 전에 취소하면 50% 환불": "2일 전× 3일 전○ 4일 전○ 5일 전○ 6일 전○ 7일 전×",
    "체크인 2일 전부터는 환불하지 않는다": "1일 전○ 2일 전○ 3일 전×",
    "투숙 인원은 1~4명까지": "0명× 1명○ 2명○ 3명○ 4명○ 5명×",
    "오후 11시 이후에는 받지 않는다": "22:59× 23:00○ 23:01○",
    "상담은 09:00 ~ 18:00": "08:59× 09:00○ 09:01○ 17:59○ 18:00○ 18:01×",
    "예약 후 10분 안에 결제": "9분○ 10분○ 11분×",
    "24시간 이내 2026~2027년": "23시간○ 24시간○ 25시간×",
    "레벨 20 이상만 참여할 수 있다": "19× 20○ 21○",
    "이벤트 종료 후 7일 동안 유지한다": "6일○ 7일○ 8일×",
    "80회 안에 나오지 않으면 80회째에 확정 지급": "79회× 80회○ 81회○",
    "10분 안에 결제하지 않으면 취소된다": "9분× 10분× 11분○",
    "5분 동안 입력이 없으면 로그아웃": "4분× 5분○ 6분○",
    "통증은 0점에서 10점 사이로 선택": "0점○ 1점○ 9점○ 10점○ 11점×",
    "수축기 120mmHg 미만, 이완기 80mmHg 미만이면 정상": "수축기 119mmHg○ 수축기 120mmHg× 수축기 121mmHg× 이완기 79mmHg○ 이완기 80mmHg× 이완기 81mmHg×",
    "1월 3일부터 5일 사이": "1월 2일× 1월 3일○ 1월 4일○ 1월 5일○ 1월 6일×",
    "1월 3일부터 5일 동안 접수": "1월 2일× 1월 3일○ 1월 4일○ 4일○ 5일○ 6일×",
    "운송장 번호는 숫자 12자리만 입력": "11자리× 12자리○ 13자리×",
    "배송 완료 후 3일이 지나면 연락처를 숨긴다": "2일× 3일○ 4일○",
    "500자를 넘으면 입력이 막힌다": "499자× 500자× 501자○",
    "첨부는 3장을 넘지 않아야 한다": "2장○ 3장○ 4장×",
    "온도는 -40℃ 이상 125℃ 이하": "-41℃× -40℃○ -39℃○ 124℃○ 125℃○ 126℃×",
    "영하 10도 이하이면 경보": "-11도○ -10도○ -9도×",
    "비밀번호는 10-20자 이하": "19자○ 20자○ 21자×",
    "분당 60회를 초과하면 429": "59회× 60회× 61회○",
    "재전송은 3회를 초과할 수 없다": "2회○ 3회○ 4회×",
    "알림은 3초 이내에 발송한다": "",
    "인증번호는 3분 이내에 입력한다": "2분○ 3분○ 4분×",
    "이벤트 기간은 12월 24일 00:00부터 1월 7일 23:59까지이다": "12월 23일 23:59× 12월 24일 00:00○ 12월 24일 00:01○ 1월 7일 23:58○ 1월 7일 23:59○ 1월 8일 00:00×",
    "접수는 2026-12-24 ~ 2026-12-31": "12월 23일× 12월 24일○ 12월 25일○ 12월 30일○ 12월 31일○ 1월 1일×",
    "1월 7일까지 신청한다": "1월 6일○ 1월 7일○ 1월 8일×",
    "출석은 매일 오전 5시에 초기화된다": "04:59× 05:00○ 05:01○",
    "7일 연속 출석하면 보상을 준다": "6일× 7일○",
    "뽑기 80회까지 SSR이 없으면 다음에 확정 지급한다": "79회× 80회○",
    "레벨 10부터 참여할 수 있다": "9× 10○ 11○",
    "10회 뽑기에는 SR이 1개 이상 나온다": "",
    "버전 2.0 화면 3번 항목": "",
  };
  for (const [t, want] of Object.entries(CASES)) check(`[경계값] ${t}`, show(t) === want, show(t) || "경계 없음");
}

async function extraction() {
  // ── 6. 현실적인 기획서 읽기: 배경 제외, 표, 숫자 속 쉼표, 문구가 있는 경계 ──
  const p = await create({ spec: '# 적금 v2\n## 배경\n- 가입 절차가 불편하다는 의견이 있어 개선한다.\n## 요구사항\n1. 월 납입액은 10,000원 이상이며 숫자로 입력한다.\n2. [가입] 버튼은 만 19세 이상일 때만 누를 수 있다. 미달이면 "만 19세부터 가입할 수 있습니다." 문구를 노출한다.\n\n| 항목 | 규칙 |\n|---|---|\n| 자동 이체 | 최대 3회 재시도 |' });
  const { design, project } = await pipeline(p);
  const d = design.requirements.map((r) => r.description);
  check("[읽기] 배경 제외, 표 포함", d.length === 3 && d[2] === "자동 이체: 최대 3회 재시도", d.join(" | "));
  check("[읽기] 숫자·버튼 이름 보존", design.requirements[0].title.includes("10,000원") && d[1].startsWith("[가입]"));
  // 노션·한글 문서에서 복사한 기호 목록
  const g = await create({ platforms: ["Android"], spec: '겨울 이벤트\n\n■ 소환\n① 다이아 300개를 소모해 1회 소환한다.\n② 다이아가 부족하면 "다이아가 부족합니다." 팝업을 띄우고 상점으로 이동하는 버튼을 제공한다.\n■ 보상\n· 앱이 종료되면 재접속 시 결과를 다시 보여준다.' });
  const { design: gd, project: gp } = await pipeline(g);
  check("[읽기] ①·■ 기호 목록", gd.requirements.length === 3 && gd.requirements.every((r) => /^[가-힣]/.test(r.title)), gd.requirements.map((r) => r.title).join(" | "));
  check("[읽기] 문구 뒤 동작을 남기고 절 이름을 대분류로", gd.requirements[1].expected.includes("상점으로 이동하는 버튼") && gp.tcs[0].depth1 === "소환" && gp.tcs.at(-1).depth1 === "보상", gd.requirements[1].expected);
  const age = (v) => project.tcs.find((t) => t.reqId === "REQ-002" && t.testData === v)?.expected ?? "";
  check("[읽기] 조건 밖에서만 안내 문구를 기대", age("18세").includes("문구가 노출된다") && age("19세").includes("문구 없이 허용"), `18세: ${age("18세")} / 19세: ${age("19세")}`);
}

/** 로그인해야 보이는 작은 사이트. fixed를 켜면 결함이 고쳐진 상태가 된다. */
async function loginSite() {
  const site = { fixed: false, logins: 0 };
  const server = http.createServer((req, res) => {
    const page = (b) => { res.setHeader("Content-Type", "text/html; charset=utf-8"); res.end(b); };
    if (req.url.startsWith("/enter")) { site.logins++; res.writeHead(302, { "Set-Cookie": "sid=1; Path=/", Location: "/home" }); return res.end(); }
    if (!/sid=1/.test(req.headers.cookie ?? "")) return page('<form action="/enter"><label>아이디<input name="u"></label><button>로그인</button></form>');
    page(`<h1>내 업무</h1><p id="left">${site.fixed ? "3일" : "2일"}</p>`);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { site, server, url: `http://127.0.0.1:${server.address().port}` };
}

async function loginAndRerun() {
  // ── 7. 로그인 상태 공유 → 실패 → 재실행 → 결함 연결·해결 → 리포트 ──
  const { site, server, url } = await loginSite();
  try {
    const p = await create({ name: "로그인 점검", spec: "# 휴가\n1. 남은 연차를 화면에 표시한다.\n2. 휴가를 신청할 수 있다.", targetUrl: url });
    await p.act("updateSettings", { fields: { setup: [{ type: "goto", target: "/" }, { type: "fill", target: "label=아이디", value: "qa" }, { type: "click", target: "role=button:로그인" }, { type: "expectText", target: "css=h1", value: "내 업무" }] } });
    await p.act("scanScreen", { path: "/home" });
    const sc = await wait(p, (x) => ["done", "error"].includes(x.scan.status));
    check("[로그인] 로그인 뒤 화면을 읽음", sc.screenMap.includes("css=#left"), sc.scan.message);
    const { project } = await pipeline(p);
    const [a, b] = project.tcs;
    await p.act("updateTc", { tcId: a.id, patch: { actions: [{ type: "goto", target: "/home" }, { type: "expectText", target: "css=#left", value: "3일" }] } });
    await p.act("updateTc", { tcId: b.id, patch: { actions: [{ type: "goto", target: "/home" }, { type: "expectVisible", target: "css=h1" }] } });
    const go = async (tcIds) => { await p.act("startRun", { tcIds }); return wait(p, (x) => ["done", "error"].includes(x.runs[0].status)); };
    site.logins = 0;
    let v = await go([a.id, b.id]);
    check("[결함] 실제 브라우저 이름 기록", /(Edge|Chrome|Chromium) \d+ \(Playwright\)/.test(v.defects[0]?.environment ?? ""), v.defects[0]?.environment);
    check("[로그인] 한 번 로그인해 모든 TC가 공유", site.logins === 1 && v.runs[0].results.find((r) => r.tcId === b.id)?.status === "PASS", `로그인 ${site.logins}회`);
    v = await go([a.id]);
    check("[재실행] 같은 결함을 새로 만들지 않음", v.defects.length === 1 && v.defects[0].seen === 2, `결함 ${v.defects.length}건, ${v.defects[0]?.seen}회 재현`);
    site.fixed = true;
    v = await go([a.id]);
    check("[재실행] 통과하면 해결 후보로 표시", !!v.defects[0].passedRunId);
    await p.act("updateDefect", { defectId: v.defects[0].id, patch: { status: "resolved" } });
    site.fixed = false;
    v = await go([a.id]);
    check("[재실행] 해결한 결함이 재발하면 다시 열림", v.defects.length === 1 && v.defects[0].status === "draft");
    const html = await (await fetch(`${HUB}/api/projects/${p.id}/export?type=report-html`)).text();
    check("[리포트] 결함·비교·스크린샷 포함", html.includes("새로 실패 " + a.id) && html.includes("data:image/png;base64") && html.includes("요구사항별 결과"), `${Math.round(html.length / 1024)}KB`);
    await p.act("updateSettings", { fields: { setup: [{ type: "goto", target: "/" }, { type: "fill", target: "label=아이디", value: "{{ANTHROPIC_API_KEY}}" }] } });
    v = await go([a.id]);
    check("[로그인] TEST_ 아닌 비밀 값은 입력하지 않음", v.runs[0].status === "error" && /TEST_로 시작/.test(v.runs[0].error), v.runs[0].error);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

boundaries();
const took = [];
const only = process.env.ONLY?.split(","); // ONLY=donation,hotel 처럼 일부만
const sections = [toolRental, optician, bathhouse, foodTruck, weekendFarm, billiardHall, boardGameCafe, bookstore, potteryStudio, sideDishShop, climbingGym, drivingSchool, photoStudio, fishingBoat, marathon, artSchool, bowling, carWash, sauna, zoo, karaoke, farmMarket, weddingHall, skiResort, careHome, repairVisit, fanClub, plants, healthCheck, shareHouse, store, escapeRoom, garage, lostFound, kidsCafe, moving, voting, golf, museum, carPrice, camping, swim, reading, watch, plant, trip, study, flowers, bus, vacuum, meeting, words, locker, ebook, todo, translate, runner, webtoon, remit, dating, parcel, calendar, navigation, weather, wedding, music, photos, football, park, meal, salon, apartment, blood, support, cafe, scooter, childcare, subscription, kiosk, budget, messenger, approval, medicine, ticket, auction, meetingRoom, delivery, lecture, hotel, parking, telecom, petcare, donation, rental, laundry, charger, survey, library, insurance, cinema, gym, airline, doorlock, civil, savings, market, queue, restaurant, warehouse, leave, ott, taxi, defectEdits, editor, game, troubles, policies, files, apiSpec, trickyScreen, pasted, revise, newTab, realForm, review, answers, regenerate, extraction, loginAndRerun, samples, domains, manual, ordinarySite].filter((f) => !only || only.includes(f.name));
// 워커를 기다리는 시간이 긴 묶음은 먼저 함께 시작하고, 나머지는 서버가 밀리지 않게 6개씩 돌린다
const SLOW = [loginAndRerun, editor, ordinarySite, hotel, troubles, trickyScreen, samples];
const quick = sections.filter((f) => !SLOW.includes(f));
const runSection = async (section) => {
  const start = Date.now();
  const ids = [];
  try {
    await made.run(ids, section);
  } finally {
    for (const id of ids) await api(`/api/projects/${id}`, undefined, "DELETE").catch(() => {});
  }
  took.push([section.name, Math.round((Date.now() - start) / 1000)]);
};
const lane = async () => {
  const errors = [];
  for (let next; (next = quick.shift()); ) await runSection(next).catch((e) => errors.push(`${next.name}: ${e.message ?? e}`));
  if (errors.length) throw new Error(errors.join("\n"));
};
for (const r of await Promise.allSettled([...sections.filter((f) => SLOW.includes(f)).map(runSection), ...Array.from({ length: 6 }, lane)])) {
  if (r.status === "rejected") {
    failed++;
    console.error("❌ 중단:", r.reason?.message);
  }
}
check("[전체] 스스로 만든 TC가 추상 표현 검사에 걸리지 않는다", !blurry.length, blurry.join(" | ") || "모든 과제");
check("[전체] 만든 TC와 문의에 깨진 조사가 없다", !clumsy.length, clumsy.slice(0, 5).join(" | ") || "모든 과제");
console.log("오래 걸린 부분:", took.sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, t]) => `${n} ${t}초`).join(", "));
console.log(failed ? `\n실패 ${failed}건` : "\n모두 통과");
process.exit(failed ? 1 : 0);
