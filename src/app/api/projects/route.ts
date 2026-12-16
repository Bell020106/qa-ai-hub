import { handle } from "@/lib/http";
import { insertProject, listProjects, now, uid, HttpError } from "@/lib/db";
import { pickEngine, tcMetrics } from "@/lib/pipeline";
import { SAMPLE_NAME, SAMPLE_POLICY, SAMPLE_SCREEN_MAP, SAMPLE_SPEC } from "@/lib/samples";
import type { Platform, Project } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(() =>
    listProjects().map((p) => ({
      id: p.id,
      name: p.name,
      updatedAt: p.updatedAt,
      engine: p.engine,
      stage: p.defects.length ? 5 : p.runs.length ? 4 : p.tcs.length ? 3 : p.design ? 2 : p.analysis ? 1 : 0,
      openP0: p.analysis?.questions.filter((q) => q.priority === "P0" && q.status === "open").length ?? 0,
      tcCount: p.tcs.filter((t) => t.status !== "deleted").length,
      defects: p.defects.filter((d) => d.status !== "dismissed").length,
      metrics: tcMetrics(p),
    })),
  );
}

export async function POST(req: Request) {
  return handle(async () => {
    const body = (await req.json()) as Partial<Project> & { sample?: boolean };
    const sample = !!body.sample;
    const spec = sample ? SAMPLE_SPEC : (body.spec ?? "").trim();
    if (!spec) throw new HttpError(400, "기획서 내용을 입력하세요.");
    const platforms = (body.platforms?.length ? body.platforms : ["Web"]) as Platform[];
    const p: Project = {
      id: uid("PRJ"),
      name: sample ? SAMPLE_NAME : body.name?.trim() || spec.split("\n").find((l) => l.trim())?.replace(/^#+\s*/, "").slice(0, 40) || "새 과제",
      createdAt: now(),
      updatedAt: now(),
      spec,
      policy: sample ? SAMPLE_POLICY : body.policy ?? "",
      platforms: sample ? ["Web"] : platforms,
      targetUrl: sample ? "http://localhost:3000" : body.targetUrl?.trim() || "",
      screenMap: sample ? SAMPLE_SCREEN_MAP : body.screenMap ?? "",
      engine: pickEngine(spec),
      tcs: [],
      runs: [],
      defects: [],
      events: [{ at: now(), message: "기획서 등록" }],
    };
    insertProject(p);
    return { id: p.id };
  });
}
