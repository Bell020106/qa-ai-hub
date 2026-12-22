import type { GateCheck, GateResult, MatrixRow, Requirement, TestCase, Budget } from "./types";

// ─────────────────────────────────────────────────────────────
// 품질 게이트
// LLM은 단계를 건너뛰거나 해피패스만 쓰는 경향이 있으므로
// 산출물을 코드로 검사하고, 100점이 아니면 다음 단계로 넘기지 않는다.
// ─────────────────────────────────────────────────────────────

/** 추상적인 기대 결과에 자주 나오는 표현. 검증 가능한 문장이 아니므로 금지. */
export const VAGUE_WORDS = ["정상적으로", "정상 동작", "올바르게", "문제없이", "적절히", "적절하게", "잘 된다", "잘 동작", "원활하게", "확인한다"];

/** 기획서에 없는 동작을 "기록해 PM에게 확인한다"고 적은 것은 할 일이 분명하다. 뒤에 붙인 기획서 문장도 기대 결과가 아니다 */
const judged = (expected: string) => expected.replace(/(.)\. 규칙: .*$/s, "$1").replaceAll("PM에게 확인한다", "")
  // "한 번 더 확인한다", "직원이 확인한다"는 앱이나 사람이 하는 동작이다
  .replace(/(?:한 번 더|다시 한 번|다시|[가-힣]{2,}[이가]) 확인한다/g, "");

function result(checks: GateCheck[]): GateResult {
  const total = checks.reduce((s, c) => s + c.weight, 0);
  const got = checks.filter((c) => c.passed).reduce((s, c) => s + c.weight, 0);
  const score = total ? Math.round((got / total) * 100) : 0;
  return { score, passed: score === 100, checks, checkedAt: new Date().toISOString() };
}

const active = (r: Requirement) => r.scope === "진행" || r.scope === "회귀";

/** ② 설계 게이트: 인벤토리 ↔ 매트릭스 ↔ 예산 정합성 */
export function checkDesign(reqs: Requirement[], matrix: MatrixRow[], budget: Budget[]): GateResult {
  const reqIds = new Set(reqs.map((r) => r.id));
  const mapped = new Set(matrix.map((m) => m.reqId));
  const unmapped = reqs.filter((r) => active(r) && !mapped.has(r.id));
  const orphan = matrix.filter((m) => !reqIds.has(m.reqId));
  const inactiveMapped = matrix.filter((m) => {
    const r = reqs.find((x) => x.id === m.reqId);
    return r && !active(r);
  });
  const r1 = reqs.filter((r) => active(r) && r.risk === "R1");
  const r1NoEdge = r1.filter((r) => !matrix.some((m) => m.reqId === r.id && (m.axis === "경계값" || m.axis === "예외")));
  const overCap = budget.filter((b) => {
    const planned = matrix.filter((m) => m.platform === b.platform).reduce((s, m) => s + m.planned, 0);
    return planned > b.cap;
  });
  const dupIds = reqs.map((r) => r.id).filter((id, i, a) => a.indexOf(id) !== i);

  return result([
    { name: "진행·회귀 REQ가 매트릭스에 100% 연결", weight: 35, passed: unmapped.length === 0, detail: unmapped.length ? `미연결: ${unmapped.map((r) => r.id).join(", ")}` : `${reqs.filter(active).length}개 모두 연결` },
    { name: "매트릭스가 존재하지 않는 REQ를 참조하지 않음", weight: 15, passed: orphan.length === 0, detail: orphan.length ? `고아 행: ${orphan.map((m) => m.reqId).join(", ")}` : "고아 행 없음" },
    { name: "보류·제외 REQ에 TC 계획 없음 (인벤토리-매트릭스 상태 일치)", weight: 15, passed: inactiveMapped.length === 0, detail: inactiveMapped.length ? `불일치: ${inactiveMapped.map((m) => m.reqId).join(", ")}` : "상태 일치" },
    { name: "R1(고위험) REQ는 경계값/예외 축 보유", weight: 20, passed: r1NoEdge.length === 0, detail: r1NoEdge.length ? `해피패스만 있음: ${r1NoEdge.map((r) => r.id).join(", ")}` : `R1 ${r1.length}개 모두 경계·예외 포함` },
    { name: "플랫폼별 계획 수량 ≤ 권장 상한", weight: 10, passed: overCap.length === 0, detail: overCap.length ? `상한 초과: ${overCap.map((b) => b.platform).join(", ")}` : "상한 이내" },
    { name: "REQ-ID 중복 없음", weight: 5, passed: dupIds.length === 0, detail: dupIds.length ? `중복: ${[...new Set(dupIds)].join(", ")}` : "중복 없음" },
  ]);
}

const REQUIRED: (keyof TestCase)[] = ["id", "reqId", "platform", "depth1", "depth2", "type", "priority", "precondition", "steps", "expected"];

/** ③ TC 게이트: 표준 준수 + 커버리지 + 해피패스 편중 방지 */
export function checkTcs(tcs: TestCase[], reqs: Requirement[], matrix: MatrixRow[]): GateResult {
  const live = tcs.filter((t) => t.status !== "deleted");
  const missing = live.filter((t) => REQUIRED.some((k) => !String(t[k] ?? "").trim()));
  const covered = new Set(live.map((t) => t.reqId));
  const uncovered = reqs.filter((r) => active(r) && !covered.has(r.id));
  const planned = matrix.reduce((s, m) => s + m.planned, 0);
  const vague = live.filter((t) => VAGUE_WORDS.some((w) => judged(t.expected).includes(w)));
  const ids = live.map((t) => t.id);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  const edge = live.filter((t) => t.type === "예외" || t.type === "경계값").length;
  const edgeRatio = live.length ? edge / live.length : 0;
  const unknownReq = live.filter((t) => !reqs.some((r) => r.id === t.reqId));

  return result([
    { name: "필수 컬럼 누락 0건", weight: 20, passed: missing.length === 0, detail: missing.length ? `누락: ${missing.map((t) => t.id).join(", ")}` : `${live.length}건 모두 채움` },
    { name: "진행·회귀 REQ 100% TC 연결", weight: 25, passed: uncovered.length === 0, detail: uncovered.length ? `TC 없음: ${uncovered.map((r) => r.id).join(", ")}` : "모든 REQ 커버" },
    { name: "설계 수량 대비 90% 이상 생성", weight: 15, passed: planned === 0 || live.length >= Math.ceil(planned * 0.9), detail: `계획 ${planned}건 / 생성 ${live.length}건` },
    { name: "추상적 기대 결과 0건 (예: '정상적으로')", weight: 20, passed: vague.length === 0, detail: vague.length ? `추상 표현: ${vague.map((t) => t.id).join(", ")}` : "모두 검증 가능한 문장" },
    { name: "예외·경계값 비율 ≥ 30% (해피패스 편중 방지)", weight: 10, passed: edgeRatio >= 0.3, detail: `${Math.round(edgeRatio * 100)}% (${edge}/${live.length})` },
    { name: "TC-ID 중복 0건 · 인벤토리에 있는 REQ만 참조", weight: 10, passed: dup.length === 0 && unknownReq.length === 0, detail: dup.length || unknownReq.length ? `중복 ${[...new Set(dup)].join(", ") || "-"} / 미등록 REQ ${unknownReq.map((t) => t.id).join(", ") || "-"}` : "이상 없음" },
  ]);
}
