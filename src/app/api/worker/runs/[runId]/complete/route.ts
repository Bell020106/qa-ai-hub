import { handle } from "@/lib/http";
import { now, updateProject, HttpError } from "@/lib/db";
import { syncDefects } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  return handle(async () => {
    const b = (await req.json()) as { projectId: string; error?: string; browser?: string };
    let summary: string | undefined;
    updateProject(b.projectId, (p) => {
      const run = p.runs.find((r) => r.id === runId);
      if (!run) throw new HttpError(404, "실행을 찾을 수 없습니다.");
      if (run.status !== "running") return; // 그사이 QA가 중단했거나 정리된 실행
      run.status = b.error ? "error" : "done";
      run.error = b.error;
      run.browser = b.browser;
      run.finishedAt = now();
      // FAIL → 결함 초안 자동 생성 (최종 등록 여부는 QA가 판정)
      const { added, reopened } = syncDefects(p, run);
      const c = (s: string) => run.results.filter((r) => r.status === s).length;
      summary = b.error
        ? `④ 실행 오류: ${b.error}`
        : `④ 실행 완료 — PASS ${c("PASS")} / FAIL ${c("FAIL")} / BLOCKED ${c("BLOCKED")} → ⑤ 새 결함 초안 ${added}건${c("FAIL") > added ? `, 기존 결함에 연결 ${c("FAIL") - added}건` : ""}${reopened ? ` (해결로 닫았던 결함 ${reopened}건이 다시 발생)` : ""}`;
    });
    updateProject(b.projectId, () => {}, summary);
    return { ok: true };
  });
}
