import { checkDesign, checkTcs } from "./gates";
import { claudeAnalyze, claudeDesign, claudeTcs, hasClaude } from "./engine/claude";
import { rulesAnalyze, rulesDesign, rulesTcs } from "./engine/rules";
import { SAMPLE_ANALYSIS, SAMPLE_BUDGET, SAMPLE_MATRIX, SAMPLE_REQUIREMENTS, SAMPLE_SPEC, sampleTestCases } from "./samples";
import { getProject, listProjects, now, uid, updateProject, HttpError } from "./db";
import type { Defect, EngineKind, Project, RunResult, TestCase } from "./types";

// ─────────────────────────────────────────────────────────────
// 파이프라인 오케스트레이터
// 각 단계는 앞 단계의 산출물을 입력으로 받고, 게이트를 통과해야 다음 단계로 간다.
// ─────────────────────────────────────────────────────────────

export function pickEngine(spec: string): EngineKind {
  if (hasClaude()) return "claude";
  return spec.trim() === SAMPLE_SPEC.trim() ? "demo" : "rules";
}

export const isSample = (p: Project) => p.spec.trim() === SAMPLE_SPEC.trim();
const engineOf = (p: Project): EngineKind => (p.engine === "claude" && !hasClaude() ? (isSample(p) ? "demo" : "rules") : p.engine);

const snapshot = (t: TestCase) => JSON.stringify({ steps: t.steps, expected: t.expected, testData: t.testData, precondition: t.precondition, type: t.type });

export async function analyze(id: string) {
  const p = mustGet(id);
  const engine = engineOf(p);
  const a = engine === "claude" ? await claudeAnalyze(p.spec, p.policy) : engine === "demo" ? structuredClone(SAMPLE_ANALYSIS) : rulesAnalyze(p.spec, p.policy);
  return updateProject(id, (x) => {
    x.analysis = { ...a, createdAt: now() };
    // 앞 단계가 바뀌면 뒤 단계 산출물은 무효
    x.design = undefined;
    x.tcs = [];
    x.tcGate = undefined;
  }, `① 요구사항 분석 완료 — PM 문의 ${a.questions.length}건 (P0 ${a.questions.filter((q) => q.priority === "P0").length}건)`);
}

export async function design(id: string) {
  const p = mustGet(id);
  if (!p.analysis) throw new HttpError(400, "요구사항 분석을 먼저 실행하세요.");
  const engine = engineOf(p);
  const answers = p.analysis.questions.filter((q) => q.answer).map((q) => `${q.id} ${q.question}\n→ ${q.answer}`).join("\n");
  const d =
    engine === "claude"
      ? await claudeDesign(p.spec, p.policy, answers, p.platforms)
      : engine === "demo"
        ? { requirements: structuredClone(SAMPLE_REQUIREMENTS), matrix: structuredClone(SAMPLE_MATRIX), budget: structuredClone(SAMPLE_BUDGET) }
        : rulesDesign(p.spec, p.platforms);
  const gate = checkDesign(d.requirements, d.matrix, d.budget);
  return updateProject(id, (x) => {
    x.design = { ...d, gate, engine, createdAt: now() };
    x.tcs = [];
    x.tcGate = undefined;
  }, `② 테스트 설계 완료 — REQ ${d.requirements.length}개, 계획 TC ${d.matrix.reduce((s, m) => s + m.planned, 0)}건, 게이트 ${gate.score}점`);
}

export async function generateTcs(id: string, force = false) {
  const p = mustGet(id);
  if (!p.design) throw new HttpError(400, "테스트 설계를 먼저 실행하세요.");
  if (!p.design.gate.passed && !force) throw new HttpError(409, `설계 게이트 ${p.design.gate.score}점 — 100점이어야 TC를 생성할 수 있습니다.`);
  const engine = engineOf(p);
  // 정답 TC: 다른 과제에서 QA가 검수 완료한 TC를 참조 예시로 주입
  const golden = listProjects().filter((x) => x.id !== id).flatMap((x) => x.tcs.filter((t) => t.status === "reviewed"));
  const tcs =
    engine === "claude"
      ? await claudeTcs(p.spec, p.policy, p.design.requirements, p.design.matrix, golden, p.screenMap)
      : engine === "demo"
        ? sampleTestCases()
        : rulesTcs(p.design.requirements, p.design.matrix);
  tcs.forEach((t) => (t.aiSnapshot = snapshot(t)));
  const gate = checkTcs(tcs, p.design.requirements, p.design.matrix);
  const openP0 = p.analysis?.questions.filter((q) => q.priority === "P0" && q.status === "open").length ?? 0;
  return updateProject(id, (x) => {
    x.tcs = tcs;
    x.tcGate = gate;
  }, `③ TC ${tcs.length}건 생성 — 게이트 ${gate.score}점${openP0 ? ` (미해결 P0 문의 ${openP0}건 경고)` : ""}`);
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
  return {
    id: uid("DEF"),
    runId,
    tcId: tc.id,
    reqId: tc.reqId,
    title: `[${tc.depth1}] ${tc.depth2} - ${tc.depth3}: 기대 결과와 다름`,
    severity: highRisk ? "Major" : tc.risk === "R4" ? "Minor" : "Major",
    priority: highRisk ? "High" : "Medium",
    environment: `${tc.platform} / ${p.runs.find((x) => x.id === runId)?.baseUrl ?? p.targetUrl} / Chromium (Playwright)`,
    precondition: tc.precondition,
    steps: [...tc.steps.split("\n").map((s) => s.replace(/^\d+\.\s*/, "")), `테스트 데이터: ${tc.testData}`],
    expected: tc.expected + (req ? ` (근거: ${req.id} ${req.title})` : ""),
    actual: r.message,
    screenshot: r.screenshot,
    status: "draft",
    createdAt: now(),
  };
}

function mustGet(id: string) {
  const p = getProject(id);
  if (!p) throw new HttpError(404, "과제를 찾을 수 없습니다.");
  return p;
}
