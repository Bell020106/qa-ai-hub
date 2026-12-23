import { draftActions, screensOf } from "@/lib/draftActions";
import type { Filled } from "@/lib/runImport";
import { answerStatus } from "@/lib/answers";
import { FATAL, looksOnly } from "@/lib/failnote";
import { handle } from "@/lib/http";
import { aheadOf, closeRun, getSwept, workerAlive } from "@/lib/workers";
import { deleteProject, getProject, now, uid, updateProject, HttpError } from "@/lib/db";
import { reqTexts } from "@/lib/reqs";
import { checkDesign } from "@/lib/gates";
import { finalStatus, VERDICT } from "@/lib/trace";
import { analyze, applyDecisions, design, generateTcs, judgeDefect, regate, reviseSpec, syncDefects, syncManualRun, tcEdited, tcMetrics } from "@/lib/pipeline";
import { hasClaude, MODEL } from "@/lib/engine/claude";
import { dropShot, ownShot, saveShot } from "@/lib/shots";
import { createJiraIssue, jiraConfigured } from "@/lib/jira";
import { CUSTOM_DOMAIN, DOMAINS, resolveDomain } from "@/lib/domains";
import { ACTION_TYPES, DIRECT, isOpenDefect, TARGETLESS, type Action, type Defect, type Project, type Run, type RunResult, type RunStatus, type TestCase } from "@/lib/types";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

function view(p: Project) {
  return {
    project: { ...p, tcs: p.tcs.map((t) => ({ ...t, edited: tcEdited(t) })) },
    metrics: tcMetrics(p),
    domain: (({ label, r1 }) => ({ label, r1 }))(resolveDomain(p)),
    env: { claude: hasClaude(), model: MODEL, jira: jiraConfigured(), worker: workerAlive(), ahead: aheadOf(p), desktop: !!process.env.QA_HUB_DATA_DIR },
  };
}

export async function GET(_: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(() => {
    const p = getSwept(id);
    if (!p) throw new HttpError(404, "과제를 찾을 수 없습니다.");
    return view(p);
  });
}

export async function DELETE(_: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(() => {
    deleteProject(id);
    return { ok: true };
  });
}

type Body = {
  type: string;
  spec?: string;
  policy?: string;
  qid?: string;
  answer?: string; from?: string;
  answers?: { qid: string; answer: string }[];
  tcId?: string;
  reqId?: string;
  patch?: Record<string, unknown>;
  /** 고친 칸의 고치기 전 값과, 화면이 보고 있던 결과물 */
  was?: Record<string, unknown>;
  seen?: { analysis: string; design: string; tc: number };
  force?: boolean;
  tcIds?: string[];
  /** 엑셀에서 고쳐 온 TC */
  changes?: { id: string; patch: Record<string, unknown>; was?: Record<string, unknown> }[];
  adds?: Record<string, unknown>[];
  runId?: string;
  verdict?: RunResult["verdict"];
  defectId?: string;
  /** 묶을 때 남길 결함 */
  into?: string;
  on?: boolean; fields?: Partial<Project>;
  path?: string;
  status?: RunStatus;
  message?: string;
  device?: string;
  /** 새로 붙인 화면(data URL). null이면 붙였던 것을 뺀다 */
  shot?: string | null;
};

const TC_EDITABLE: (keyof TestCase)[] = ["depth1", "depth2", "depth3", "type", "priority", "risk", "precondition", "testData", "steps", "expected", "note", "platform", "reqId"];
const DEFECT_EDITABLE: (keyof Defect)[] = ["title", "severity", "priority", "environment", "precondition", "steps", "expected", "actual", "note"];

/** 화면에서 온 액션을 검증한다. 형식이 틀린 액션은 실행 중 BLOCKED가 되기 전에 여기서 막는다. */
function cleanActions(raw: unknown): Action[] {
  if (!Array.isArray(raw)) throw new HttpError(400, "액션 형식이 올바르지 않습니다.");
  return raw.map((a: Partial<Action>, i) => {
    if (!a?.type || !ACTION_TYPES.includes(a.type)) throw new HttpError(400, `${i + 1}번 액션의 종류가 올바르지 않습니다.`);
    const target = String(a.target ?? "").trim();
    if (!target && !TARGETLESS.includes(a.type)) throw new HttpError(400, `${i + 1}번 액션(${a.type})의 대상이 비어 있습니다.`);
    return { type: a.type, target: target || undefined, value: a.value === undefined ? undefined : String(a.value) };
  });
}

function applySettings(p: Project, f: Partial<Project>) {
  if (typeof f.targetUrl === "string") p.targetUrl = f.targetUrl.trim();
  if (typeof f.screenMap === "string") p.screenMap = f.screenMap;
  if (typeof f.name === "string" && f.name.trim()) p.name = f.name.trim();
  if (typeof f.domain === "string") {
    if (f.domain !== CUSTOM_DOMAIN && !DOMAINS.some((d) => d.id === f.domain)) throw new HttpError(400, "없는 분야입니다.");
    p.domain = f.domain;
  }
  if (f.setup !== undefined) p.setup = cleanActions(f.setup);
  if (typeof f.domainName === "string") p.domainName = f.domainName.trim() || undefined;
  if (typeof f.riskWords === "string") p.riskWords = f.riskWords.trim() || undefined;
}

