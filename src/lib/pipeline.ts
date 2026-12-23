import { finalStatus } from "./trace";
import { draftActions, screensOf } from "./draftActions";
import { specChange } from "./specChange";
import { answerGap } from "./answers";
import { headline } from "./failnote";
import { checkDesign, checkTcs } from "./gates";
import { claudeAnalyze, claudeDesign, claudeTcs, hasClaude } from "./engine/claude";
import { planOf, rulesAnalyze, rulesDesign, rulesTcs, splitRequirements } from "./engine/rules";
import { alignRefs, carryAnswers, carryChoices, carryDecisions, carryTcs, plain, stashTcs } from "./carry";
import { findSample } from "./samples";
import { resolveDomain } from "./domains";
import { getProject, listProjects, now, uid, updateProject, HttpError } from "./db";
import { DIRECT, isOpenDefect } from "./types";
import type { Action, Defect, Design, EngineKind, Project, Question, Run, RunResult, TestCase } from "./types";

// ─────────────────────────────────────────────────────────────
// 파이프라인 오케스트레이터
// 각 단계는 앞 단계의 산출물을 입력으로 받고, 게이트를 통과해야 다음 단계로 간다.
// ─────────────────────────────────────────────────────────────

export function pickEngine(spec: string): EngineKind {
  if (hasClaude()) return "claude";
  return findSample(spec) ? "demo" : "rules";
}

// 저장된 값보다 지금 상태를 우선한다: 키가 없어졌거나 샘플이 아니면 규칙 엔진
function engineOf(p: Project): EngineKind {
  if (p.engine === "claude" && hasClaude()) return "claude";
  if (p.engine === "rules") return "rules";
  return findSample(p.spec) ? "demo" : "rules";
}

const snapshot = (t: TestCase) => JSON.stringify({ steps: t.steps, expected: t.expected, testData: t.testData, precondition: t.precondition, type: t.type });

/** 문의마다 근거가 된 요구사항 문장을 적어 둔다 */
function stampBasis(questions: Question[], spec: string) {
  const texts = splitRequirements(spec);
  for (const q of questions) q.basis ??= q.reqRef ? texts[Number(q.reqRef.replace(/\D/g, "")) - 1] ?? "" : "";
}

/** 전에 만든 결함에는 근거 문장이 없으므로, 설계를 바꾸기 전에 적어 둔다 */
function stampRules(x: Project) {
  for (const d of x.defects) if (d.tcId === DIRECT) d.rule ??= x.design?.requirements.find((r) => r.id === d.reqId)?.description;
}

/** 기획서·정책을 고치고 다시 분석한다. 고치기 전 내용은 보관한다. */
export async function reviseSpec(id: string, spec: string, policy: string) {
  updateProject(id, (x) => {
    if (!spec.trim()) throw new HttpError(400, "기획서 내용을 입력하세요.");
    if (spec.trim() === x.spec.trim() && policy.trim() === x.policy.trim()) throw new HttpError(400, "바뀐 내용이 없습니다.");
    closeRuns(x);
    stampBasis(x.analysis?.questions ?? [], x.spec);
    x.specHistory = [{ spec: x.spec, policy: x.policy, replacedAt: now() }, ...(x.specHistory ?? [])].slice(0, 10);
    x.decisions = carryDecisions(x.decisions, splitRequirements(x.spec), splitRequirements(spec.trim()));
    x.spec = spec.trim();
    x.policy = policy.trim();
  }, "기획서 수정");
  return analyze(id);
}

