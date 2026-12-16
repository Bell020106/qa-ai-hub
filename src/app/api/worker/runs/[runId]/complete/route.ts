import { handle } from "@/lib/http";
import { now, updateProject, HttpError } from "@/lib/db";
import { draftDefect } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  return handle(async () => {
    const b = (await req.json()) as { projectId: string; error?: string };
    let summary = "";
    updateProject(b.projectId, (p) => {
      const run = p.runs.find((r) => r.id === runId);
      if (!run) throw new HttpError(404, "실행을 찾을 수 없습니다.");
      run.status = b.error ? "error" : "done";
      run.error = b.error;
      run.finishedAt = now();
      // FAIL → 결함 초안 자동 생성 (최종 등록 여부는 QA가 판정)
      for (const r of run.results.filter((x) => x.status === "FAIL")) {
        if (p.defects.some((d) => d.runId === run.id && d.tcId === r.tcId)) continue;
        const d = draftDefect(p, run.id, r);
        if (d) p.defects.unshift(d);
      }
      const c = (s: string) => run.results.filter((r) => r.status === s).length;
      summary = b.error
        ? `④ 실행 오류: ${b.error}`
        : `④ 실행 완료 — PASS ${c("PASS")} / FAIL ${c("FAIL")} / BLOCKED ${c("BLOCKED")} → ⑤ 결함 초안 ${c("FAIL")}건`;
    });
    updateProject(b.projectId, () => {}, summary);
    return { ok: true };
  });
}