function screenUrl(base: string, path = "/") {
  let u: URL;
  try {
    u = new URL(path.trim() || "/", base);
  } catch {
    throw new HttpError(400, "테스트 대상 URL을 https://… 형식으로 입력하세요.");
  }
  if (!/^https?:$/.test(u.protocol)) throw new HttpError(400, "http 또는 https 주소만 쓸 수 있습니다.");
  return u.toString();
}

const isReady = (t: TestCase) => Boolean(t.steps.replace(/^\s*\d+\.\s*$/, "").trim() && t.expected.trim());
const isActive = (r: Run) => r.status === "queued" || r.status === "running";

function pick<T>(raw: Record<string, unknown> | undefined, keys: (keyof T)[]) {
  const src = raw as Partial<T> | undefined;
  const out: Partial<T> = {};
  for (const k of keys) if (src && src[k] !== undefined) out[k] = src[k];
  return out;
}

/** 새 TC의 대분류. 같은 요구사항의 다른 TC를 따른다 */
const areaOf = (p: Project, reqId?: string) => (p.tcs.find((t) => t.reqId === reqId) ?? p.tcs[0])?.depth1 ?? "";
const FIELD_NAME: Record<string, string> = { depth1: "대분류", depth2: "중분류", depth3: "소분류", type: "유형", priority: "우선순위", precondition: "사전 조건", testData: "테스트 데이터", steps: "절차", expected: "기대 결과", note: "비고", platform: "플랫폼", reqId: "REQ", actions: "실행 액션", title: "제목", severity: "심각도", environment: "환경", actual: "실제 결과", answer: "답변" };

/** 내가 보던 값이 그새 다른 창에서 바뀌었으면 덮어쓰지 않고 알린다. 새 값을 본 뒤 다시 저장하면 바뀐다. */
function guard(now: object, was: Record<string, unknown> | undefined, patch: Record<string, unknown> = {}) {
  const text = (v: unknown) => JSON.stringify(v ?? "");
  const cur = now as Record<string, unknown>;
  const hit = Object.keys(was ?? {}).filter((k) => k in FIELD_NAME && text(cur[k]) !== text(was![k]) && text(cur[k]) !== text(patch[k]));
  if (!hit.length) return;
  const value = typeof cur[hit[0]] === "string" ? ` 지금 저장된 값은 "${String(cur[hit[0]]).slice(0, 80)}"입니다.` : "";
  throw new HttpError(409, `다른 창에서 먼저 바꾼 칸이 있습니다: ${hit.map((k) => FIELD_NAME[k]).join(", ")}.${value} 그래도 바꾸려면 한 번 더 저장하세요.`, "conflict");
}

const BY_ANALYSIS = ["reviseSpec", "addQuestion", "updateQuestion", "answerQuestion", "answerQuestions"];
const BY_TC = ["bulkTcs", "decideReq", "updateTc", "addTc", "importTcs", "fillActions", "setTcStatus", "startRun", "startManualRun"];

