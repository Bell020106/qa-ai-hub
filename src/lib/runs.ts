import { finalStatus } from "./trace.ts";
import type { Run, RunStatus } from "./types";

/** TC마다 이 실행보다 앞선 가장 최근 결과와 비교한다. 일부만 다시 돌린 실행도 비교할 수 있다. runs는 최신순. */
export function compareRuns(cur: Run, runs: Run[]) {
  const older = runs.slice(runs.indexOf(cur) + 1).filter((r) => r.tcVersion === cur.tcVersion);
  const before = (tcId: string): RunStatus | undefined => {
    for (const r of older) {
      const hit = r.results.find((x) => x.tcId === tcId);
      if (hit) return finalStatus(hit);
    }
  };
  const pick = (now: RunStatus, was: RunStatus) => cur.results.filter((r) => finalStatus(r) === now && before(r.tcId) === was).map((r) => r.tcId);
  return { compared: cur.results.some((r) => before(r.tcId)), broken: pick("FAIL", "PASS"), fixed: pick("PASS", "FAIL"), still: pick("FAIL", "FAIL") };
}