export async function analyze(id: string) {
  const p = mustGet(id);
  const engine = engineOf(p);
  const dom = resolveDomain(p);
  const a = engine === "claude" ? await claudeAnalyze(p.spec, p.policy, dom) : engine === "demo" ? structuredClone(findSample(p.spec)!.analysis) : rulesAnalyze(p.spec, p.policy, dom);
  // API는 문구를 보여 주지 않고 응답한다
  if (engine === "rules" && p.platforms.every((x) => x === "API"))
    for (const q of a.questions)
      q.question = q.question.replace("어떤 동작을 하고 어떤 문구를 보여 주나요?", "어떤 상태 코드와 오류 내용을 응답하나요?").replace("어떻게 동작하고 어떤 문구를 보여 주나요?", "어떻게 처리하고 무엇을 응답하나요?").replace("보여 줄 동작과 문구는 무엇인가요?", "응답할 상태 코드와 오류 내용은 무엇인가요?");
  return updateProject(id, (x) => {
    stampBasis(x.analysis?.questions ?? [], x.spec);
    stampBasis(a.questions, x.spec);
    const before = x.analysis?.questions ?? [];
    const parkedAnswers = carryAnswers(before.filter((q) => !q.manual), a.questions, x.analysis?.parkedAnswers);
    const texts = splitRequirements(x.spec);
    const past = x.specHistory?.[0];
    carryChoices(before, a.questions, texts, past && specChange(splitRequirements(past.spec), texts).edited);
    x.analysis = { ...a, reqs: texts, parkedAnswers, createdAt: now() };
    stashTcs(x);
    stampRules(x);
    // 앞 단계가 바뀌면 뒤 단계 산출물은 무효
    x.design = undefined;
    closeRuns(x);
    x.tcs = [];
    x.tcGate = undefined;
  }, `① 요구사항 분석 완료 — PM 문의 ${a.questions.length}건 (P0 ${a.questions.filter((q) => q.priority === "P0").length}건)`);
}

/** QA가 정한 범위와 리스크를 설계에 반영한다 */
export function applyDecisions(d: Pick<Design, "requirements" | "matrix" | "budget">, platforms: Project["platforms"], decisions: Project["decisions"] = {}) {
  for (const r of d.requirements) {
    const picked = decisions[r.description.trim()];
    if (!picked) continue;
    Object.assign(r, picked);
    if (r.scope !== "진행" && r.scope !== "회귀") {
      d.matrix = d.matrix.filter((m) => m.reqId !== r.id);
      continue;
    }
    const mine = d.matrix.filter((m) => m.reqId === r.id);
    const rows = planOf([r], platforms).matrix;
    // 뺐다가 다시 넣었거나, 고위험으로 올려 예외·경계값이 더 필요해진 만큼만 더한다
    const more = !mine.length ? rows : r.risk === "R1" && !mine.some((m) => m.axis === "예외" || m.axis === "경계값") ? rows.filter((m) => m.axis === "예외" || m.axis === "경계값") : [];
    d.matrix.push(...more);
  }
  // 예산 설명의 요구사항 수도 지금 범위에 맞춘다
  const active = d.requirements.filter((r) => r.scope === "진행").length;
  for (const b of d.budget) b.rationale = b.rationale.replace(/^진행 REQ \d+개/, `진행 REQ ${active}개`);
  const at = new Map(d.requirements.map((r, i) => [r.id, i]));
  d.matrix.sort((a, b) => (at.get(a.reqId) ?? 0) - (at.get(b.reqId) ?? 0));
}

export async function design(id: string) {
  const p = mustGet(id);
  if (!p.analysis) throw new HttpError(400, "요구사항 분석을 먼저 실행하세요.");
  const engine = engineOf(p);
  const asked = engine === "rules" ? alignRefs(p.analysis.questions, splitRequirements(p.spec)) : p.analysis.questions;
  const answers = asked.filter((q) => q.answer && !answerGap(q.question, q.answer)).map((q) => `${q.id} ${q.question}\n→ ${q.answer}`).join("\n");
  const dom = resolveDomain(p);
  const sample = findSample(p.spec);
  const d =
    engine === "claude"
      ? await claudeDesign(p.spec, p.policy, answers, p.platforms, dom)
      : engine === "demo" && sample
        ? structuredClone({ requirements: sample.requirements, matrix: sample.matrix, budget: sample.budget })
        : rulesDesign(p.spec, p.platforms, dom, asked);
  const refs = engine === "demo" ? [] : alignRefs(asked, d.requirements.map((r) => r.description));
  applyDecisions(d, p.platforms, p.decisions);
  const gate = checkDesign(d.requirements, d.matrix, d.budget);
  return updateProject(id, (x) => {
    stashTcs(x);
    for (const q of x.analysis?.questions ?? []) q.reqRef = refs.find((r) => r.id === q.id)?.reqRef ?? q.reqRef;
    stampRules(x);
    x.design = { ...d, gate, engine, createdAt: now() };
    moveDirect(x);
    closeRuns(x);
    x.tcs = [];
    x.tcGate = undefined;
  }, `② 테스트 설계 완료 — REQ ${d.requirements.length}개, 계획 TC ${d.matrix.reduce((s, m) => s + m.planned, 0)}건, 게이트 ${gate.score}점`);
}

