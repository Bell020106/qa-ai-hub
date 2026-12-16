import { handle } from "@/lib/http";
import { now, updateFirst } from "@/lib/db";

export const dynamic = "force-dynamic";

// 워커 → 서버 방향으로만 연결한다 (개인 PC 방화벽을 열 필요 없음).
// 워커가 주기적으로 호출해 대기 중인 실행 잡을 하나 가져간다.
export async function POST(req: Request) {
  return handle(async () => {
    const { workerId } = (await req.json().catch(() => ({}))) as { workerId?: string };
    const job = updateFirst((p) => {
      const run = [...p.runs].reverse().find((r) => r.status === "queued");
      if (!run) return undefined;
      run.status = "running";
      run.startedAt = now();
      run.workerId = workerId ?? "worker";
      p.events.unshift({ at: now(), message: `④ ${run.workerId}가 실행 시작 (TC ${run.tcIds.length}건)` });
      return {
        projectId: p.id,
        runId: run.id,
        baseUrl: run.baseUrl,
        tcs: p.tcs.filter((t) => run.tcIds.includes(t.id)),
      };
    });
    return { job: job ?? null };
  });
}
