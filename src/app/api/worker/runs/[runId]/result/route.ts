import fs from "node:fs";
import path from "node:path";
import { handle } from "@/lib/http";
import { beat } from "@/lib/workers";
import { SCREEN_DIR, getProject, updateProject, HttpError } from "@/lib/db";
import type { RunResult } from "@/lib/types";

export const dynamic = "force-dynamic";

const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "");

export async function POST(req: Request, { params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  return handle(async () => {
    const b = (await req.json()) as { projectId: string; result: RunResult; screenshotBase64?: string };
    const result = { ...b.result };
    // 중단했거나 정리한 실행에 늦게 도착한 결과는 받지 않는다
    const live = getProject(b.projectId)?.runs.find((r) => r.id === runId);
    if (!live) throw new HttpError(404, "실행을 찾을 수 없습니다.");
    if (live.status !== "running") return { ok: true, cancel: true };
    beat(runId);
    if (b.screenshotBase64) {
      const dir = path.join(SCREEN_DIR, safe(runId));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${safe(result.tcId)}.png`), Buffer.from(b.screenshotBase64, "base64"));
      result.screenshot = `/api/screens/${safe(runId)}/${safe(result.tcId)}.png`;
    }
    updateProject(b.projectId, (p) => {
      const run = p.runs.find((r) => r.id === runId);
      if (!run) throw new HttpError(404, "실행을 찾을 수 없습니다.");
      run.results = run.results.filter((r) => r.tcId !== result.tcId).concat(result);
    });
    return { ok: true };
  });
}