export async function generateTcs(id: string, force = false) {
  const p = mustGet(id);
  if (!p.design) throw new HttpError(400, "테스트 설계를 먼저 실행하세요.");
  if (!p.design.gate.passed && !force) throw new HttpError(409, `설계 게이트 ${p.design.gate.score}점 — 100점이어야 TC를 생성할 수 있습니다.`);
  const engine = engineOf(p);
  // 정답 TC: 다른 과제에서 QA가 검수 완료한 TC를 참조 예시로 주입 (같은 분야 우선)
  const sameDomain = (x: Project) => Number(!!p.domain && x.domain === p.domain && x.domainName === p.domainName);
  const golden = listProjects().filter((x) => x.id !== id).sort((a, b) => sameDomain(b) - sameDomain(a)).flatMap((x) => x.tcs.filter((t) => t.status === "reviewed"));
  const tcs =
    engine === "claude"
      ? await claudeTcs(p.spec, p.policy, p.design.requirements, p.design.matrix, golden, p.screenMap, resolveDomain(p))
      : engine === "demo"
        ? findSample(p.spec)!.testCases().filter((t) => p.design!.matrix.some((m) => m.reqId === t.reqId)).map((t) => ({ ...t, risk: p.design!.requirements.find((r) => r.id === t.reqId)?.risk ?? t.risk }))
        : rulesTcs(p.design.requirements, p.design.matrix, p.spec);
  tcs.forEach((t) => Object.assign(t, { aiSnapshot: snapshot(t), aiNote: t.note }));
  const reqs = p.design.requirements;
  const matrix = p.design.matrix;
  const openP0 = p.analysis?.questions.filter((q) => q.priority === "P0" && q.status === "open").length ?? 0;
  return updateProject(id, (x) => {
    closeRuns(x);
    stashTcs(x);
    // 문장에서 자동으로 채운 액션은 QA가 쓴 것이 아니므로 보관하지 않고, 바뀐 문장에 맞춰 다시 채운다
    const screens = screensOf(x.screenMap);
    const bare = (list: Action[]) => JSON.stringify(list.map((a) => [a.type, a.target ?? "", a.value ?? ""]));
    const auto = (x.carry?.tcs ?? []).filter((t) => {
      const draft = t.origin === "ai" && !tcEdited(t) && t.actions.length ? draftActions({ ...t, actions: [] }, x.carry!.reqs, screens) : undefined;
      return !!draft && bare(draft) === bare(t.actions);
    }).map((t) => { t.actions = []; t.automatable = false; return t.id; });
    const done = x.carry && carryTcs(x.carry, tcs, reqs, tcEdited);
    x.tcs = done?.tcs ?? tcs;
    if (done && auto.length) {
      const mine = new Set(auto.map((o) => done.moved[o]));
      for (const t of x.tcs.filter((t) => t.changed || mine.has(t.id))) {
        const draft = draftActions(t, reqs, screens);
        if (!draft) continue;
        [t.actions, t.automatable] = [draft, true];
        if (t.changed) done.summary.refilled++;
      }
    }
    x.carrySummary = done?.summary;
    const was = x.carry?.reqs;
    x.carry = undefined;
    if (x.design) x.design.tcsBehind = undefined;
    if (done) moveDefects(x, done.moved, was);
    x.tcVersion = (x.tcVersion ?? 0) + 1;
    x.tcGate = checkTcs(x.tcs, reqs, matrix);
  }, `③ TC ${tcs.length}건 생성${openP0 ? ` (미해결 P0 문의 ${openP0}건 경고)` : ""}`);
}

export function regate(p: Project) {
  if (p.design) p.tcGate = checkTcs(p.tcs, p.design.requirements, p.design.matrix);
}

export function tcEdited(t: TestCase) {
  return t.origin === "ai" && !!t.aiSnapshot && t.aiSnapshot !== snapshot(t);
}

