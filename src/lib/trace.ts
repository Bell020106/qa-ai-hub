import { isOpenDefect, type Project, type RunResult } from "./types.ts";

/** QA 판정을 화면과 활동 로그에 적는 말 */
export const VERDICT: Record<string, string> = {
  confirmed: "QA 확인",
  "false-fail": "오판 (결함 아님)",
  "reclassified-pass": "재분류 → PASS",
  "reclassified-fail": "재분류 → FAIL",
};

/** QA 판정까지 반영한 결과 */
export const finalStatus = (r: RunResult) => (r.verdict === "false-fail" || r.verdict === "reclassified-pass" ? "PASS" : r.verdict === "reclassified-fail" ? "FAIL" : r.status);

export interface Trace { reqId: string; tcs: string[]; reviewed: number; pass: number; fail: number; blocked: number; waiting: number; defects: string[] }

/** 요구사항마다 TC가 몇 건이고, 지금 TC로 돌린 가장 최근 결과가 어떤지 */
export function traceOf(p: Pick<Project, "design" | "tcs" | "tcVersion" | "runs" | "defects">): Trace[] {
  const last = new Map<string, string>();
  for (const run of p.runs) if (run.tcVersion === p.tcVersion) for (const r of run.results) if (!last.has(r.tcId)) last.set(r.tcId, finalStatus(r));
  return (p.design?.requirements ?? []).map((q) => {
    const tcs = p.tcs.filter((t) => t.reqId === q.id && t.status !== "deleted");
    const n = (s?: string) => tcs.filter((t) => last.get(t.id) === s).length;
    return {
      reqId: q.id, tcs: tcs.map((t) => t.id), reviewed: tcs.filter((t) => t.status === "reviewed").length,
      pass: n("PASS"), fail: n("FAIL"), blocked: n("BLOCKED"), waiting: n(undefined),
      defects: p.defects.filter((d) => d.reqId === q.id && isOpenDefect(d) && !d.duplicateOf).map((d) => d.jiraKey || d.id),
    };
  });
}

export const traceText = (t: Trace) => (!t.tcs.length ? "TC 없음" : t.waiting === t.tcs.length ? "미실행" : t.fail ? "실패 있음" : t.blocked ? "막힘 있음" : t.waiting ? "일부만 실행" : "모두 통과");
