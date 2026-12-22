import { getProject, listProjects, now, oldestQueued, updateProject } from "./db";
import { syncDefects } from "./pipeline";
import type { Project, Run } from "./types";

// 워커가 살아 있는지. 디스크에 남길 필요가 없으므로 메모리에만 둔다.
// (Next는 라우트마다 모듈이 따로 생길 수 있어 globalThis에 둔다)
type Beats = { started: number; seen: number; jobs: Map<string, number> };
const g = globalThis as typeof globalThis & { __qaBeats?: Beats };
const beats = (g.__qaBeats ??= { started: Date.now(), seen: 0, jobs: new Map() });

const ALIVE_MS = 10_000;
const STALE_MS = 20_000;

/** 워커가 말을 걸어올 때마다 기록한다. job은 실행 id 또는 scan:과제 id */
export function beat(job?: string) {
  beats.seen = Date.now();
  if (job) beats.jobs.set(job, beats.seen);
}

/** 허브를 막 켰을 때는 워커가 아직 접속하지 않았을 수 있으므로 켜진 것으로 본다 */
export const workerAlive = () => Date.now() - Math.max(beats.seen, beats.started) < ALIVE_MS;

/** 이 과제의 대기 중인 실행보다 먼저 처리될 다른 실행의 수 (지금 돌고 있는 것 포함) */
export function aheadOf(p: Project) {
  const mine = oldestQueued(p);
  if (!mine) return 0;
  return listProjects().flatMap((x) => x.runs).filter((r) => r.id !== mine.id && r.kind !== "manual" && (r.status === "running" || (r.status === "queued" && r.createdAt < mine.createdAt))).length;
}

const stale = (job: string, since?: string) => Date.now() - Math.max(beats.jobs.get(job) ?? 0, beats.started, since ? +new Date(since) : 0) > STALE_MS;
const autoRunning = (r: Run) => r.kind !== "manual" && r.status === "running";

/** 앱을 끄거나 워커가 죽어서 끝나지 못한 작업을 정리한다. 두면 과제가 "실행 중"에 잠긴다. */
export function getSwept(id: string): Project | undefined {
  const p = getProject(id);
  if (!p) return p;
  const lost = p.runs.filter((r) => autoRunning(r) && stale(r.id, r.startedAt)).map((r) => r.id);
  const scan = p.scan?.status === "running" && stale(`scan:${id}`, p.scan.requestedAt);
  if (!lost.length && !scan) return p;
  return updateProject(id, (x) => {
    if (scan && x.scan) x.scan = { ...x.scan, status: "error", message: "화면을 읽던 워커가 멈췄습니다. 다시 시도해 주세요." };
    for (const r of x.runs.filter((y) => lost.includes(y.id))) {
      closeRun(x, r, "error");
      r.error = `실행하던 워커가 도중에 멈췄습니다. 끝낸 ${r.results.length}건의 결과는 남겨 두었습니다.`;
    }
  }, lost.length ? "④ 워커가 멈춰 실행을 정리함" : undefined);
}

export function closeRun(p: Project, r: Run, status: Run["status"]) {
  r.status = status;
  r.finishedAt = now();
  syncDefects(p, r);
}