/** AI 초안 대비 QA 최종본 지표 (활용률·수정률·삭제율) */
export function tcMetrics(p: Project) {
  const ai = p.tcs.filter((t) => t.origin === "ai");
  const deleted = ai.filter((t) => t.status === "deleted").length;
  const edited = ai.filter((t) => t.status !== "deleted" && tcEdited(t)).length;
  const reviewed = p.tcs.filter((t) => t.status === "reviewed").length;
  const manual = p.tcs.filter((t) => t.origin === "manual" && t.status !== "deleted").length;
  const pct = (n: number) => (ai.length ? Math.round((n / ai.length) * 1000) / 10 : 0);
  return {
    aiTotal: ai.length,
    deleted,
    edited,
    manual,
    reviewed,
    utilization: pct(ai.length - deleted),
    editRate: pct(edited),
    deleteRate: pct(deleted),
  };
}

/** FAIL 결과로부터 결함 리포트 초안을 만든다 */
export function draftDefect(p: Project, runId: string, r: RunResult): Defect | null {
  const tc = p.tcs.find((t) => t.id === r.tcId);
  if (!tc) return null;
  const req = p.design?.requirements.find((x) => x.id === tc.reqId);
  const highRisk = tc.risk === "R1";
  // 직접 실행한 결함은 QA가 적은 내용이 가장 좋은 제목이다
  // 앱이 꺼지거나 자료가 사라지는 결함은 요구사항의 리스크가 낮아도 가장 급하다
  const fatal = /(?:앱|프로그램|브라우저|서버|화면)[이가은는]?\s*(?:갑자기 |저절로 |바로 )?(?:강제 ?종료|종료됨|종료된다|죽|튕)|(?:앱|프로그램)[이가은는]?\s*(?:갑자기 |저절로 |바로 )?꺼(?:짐|진|졌|져)|크래시|crash|먹통|하얀 화면만|(?:데이터|자료|기록|저장한 [가-힣]+)[이가]?\s*(?:모두 |전부 |다 )?(?:사라(?:짐|진|졌|져)|유실|날아(?:감|갔))|(?:두 번|이중으로|이중|중복) 결제(?:됨|된|됐|되었|돼)|다른 (?:사람|사용자|회원)의? [^.]*(?:보임|보인다|노출)/i.test(r.message);
  const seen = r.mode === "manual" ? headline(r.message) : "";
  return {
    id: uid("DEF"),
    runId,
    tcId: tc.id,
    reqId: tc.reqId,
    title: seen ? `[${tc.depth1}] ${tc.depth2}: ${seen.length > 60 ? `${seen.slice(0, 60)}…` : seen}` : `[${tc.depth1}] ${tc.depth2} - ${tc.depth3}: 기대 결과와 다름`,
    severity: fatal ? "Critical" : highRisk ? "Major" : tc.risk === "R4" ? "Minor" : "Major",
    priority: fatal ? "Highest" : highRisk ? "High" : "Medium",
    environment: r.mode === "manual" ? `${tc.platform}${r.device ? ` / ${r.device}` : ""} / QA 수동 실행` : `${tc.platform} / ${p.runs.find((x) => x.id === runId)?.baseUrl ?? p.targetUrl} / ${p.runs.find((x) => x.id === runId)?.browser ?? "Chromium"} (Playwright)`,
    precondition: tc.precondition,
    // 절차에 값이 이미 적혀 있으면 되풀이하지 않고, 없으면 따라 하기 쉽게 맨 앞에 둔다
    steps: [...(!tc.testData || tc.steps.includes(tc.testData) ? [] : [`테스트 데이터를 준비한다: ${tc.testData}`]), ...tc.steps.split("\n").map((s) => s.replace(/^\d+\.\s*/, "")).filter((s) => !/^결과를 기대 결과와 비교한다\.?$/.test(s))],
    expected: tc.expected + (req ? ` (근거: ${req.id}${tc.expected.includes(req.description.replace(/\.$/, "")) ? "" : ` ${req.description.replace(/\.$/, "")}`})` : ""),
    actual: r.message,
    screenshot: r.screenshot,
    status: "draft",
    tcVersion: p.tcVersion,
    createdAt: now(),
  };
}