/** 다시 만들면 Q-01, TC-001이 다른 내용이 된다. 옛 화면에서 온 번호로 고치지 않는다. */
function checkSeen(id: string, b: Body) {
  const p = b.seen && getProject(id);
  if (!p || !b.seen) return;
  const analysis = (p.analysis?.createdAt ?? "") !== b.seen.analysis;
  const tc = analysis || (p.design?.createdAt ?? "") !== b.seen.design || (p.tcVersion ?? 0) !== b.seen.tc;
  if ((BY_ANALYSIS.includes(b.type) && analysis) || (BY_TC.includes(b.type) && tc)) throw new HttpError(409, "다른 창에서 다시 만들어 저장하지 않았습니다. 최신 내용을 확인하세요.", "stale");
}

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(async () => {
    const b = (await req.json()) as Body;
    checkSeen(id, b);
    switch (b.type) {
      // ── 단계 실행 ──
      case "analyze":
        return view(await analyze(id));
      case "reviseSpec":
        return view(await reviseSpec(id, String(b.spec ?? ""), String(b.policy ?? "")));
      case "design":
        return view(await design(id));
      case "generateTcs":
        return view(await generateTcs(id, b.force));

      // ── ① PM 문의표 ──
      case "answerQuestion":
        return view(updateProject(id, (p) => {
          const q = p.analysis?.questions.find((x) => x.id === b.qid);
          if (!q) throw new HttpError(404, "문의를 찾을 수 없습니다.");
          guard(q, b.was, { answer: b.answer?.trim() });
          q.answer = b.answer?.trim() || undefined;
          q.answeredAt = now();
          q.status = answerStatus(q.question, q.answer);
          // 보관해 둔 이전 답변을 옮겨 쓴 것이면 목록에서 뺀다
          const parked = p.analysis!.parkedAnswers;
          const used = parked?.findIndex((x) => x.question === b.from && x.answer === q.answer) ?? -1;
          if (used >= 0) parked!.splice(used, 1);
        }, `PM 답변 기록 (${b.qid})`));

      // QA가 떠올린 질문을 문의표에 더한다
      case "addQuestion":
        return view(updateProject(id, (p) => {
          if (!p.analysis) throw new HttpError(400, "요구사항 분석을 먼저 실행하세요.");
          const question = String(b.patch?.question ?? "").trim();
          const priority = (["P0", "P1", "P2"] as const).find((x) => x === b.patch?.priority) ?? "P1";
          if (question.length < 5) throw new HttpError(400, "물어볼 내용을 적어 주세요.");
          const list = p.analysis.questions;
          const n = Math.max(0, ...list.map((q) => Number(q.id.replace(/\D/g, "")) || 0)) + 1;
          const basis = reqTexts(p)[Number(String(b.patch?.reqRef ?? "").replace(/\D/g, "")) - 1];
          list.push({ id: `Q-${String(n).padStart(2, "0")}`, priority, category: "정의 누락", reqRef: basis ? String(b.patch!.reqRef) : undefined, basis: basis ?? "", question, reason: "QA가 직접 추가", manual: true, status: "open" });
        }, "① QA가 문의 추가"));

      // 우선순위를 바꾸거나, 물을 필요가 없는 문의를 뺀다
      // 메신저용으로 복사한 문의를 보낸 것으로 적어, 새로 생긴 문의만 다시 보낼 수 있게 한다
      case "sentQuestions":
        return view(updateProject(id, (p) => {
          for (const q of p.analysis?.questions ?? []) if (q.status === "open" && b.tcIds?.includes(q.id)) q.sentAt ??= now();
        }));
      case "updateQuestion":
        return view(updateProject(id, (p) => {
          const list = p.analysis?.questions ?? [];
          const q = list.find((x) => x.id === b.qid);
          if (!q) throw new HttpError(404, "문의를 찾을 수 없습니다.");
          const priority = (["P0", "P1", "P2"] as const).find((x) => x === b.patch?.priority);
          if (priority) q.priority = q.picked = priority;
          if (b.patch?.dropped === true) {
            if (q.manual) list.splice(list.indexOf(q), 1);
            else q.status = "dropped";
          }
          if (b.patch?.dropped === false) q.status = answerStatus(q.question, q.answer);
        }, `① ${b.qid} ${b.patch?.priority ? `우선순위 ${b.patch.priority}` : b.patch?.dropped ? "묻지 않음" : "다시 묻기"}`));

      // PM이 채워 보낸 문의표를 한 번에 반영한다
      case "answerQuestions":
        return view(updateProject(id, (p) => {
          const list = Array.isArray(b.answers) ? b.answers : [];
          for (const { qid, answer } of list) {
            const q = p.analysis?.questions.find((x) => x.id === qid);
            if (!q || !String(answer ?? "").trim()) throw new HttpError(400, "답변을 반영할 문의를 찾을 수 없습니다.");
            Object.assign(q, { answer: String(answer).trim(), answeredAt: now(), status: answerStatus(q.question, String(answer)) });
          }
        }, `PM 답변 가져오기 (${b.answers?.length ?? 0}건)`));

      case "rename": {
        const name = String(b.fields?.name ?? "").trim().slice(0, 100);
        if (!name) throw new HttpError(400, "과제 이름을 입력하세요.");
        return view(updateProject(id, (p) => { p.name = name; }, `과제 이름을 "${name}"(으)로 바꿈`));
      }

      // 끝난 과제를 목록에서 치운다. 지우지 않으며 언제든 꺼낸다
      case "archive": {
        const on = b.on === true;
        const p = getProject(id);
        if (on && p?.runs.some((r) => r.kind !== "manual" && isActive(r))) throw new HttpError(409, "실행 중인 과제는 실행이 끝난 뒤 보관할 수 있습니다.");
        return view(updateProject(id, (x) => { x.archivedAt = on ? now() : undefined; }, on ? "과제 보관" : "보관한 과제를 다시 꺼냄"));
      }

      case "updateSettings":
        return view(updateProject(id, (p) => {
          applySettings(p, b.fields ?? {});
        }));

      // 워커에게 대상 화면을 열어 요소 목록을 읽어 오게 한다
      case "scanScreen":
        return view(updateProject(id, (p) => {
          applySettings(p, b.fields ?? {});
          if (!p.targetUrl) throw new HttpError(400, "테스트 대상 URL을 먼저 입력하세요.");
          p.scan = { status: "queued", url: screenUrl(p.targetUrl, b.path), requestedAt: now() };
        }, "화면 요소 읽기 요청"));

      // ── ③ TC 검수 ──
      // QA가 범위와 리스크를 정한다. AI나 규칙이 고른 값보다 앞선다
      case "decideReq":
        return view(updateProject(id, (p) => {
          const r = p.design?.requirements.find((x) => x.id === b.reqId);
          if (!p.design || !r) throw new HttpError(404, "요구사항을 찾을 수 없습니다.");
          const { scope, risk } = b.patch ?? {};
          // 다시 진행하기로 하면 뺐던 이유는 지운다
          const why = scope === "진행" || scope === "회귀" ? "" : typeof b.patch?.why === "string" ? b.patch.why.trim().slice(0, 200) : undefined;
          if ((scope !== undefined && !["진행", "회귀", "보류", "제외"].includes(String(scope))) || (risk !== undefined && !["R1", "R2", "R3", "R4"].includes(String(risk)))) throw new HttpError(400, "쓸 수 없는 범위나 리스크입니다.");
          const key = r.description.trim();
          p.decisions = { ...p.decisions, [key]: { ...p.decisions?.[key], ...(scope !== undefined && { scope: scope as typeof r.scope }), ...(risk !== undefined && { risk: risk as typeof r.risk }), ...(why !== undefined && { why: why || undefined }) } };
          applyDecisions(p.design, p.platforms, { [key]: p.decisions[key] });
          p.design.gate = checkDesign(p.design.requirements, p.design.matrix, p.design.budget);
          if (p.tcs.length) p.design.tcsBehind = true;
          regate(p);
        }, `② ${b.reqId} ${[b.patch?.scope && `범위를 ${b.patch.scope}${b.patch.scope === "진행" ? "으로" : "로"}`, b.patch?.risk && `리스크를 ${b.patch.risk}${b.patch.risk === "R3" ? "으로" : "로"}`, b.patch?.why !== undefined && "뺀 이유를"].filter(Boolean).join(", ")} 바꿈`));
      case "updateTc":
        return view(updateProject(id, (p) => {
          const t = p.tcs.find((x) => x.id === b.tcId);
          if (!t) throw new HttpError(404, "TC를 찾을 수 없습니다.");
          guard(t, b.was, b.patch);
          Object.assign(t, pick<TestCase>(b.patch, TC_EDITABLE));
          if (b.patch?.actions !== undefined) {
            t.actions = cleanActions(b.patch.actions);
            t.automatable = t.actions.length > 0;
          }
          // 절차나 기대 결과를 비우면 더는 정답 예시로 쓸 수 없다
          if (t.status === "reviewed" && !isReady(t)) t.status = "draft";
          regate(p);
        }));
      // 문장과 화면 요소로 읽을 수 있는 TC에 실행 액션을 채운다. 이미 액션이 있는 TC는 건드리지 않는다
      case "fillActions":
        return view(updateProject(id, (p) => {
          const screens = screensOf(p.screenMap);
          let n = 0;
          for (const t of p.tcs.filter((x) => b.tcIds?.includes(x.id))) {
            const actions = draftActions(t, p.design?.requirements ?? [], screens);
            if (!actions) continue;
            [t.actions, t.automatable] = [cleanActions(actions), true];
            n++;
          }
          if (!n) throw new HttpError(409, "채울 수 있는 TC가 없습니다. 다른 창에서 이미 채웠을 수 있습니다.", "conflict");
        }, "③ 기획서 문장으로 실행 액션을 채움"));
      case "addTc":
        return view(updateProject(id, (p) => {
          const max = Math.max(0, ...p.tcs.map((t) => Number(t.id.replace(/\D/g, "")) || 0));
          const reqId = (b.patch?.reqId as string | undefined) || p.design?.requirements.find((r) => r.scope === "진행")?.id || "REQ-001";
          const req = p.design?.requirements.find((r) => r.id === reqId);
          p.tcs.push({
            id: `TC-${String(max + 1).padStart(3, "0")}`, reqId, platform: p.platforms[0] ?? "Web",
            depth1: areaOf(p, reqId), depth2: req?.title ?? "", depth3: "", type: "기능", priority: "Medium", risk: req?.risk ?? "R3",
            precondition: "", testData: "", steps: "1. ", expected: "", automatable: false,
            status: "draft", note: "QA 직접 작성", actions: [], origin: "manual",
            ...pick<TestCase>(b.patch, TC_EDITABLE),
            ...(b.patch?.actions !== undefined && { actions: cleanActions(b.patch.actions), automatable: (b.patch.actions as unknown[]).length > 0 }),
          });
          regate(p);
        }, "QA가 TC 추가"));
      // 엑셀에서 고친 TC를 한 번에 반영한다. 하나라도 어긋나면 아무것도 바꾸지 않는다
      case "importTcs":
        return view(updateProject(id, (p) => {
          const { changes = [], adds = [] } = b;
          const known = (patch: Record<string, unknown>) => patch.reqId === undefined || p.design?.requirements.some((r) => r.id === patch.reqId);
          for (const c of changes) {
            const t = p.tcs.find((x) => x.id === c.id);
            if (!t) throw new HttpError(404, `${c.id}를 찾을 수 없습니다. 그 사이 TC가 다시 만들어졌는지 확인하세요.`);
            guard(t, c.was, c.patch);
          }
          if (![...changes.map((c) => c.patch), ...adds].every(known)) throw new HttpError(400, "이 과제에 없는 요구사항이 들어 있습니다.");
          for (const c of changes) {
            const t = p.tcs.find((x) => x.id === c.id)!;
            Object.assign(t, pick<TestCase>(c.patch, TC_EDITABLE));
            if (t.status === "reviewed" && !isReady(t)) t.status = "draft";
          }
          let max = Math.max(0, ...p.tcs.map((t) => Number(t.id.replace(/\D/g, "")) || 0));
          for (const patch of adds) {
            const req = p.design?.requirements.find((r) => r.id === patch.reqId) ?? p.design?.requirements.find((r) => r.scope === "진행");
            p.tcs.push({
              id: `TC-${String(++max).padStart(3, "0")}`, reqId: req?.id ?? "REQ-001", platform: p.platforms[0] ?? "Web",
              depth1: areaOf(p, req?.id), depth2: req?.title ?? "", depth3: "", type: "기능", priority: "Medium", risk: req?.risk ?? "R3",
              precondition: "", testData: "", steps: "", expected: "", automatable: false, status: "draft", note: "엑셀에서 추가", actions: [], origin: "manual",
              ...pick<TestCase>(patch, TC_EDITABLE),
            });
          }
          regate(p);
        }, `③ 엑셀에서 TC 가져오기: 수정 ${b.changes?.length ?? 0}건, 추가 ${b.adds?.length ?? 0}건`));
      case "setTcStatus":
        return view(updateProject(id, (p) => {
          const status = ((b.patch?.status as string) ?? "reviewed") as TestCase["status"];
          if (!["draft", "reviewed", "deleted"].includes(status)) throw new HttpError(400, "알 수 없는 상태입니다.");
          // 절차나 기대 결과가 빈 TC는 검수할 수 없다 (다음 과제의 정답 예시로 쓰이기 때문)
          const ready = (t: TestCase) => status !== "reviewed" || isReady(t);
          const all = p.tcs.filter((t) => t.status === "draft" && (!b.tcIds || b.tcIds.includes(t.id)) && ready(t));
          const one = p.tcs.find((t) => t.id === b.tcId);
          if (one && !ready(one)) throw new HttpError(400, "테스트 절차와 기대 결과를 채운 뒤 검수 완료할 수 있습니다.");
          const ids = b.tcId === "*" ? all.map((t) => t.id) : [b.tcId];
          p.tcs.forEach((t) => ids.includes(t.id) && (t.status = status));
          syncManualRun(p);
          regate(p);
        }, b.tcId === "*" ? `TC 일괄 검수 완료${b.tcIds ? ` (${b.tcIds.length}건 선택)` : ""}` : undefined));

      // 고른 TC를 한꺼번에 바꾼다
      case "bulkTcs":
        return view(updateProject(id, (p) => {
          const picked = p.tcs.filter((t) => b.tcIds?.includes(t.id));
          if (!picked.length) throw new HttpError(400, "TC를 고르세요.");
          const status = (["draft", "reviewed", "deleted"] as const).find((x) => x === b.patch?.status);
          const priority = (["High", "Medium", "Low"] as const).find((x) => x === b.patch?.priority);
          if (!status && !priority) throw new HttpError(400, "바꿀 내용을 고르세요.");
          for (const t of picked) {
            // 절차나 기대 결과가 빈 TC는 검수할 수 없고, 지운 TC는 복구부터 해야 한다
            if (status && !(status === "reviewed" && (!isReady(t) || t.status === "deleted"))) t.status = status;
            if (priority) t.priority = priority;
          }
          syncManualRun(p);
          regate(p);
        }, `③ TC ${b.tcIds?.length ?? 0}건 ${b.patch?.status === "deleted" ? "삭제" : b.patch?.status === "reviewed" ? "검수 완료" : b.patch?.status === "draft" ? "초안으로" : `우선순위 ${b.patch?.priority}`}`));

      // ── ④ 실행 ──
      case "startRun":
        return view(updateProject(id, (p) => {
          if (!p.tcs.length) throw new HttpError(400, "실행할 TC가 없습니다.");
          if (!p.targetUrl) throw new HttpError(400, "테스트 대상 URL을 먼저 입력하세요.");
          screenUrl(p.targetUrl);
          if (p.runs.some((r) => r.kind !== "manual" && isActive(r))) throw new HttpError(409, "이미 대기·실행 중인 실행이 있습니다.");
          // 브라우저로 할 수 있는 것은 Web TC뿐. 나머지는 수동 실행으로 기록한다.
          const tcIds = p.tcs.filter((t) => t.status !== "deleted" && t.platform === "Web" && (!b.tcIds?.length || b.tcIds.includes(t.id))).map((t) => t.id);
          if (!tcIds.length) throw new HttpError(400, "자동 실행할 Web TC가 없습니다. [수동 실행]으로 결과를 기록하세요.");
          p.runs.unshift({ id: uid("RUN"), kind: "auto", tcVersion: p.tcVersion, createdAt: now(), status: "queued", baseUrl: p.targetUrl, tcIds, results: [] });
        }, "④ 실행 요청 — 워커 대기 중"));
      case "cancelRun":
        return view(updateProject(id, (p) => {
          const run = p.runs.find((r) => r.id === b.runId);
          if (!run || run.kind === "manual" || !isActive(run)) throw new HttpError(409, "이미 끝난 실행입니다.");
          closeRun(p, run, "canceled");
        }, "④ 실행을 중단함"));
      // 앱·기기·API처럼 브라우저로 못 하는 TC: QA가 직접 수행하고 결과를 남긴다
      case "startManualRun":
        return view(updateProject(id, (p) => {
          const tcIds = p.tcs.filter((t) => t.status !== "deleted" && (!b.tcIds?.length || b.tcIds.includes(t.id))).map((t) => t.id);
          if (!tcIds.length) throw new HttpError(400, "실행할 TC가 없습니다.");
          if (p.runs.some((r) => r.kind === "manual" && isActive(r))) throw new HttpError(409, "이미 진행 중인 수동 실행이 있어 그 화면을 열었습니다. 함께 기록하거나 먼저 마무리하세요.", "conflict");
          p.runs.unshift({ id: uid("RUN"), kind: "manual", tcVersion: p.tcVersion, createdAt: now(), startedAt: now(), status: "running", baseUrl: p.targetUrl, workerId: "QA 수동", tcIds, results: [] });
        }, "④ 수동 실행 시작"));
      case "recordManual":
        return view(updateProject(id, (p) => {
          const run = p.runs.find((r) => r.id === b.runId && r.kind === "manual");
          const tcId = b.tcId ?? "";
          if (!run || !run.tcIds.includes(tcId)) throw new HttpError(404, "수동 실행을 찾을 수 없습니다.");
          if (run.status !== "running") throw new HttpError(409, "다른 창에서 이미 마무리한 실행이라 기록하지 못했습니다.", "conflict");
          if (!b.status || !["PASS", "FAIL", "BLOCKED"].includes(b.status)) throw new HttpError(400, "결과를 PASS, FAIL, BLOCKED 중에서 고르세요.");
          const message = b.message?.trim() ?? "";
          if (b.status !== "PASS" && !message) throw new HttpError(400, "FAIL·BLOCKED는 실제로 본 결과를 적어 주세요.");
          const device = b.device?.trim().slice(0, 100) || undefined;
          const result: RunResult = { tcId, status: b.status, device, message: message || "QA가 기대 결과와 일치함을 확인", logs: [], durationMs: 0, mode: "manual", verdict: b.status === "FAIL" ? "confirmed" : undefined };
          // 같은 TC를 두 사람이 기록하면, 나중 PASS가 먼저 적은 FAIL을 말없이 지우지 않게 한다
          const old = run.results.find((r) => r.tcId === tcId);
          if (b.was && old && (old.status !== b.was.status || old.message !== b.was.message) && (old.status !== b.status || (b.status !== "PASS" && old.message !== message))) throw new HttpError(409, `다른 창에서 먼저 ${old.status}로 기록했습니다${old.status === "PASS" ? "" : `: ${old.message.slice(0, 80)}`}. 그래도 바꾸려면 한 번 더 누르세요.`, "conflict");
          result.screenshot = b.shot ? saveShot(run.id, tcId, b.shot) : b.shot === null ? undefined : old?.screenshot;
          if (old?.screenshot !== result.screenshot) dropShot(old?.screenshot);
          run.results = run.results.filter((r) => r.tcId !== tcId).concat(result);
        }));
      // 엑셀에 채워 온 결과를 한 번에 넣는다. 하나라도 받을 수 없으면 아무것도 넣지 않는다
      case "recordMany":
        return view(updateProject(id, (p) => {
          const run = p.runs.find((r) => r.id === b.runId && r.kind === "manual");
          if (!run) throw new HttpError(404, "수동 실행을 찾을 수 없습니다.");
          if (run.status !== "running") throw new HttpError(409, "다른 창에서 이미 마무리한 실행이라 기록하지 못했습니다.", "conflict");
          const next = ((b.adds ?? []) as unknown as Filled[]).map((x): RunResult => {
            const old = run.results.find((r) => r.tcId === x.tcId);
            const message = String(x.message ?? "").trim();
            if (!run.tcIds.includes(x.tcId) || !["PASS", "FAIL", "BLOCKED"].includes(x.status) || (x.status !== "PASS" && !message)) throw new HttpError(400, `${x.tcId}의 결과를 읽을 수 없습니다.`);
            if (old?.status !== x.was?.status || old?.message !== x.was?.message) throw new HttpError(409, `파일을 읽는 사이에 다른 창에서 ${x.tcId}의 결과를 바꿨습니다. 확인한 뒤 다시 가져와 주세요.`, "conflict");
            return { tcId: x.tcId, status: x.status, device: String(x.device ?? "").trim().slice(0, 100) || undefined, message: message || "QA가 기대 결과와 일치함을 확인", logs: [], durationMs: 0, mode: "manual", verdict: x.status === "FAIL" ? "confirmed" : undefined, screenshot: old?.screenshot };
          });
          run.results = run.results.filter((r) => !next.some((x) => x.tcId === r.tcId)).concat(next);
        }));
      // 잘못 누른 결과를 지워 다시 '대기'로 둔다
      case "clearManual":
        return view(updateProject(id, (p) => {
          const run = p.runs.find((r) => r.id === b.runId && r.kind === "manual");
          if (!run) throw new HttpError(404, "수동 실행을 찾을 수 없습니다.");
          if (run.status !== "running") throw new HttpError(409, "다른 창에서 이미 마무리한 실행이라 지우지 못했습니다.", "conflict");
          const old = run.results.find((r) => r.tcId === b.tcId);
          if (b.was && old && (old.status !== b.was.status || old.message !== b.was.message)) throw new HttpError(409, `다른 창에서 ${old.status}로 바꿔 지우지 않았습니다${old.status === "PASS" ? "" : `: ${old.message.slice(0, 80)}`}. 그래도 지우려면 한 번 더 누르세요.`, "conflict");
          dropShot(old?.screenshot);
          run.results = run.results.filter((r) => r.tcId !== b.tcId);
          syncManualRun(p); // 이미 지운 TC면 할 일로 되돌리지 않는다
        }));
      // 서버가 내려가는 등 같은 이유로 더 할 수 없을 때, 아직 기록하지 않은 것만 한 번에 BLOCKED로 둔다
      case "holdRest":
        return view(updateProject(id, (p) => {
          const run = p.runs.find((r) => r.id === b.runId && r.kind === "manual");
          if (!run) throw new HttpError(404, "수동 실행을 찾을 수 없습니다.");
          if (run.status !== "running") throw new HttpError(409, "다른 창에서 이미 마무리한 실행이라 기록하지 못했습니다.", "conflict");
          const message = b.message?.trim() ?? "";
          if (!message) throw new HttpError(400, "진행하지 못한 이유를 적어 주세요.");
          const rest = run.tcIds.filter((t) => (!b.tcIds || b.tcIds.includes(t)) && !run.results.some((r) => r.tcId === t));
          run.results.push(...rest.map((tcId): RunResult => ({ tcId, status: "BLOCKED", message, logs: [], durationMs: 0, mode: "manual" })));
        }));
      // 서버가 살아나면, 같은 이유로 한꺼번에 둔 BLOCKED를 다시 할 일로 돌린다
      case "unholdRest":
        return view(updateProject(id, (p) => {
          const run = p.runs.find((r) => r.id === b.runId && r.kind === "manual");
          if (!run) throw new HttpError(404, "수동 실행을 찾을 수 없습니다.");
          if (run.status !== "running") throw new HttpError(409, "다른 창에서 이미 마무리한 실행이라 되돌리지 못했습니다.", "conflict");
          const held = run.results.filter((r) => r.status === "BLOCKED" && r.message === b.message);
          held.forEach((r) => dropShot(r.screenshot));
          run.results = run.results.filter((r) => !held.includes(r));
          syncManualRun(p);
        }));
      case "commentRun":
        return view(updateProject(id, (p) => {
          const run = p.runs.find((r) => r.id === b.runId);
          if (!run) throw new HttpError(404, "실행 기록을 찾을 수 없습니다.");
          const next = b.message?.trim().slice(0, 1000) || undefined;
          if (b.was?.message !== undefined && (run.comment ?? "") !== b.was.message && run.comment !== next) throw new HttpError(409, `다른 창에서 먼저 바꿨습니다: "${(run.comment ?? "").slice(0, 80)}". 그래도 바꾸려면 한 번 더 저장하세요.`, "conflict");
          run.comment = next;
        }));
      case "finishManualRun":
        return view(updateProject(id, (p) => {
          const run = p.runs.find((r) => r.id === b.runId && r.kind === "manual");
          if (!run) throw new HttpError(404, "수동 실행을 찾을 수 없습니다.");
          // 두 번 마무리하면 같은 결함이 두 번 재현된 것으로 세어진다
          if (run.status !== "running") throw new HttpError(409, "다른 창에서 이미 마무리했습니다.", "conflict");
          run.status = "done";
          run.finishedAt = now();
          syncDefects(p, run);
        }, "④ 수동 실행 마무리"));
      case "judge":
        return view(updateProject(id, (p) => {
          const run = p.runs.find((r) => r.id === b.runId);
          const r = run?.results.find((x) => x.tcId === b.tcId);
          if (!run || !r) throw new HttpError(404, "실행 결과를 찾을 수 없습니다.");
          // 번호가 같아도 지금은 다른 TC일 수 있어, 엉뚱한 결함이 만들어진다
          if (run.tcVersion !== p.tcVersion) throw new HttpError(409, "TC를 다시 만들기 전의 실행이라 판정을 바꿀 수 없습니다. 지금 TC로 다시 실행하거나 ⑤ 결함에서 정리하세요.");
          if (!b.verdict || !["confirmed", "false-fail", "reclassified-pass", "reclassified-fail"].includes(b.verdict)) throw new HttpError(400, "알 수 없는 판정입니다.");
          const was = finalStatus(r);
          r.verdict = b.verdict;
          judgeDefect(p, run, r, was);
        }, `QA 판정: ${b.tcId} → ${VERDICT[b.verdict ?? ""] ?? b.verdict}`));

      // ── ⑤ 결함 ──
      // TC에 없는 동작을 써 보다가 찾은 결함
      case "addDefect":
        return view(updateProject(id, (p) => {
          const f = pick<Defect>(b.patch, [...DEFECT_EDITABLE, "reqId"]);
          const [title, actual] = [String(f.title ?? "").trim(), String(f.actual ?? "").trim()];
          if (!title || !actual) throw new HttpError(400, "제목과 실제 결과를 적어 주세요.");
          const req = p.design?.requirements.find((r) => r.id === f.reqId);
          const seen = `${title}\n${actual}`;
          const [fatal, looks] = [FATAL.test(seen), looksOnly(seen, String(f.expected ?? "") || (req?.description ?? ""))];
          p.defects.unshift({
            id: uid("DEF"), runId: "-", tcId: DIRECT, reqId: req?.id ?? "-", rule: req?.description, title, actual,
            severity: fatal ? "Critical" : looks ? "Minor" : "Major", priority: fatal ? "Highest" : looks ? "Low" : "Medium", environment: `${p.platforms.join(", ")} / QA가 직접 발견`, precondition: "",
            steps: Array.isArray(f.steps) ? f.steps.map(String).filter((s) => s.trim()) : [], expected: String(f.expected ?? "").trim() || (req ? req.description : ""),
            status: "draft", createdAt: now(),
          });
        }, "⑤ 직접 찾은 결함 추가"));
      case "updateDefect":
        return view(updateProject(id, (p) => {
          const d = p.defects.find((x) => x.id === b.defectId);
          if (!d) throw new HttpError(404, "결함을 찾을 수 없습니다.");
          guard(d, b.was, b.patch);
          Object.assign(d, pick<Defect>(b.patch, DEFECT_EDITABLE));
          if (b.patch?.status === "dismissed" || b.patch?.status === "resolved") {
            d.status = b.patch.status;
            d.reopenedRunId = undefined;
          }
          if (b.patch?.status === "draft") {
            d.status = d.jiraKey ? "registered" : "draft";
            d.duplicateOf = undefined;
          }
        }));
      // 다시 실행했을 때 통과한 결함을 한 번에 해결로 닫는다
      case "closePassed":
        return view(updateProject(id, (p) => {
          const list = p.defects.filter((d) => isOpenDefect(d) && d.passedRunId && (!b.tcIds || b.tcIds.includes(d.tcId)));
          if (!list.length) throw new HttpError(409, "닫을 결함이 없습니다. 다른 창에서 이미 닫았을 수 있습니다.", "conflict");
          for (const d of list) Object.assign(d, { status: "resolved", reopenedRunId: undefined });
        }, "⑤ 다시 확인해 통과한 결함을 해결로 닫음"));
      // 원인이 같은 결함을 하나만 남기고 묶는다
      case "mergeDefect":
        return view(updateProject(id, (p) => {
          const d = p.defects.find((x) => x.id === b.defectId);
          const into = p.defects.find((x) => x.id === b.into);
          if (!d || !into) throw new HttpError(404, "결함을 찾을 수 없습니다.");
          if (d === into || !isOpenDefect(into)) throw new HttpError(400, "열려 있는 다른 결함을 고르세요.");
          if (!isOpenDefect(d)) throw new HttpError(409, "이미 닫은 결함입니다.", "conflict");
          // 이 결함에 묶어 둔 것도 함께 옮긴다
          for (const x of p.defects) if (x.duplicateOf === d.id) x.duplicateOf = into.id;
          Object.assign(d, { status: "dismissed", duplicateOf: into.id, reopenedRunId: undefined });
        }, `⑤ 결함 묶음: ${b.defectId} → ${b.into}`));
      // 결함에 화면을 붙이거나 바꾼다
      case "shotDefect":
        return view(updateProject(id, (p) => {
          const d = p.defects.find((x) => x.id === b.defectId);
          if (!d) throw new HttpError(404, "결함을 찾을 수 없습니다.");
          const old = d.screenshot;
          d.screenshot = b.shot ? saveShot(p.id, d.id, b.shot) : undefined;
          if (ownShot(p.id, old)) dropShot(old);
        }));
      case "registerDefect": {
        const p0 = getProject(id);
        const d = p0?.defects.find((x) => x.id === b.defectId);
        if (!d) throw new HttpError(404, "결함을 찾을 수 없습니다.");
        if (!jiraConfigured()) throw new HttpError(400, "Jira 환경 변수가 없습니다. .env에 JIRA_BASE_URL·JIRA_EMAIL·JIRA_API_TOKEN을 설정하세요.");
        const key = await createJiraIssue(d);
        return view(updateProject(id, (p) => {
          const x = p.defects.find((y) => y.id === b.defectId)!;
          x.status = "registered";
          x.jiraKey = key;
        }, `⑤ Jira 등록: ${key}`));
      }
      default:
        throw new HttpError(400, `알 수 없는 작업: ${b.type}`);
    }
  });
}
