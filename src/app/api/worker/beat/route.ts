import { handle } from "@/lib/http";
import { getProject } from "@/lib/db";
import { beat } from "@/lib/workers";

export const dynamic = "force-dynamic";

/** 실행 중인 워커의 생존 신호. 취소되었거나 과제가 지워졌으면 멈추라고 답한다. */
export async function POST(req: Request) {
  return handle(async () => {
    const b = (await req.json()) as { projectId: string; runId?: string };
    beat(b.runId ?? `scan:${b.projectId}`);
    const p = getProject(b.projectId);
    const live = b.runId ? p?.runs.some((r) => r.id === b.runId && r.status === "running") : p?.scan?.status === "running";
    return { cancel: !live };
  });
}