/** 수동 실행 중에 지운 TC는 아직 기록하지 않았으면 할 일에서 빼고, 되살리면 다시 넣는다 */
export function syncManualRun(p: Project) {
  const run = p.runs.find((r) => r.kind === "manual" && r.status === "running" && r.tcVersion === p.tcVersion);
  if (!run) return;
  const gone = (id: string) => p.tcs.find((t) => t.id === id)?.status === "deleted" && !run.results.some((r) => r.tcId === id);
  const all = new Set([...run.tcIds, ...(run.removed ?? [])]);
  const ids = p.tcs.map((t) => t.id).filter((id) => all.has(id));
  run.tcIds = ids.filter((id) => !gone(id));
  run.removed = ids.filter(gone);
  if (!run.tcIds.length) p.runs.splice(p.runs.indexOf(run), 1);
}

/** TC가 바뀌기 전에 진행 중인 실행을 정리한다. 두면 같은 번호의 다른 TC에 결과가 기록된다. */
function closeRuns(p: Project) {
  if (p.runs.some((r) => r.kind !== "manual" && (r.status === "queued" || r.status === "running"))) throw new HttpError(409, "자동 실행이 진행 중입니다. 끝나기를 기다리거나 ④ 실행에서 중단한 뒤 다시 만들어 주세요.");
  // 수동 실행은 기록한 결과까지만 살려 마무리하고, 기록이 없으면 지운다
  p.runs = p.runs.filter((r) => r.status !== "running" || r.results.length);
  for (const r of p.runs.filter((x) => x.status === "running")) {
    r.status = "done";
    r.finishedAt = now();
    syncDefects(p, r);
  }
}

/** 직접 찾은 결함은 TC가 없으므로, 근거로 적어 둔 문장을 새 설계에서 찾아 번호를 맞춘다 */
function moveDirect(p: Project) {
  const reqs = p.design?.requirements ?? [];
  const find = (text?: string) => reqs.find((r) => text !== undefined && plain(r.description) === plain(text));
  const past = p.specHistory?.[0];
  const { edited } = specChange(past ? splitRequirements(past.spec) : [], reqs.map((r) => r.description));
  for (const d of p.defects) {
    if (d.tcId !== DIRECT || d.rule === undefined) continue;
    const same = find(d.rule);
    const to = same ?? find(edited.find((e) => plain(e.from) === plain(d.rule!))?.to);
    d.reqId = to?.id ?? "-";
    if (!same && isOpenDefect(d)) Object.assign(d, { outdated: true, nowRule: to?.description ?? "" });
    // 뺐던 규칙이 되돌아왔다
    if (same && d.nowRule === "") d.outdated = d.nowRule = undefined;
    if (to) d.rule = to.description;
  }
}

/** TC를 다시 만들면 번호가 바뀐다. 이어받은 TC의 결함은 새 번호로 옮겨, 다시 실패해도 같은 결함으로 이어지게 한다. */
function moveDefects(p: Project, moved: Record<string, string>, was: { id: string; description: string }[] = []) {
  const now = (p.design?.requirements ?? []).map((r) => r.description);
  const { edited } = specChange(was.map((r) => r.description), now);
  for (const d of p.defects) {
    if (d.tcId === DIRECT) continue; // 설계할 때 옮겼다
    if (d.tcVersion !== p.tcVersion) continue;
    const tc = p.tcs.find((t) => t.id === moved[d.tcId]);
    if (!tc) {
      if (d.status !== "dismissed" && d.status !== "resolved") {
        d.outdated = true;
        const rule = was.find((r) => r.id === d.reqId)?.description;
        d.nowRule = rule === undefined ? undefined : now.includes(rule) ? rule : edited.find((e) => e.from === rule)?.to ?? "";
      }
      continue;
    }
    d.expected = d.expected.replace(`(근거: ${d.reqId}`, `(근거: ${tc.reqId}`);
    Object.assign(d, { tcId: tc.id, reqId: tc.reqId, tcVersion: (p.tcVersion ?? 0) + 1 });
  }
}

