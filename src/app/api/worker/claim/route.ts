import { handle } from "@/lib/http";
import { now, oldestQueued, updateFirst } from "@/lib/db";
import { beat } from "@/lib/workers";

export const dynamic = "force-dynamic";

// 워커 → 서버 방향으로만 연결한다 (개인 PC 방화벽을 열 필요 없음).
// 워커가 주기적으로 호출해 대기 중인 실행 잡을 하나 가져간다.
export async function POST(req: Request) {
  return handle(async () => {
    const { workerId } = (await req.json().catch(() => ({}))) as { workerId?: string };
    beat();
    // 화면 요소 읽기는 짧으므로 실행보다 먼저 처리한다
    const scan = updateFirst((p) => {
      if (p.scan?.status !== "queued") return undefined;
      p.scan.status = "running";
      beat(`scan:${p.id}`);
      return { projectId: p.id, url: p.scan.url, baseUrl: p.targetUrl, setup: p.setup ?? [] };
    }, (p) => (p.scan?.status === "queued" ? p.scan.requestedAt : undefined));
    if (scan) return { scan };
    const job = updateFirst((p) => {
      const run = oldestQueued(p);
      if (!run) return undefined;
      run.status = "running";
      beat(run.id);
      run.startedAt = now();
      run.workerId = workerId ?? "worker";
      p.events.unshift({ at: now(), message: `④ ${run.workerId}가 실행 시작 (TC ${run.tcIds.length}건)` });
      return {
        projectId: p.id,
        runId: run.id,
        baseUrl: run.baseUrl,
        setup: p.setup ?? [],
        tcs: p.tcs.filter((t) => run.tcIds.includes(t.id)),
      };
    }, (p) => oldestQueued(p)?.createdAt);
    return { job: job ?? null };
  });
}
