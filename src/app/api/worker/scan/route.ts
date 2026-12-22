import { handle } from "@/lib/http";
import { updateProject } from "@/lib/db";

export const dynamic = "force-dynamic";

/** 워커가 읽은 화면 요소를 화면 요소 정의에 합친다. 이미 있는 요소는 QA가 쓴 설명을 지킨다. */
export async function POST(req: Request) {
  return handle(async () => {
    const b = (await req.json()) as { projectId: string; url: string; items?: { target: string; desc: string }[]; error?: string };
    updateProject(b.projectId, (p) => {
      if (!p.scan) return;
      if (b.error) {
        p.scan = { ...p.scan, status: "error", message: b.error };
        return;
      }
      const known = new Set(p.screenMap.split("\n").map((l) => l.split(/\s{2,}|\t/)[0].trim()));
      const fresh = (b.items ?? []).filter((i) => !known.has(i.target));
      if (fresh.length) {
        const u = new URL(b.url);
        const lines = [`경로: ${u.pathname}${u.search}`, ...fresh.map((i) => `${i.target}    ${i.desc}`)];
        p.screenMap = [p.screenMap.trimEnd(), lines.join("\n")].filter(Boolean).join("\n\n");
      }
      p.scan = { ...p.scan, status: "done", message: `요소 ${b.items?.length ?? 0}개를 찾아 ${fresh.length}개를 추가했습니다.` };
    }, b.error ? undefined : "화면 요소 읽기 완료");
    return { ok: true };
  });
}