/** 실행 결과를 결함에 반영한다. 같은 TC의 열린 결함이 있으면 이어서 쓴다. */
export function syncDefects(p: Project, run: Run) {
  let [added, reopened] = [0, 0];
  const again = new Set<Defect>(); // 묶어 둔 TC가 이번에 실패한 결함
  for (const r of run.results) {
    // 해결로 닫은 결함이 다시 실패하면 그 결함을 다시 연다
    const open = p.defects.find((d) => d.tcId === r.tcId && d.tcVersion === run.tcVersion && d.status !== "dismissed");
    if (finalStatus(r) === "PASS" && open) open.passedRunId = run.id;
    if (finalStatus(r) !== "FAIL") continue;
    if (open && open.runId === run.id) continue;
    // 다른 결함으로 묶어 둔 TC면 새로 만들지 않고 그 결함이 되풀이된 것으로 센다
    const merged = !open && p.defects.find((d) => d.tcId === r.tcId && d.tcVersion === run.tcVersion && d.duplicateOf);
    const root = merged && p.defects.find((d) => d.id === merged.duplicateOf && d.status !== "dismissed");
    if (root) {
      again.add(root);
      continue;
    }
    const d = draftDefect(p, run.id, r);
    if (!d) continue;
    if (open) {
      open.seen = (open.seen ?? 1) + 1;
      open.passedRunId = undefined;
      if (open.status === "resolved") {
        open.status = open.jiraKey ? "registered" : "draft";
        open.reopenedRunId = run.id;
        reopened++;
      }
      // QA가 다듬은 제목·절차는 그대로 두고 증적만 최신으로
      Object.assign(open, { runId: run.id, actual: d.actual, screenshot: d.screenshot ?? open.screenshot });
    } else {
      const waived = p.defects.find((x) => x.tcId === r.tcId && x.tcVersion === run.tcVersion && x.status === "dismissed");
      p.defects.unshift({ ...d, seen: 1, ...(waived && { waivedId: waived.id }) });
      added++;
    }
  }
  for (const d of again) {
    d.passedRunId = undefined;
    if (!run.results.some((r) => r.tcId === d.tcId && finalStatus(r) === "FAIL")) d.seen = (d.seen ?? 1) + 1;
    if (d.status === "resolved") {
      d.status = d.jiraKey ? "registered" : "draft";
      d.reopenedRunId = run.id;
      reopened++;
    }
  }
  return { added, reopened };
}

/** QA가 결과를 다시 판정하면 결함도 따라간다. was는 판정을 바꾸기 전의 결과 */
export function judgeDefect(p: Project, run: Run, r: RunResult, was: RunResult["status"]) {
  if (run.status === "queued" || run.status === "running") return; // 실행이 끝날 때 판정까지 모아 한 번에 반영한다
  const status = finalStatus(r);
  const own = p.defects.filter((d) => d.tcId === r.tcId && d.tcVersion === run.tcVersion);
  const open = own.find((d) => d.status !== "dismissed");
  const root = open ? undefined : p.defects.find((d) => d.status !== "dismissed" && own.some((x) => x.duplicateOf === d.id));
  const here = own.find((d) => d.runId === run.id && !d.duplicateOf);
  if (status === "FAIL" && !open && !root) {
    if (here) here.status = "draft";
    else {
      const d = draftDefect(p, run.id, r);
      if (d) p.defects.unshift({ ...d, seen: 1 });
    }
    return;
  }
  const target = open ?? root;
  if (!target || status === was) return;
  // 이 실행에서만 나온 초안이면 거둔다
  if (status === "PASS" && was === "FAIL" && open?.runId === run.id && (open.seen ?? 1) === 1 && open.status === "draft") {
    open.status = "dismissed";
    return;
  }
  if (status === "FAIL") target.seen = (target.seen ?? 1) + 1;
  else if (was === "FAIL") target.seen = Math.max(1, (target.seen ?? 1) - 1);
  // 이보다 나중에 다시 해 본 결과가 있으면 지금 상태는 그 결과를 따른다
  if (p.runs.slice(0, p.runs.indexOf(run)).some((x) => x.tcVersion === run.tcVersion && x.results.some((y) => y.tcId === r.tcId && y.status !== "BLOCKED"))) return;
  if (status === "PASS") {
    if (open) open.passedRunId = run.id;
    return;
  }
  target.passedRunId = undefined;
  if (target.status === "resolved") Object.assign(target, { status: target.jiraKey ? "registered" : "draft", reopenedRunId: run.id });
}

function mustGet(id: string) {
  const p = getProject(id);
  if (!p) throw new HttpError(404, "과제를 찾을 수 없습니다.");
  return p;
}
