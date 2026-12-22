import { handle } from "@/lib/http";
import { insertProject, listProjects, now, uid, HttpError } from "@/lib/db";
import { pickEngine, tcMetrics } from "@/lib/pipeline";
import { getSample } from "@/lib/samples";
import { resolveDomain, suggestDomain } from "@/lib/domains";
import { isOpenDefect, PLATFORMS, type Project } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(() =>
    listProjects().map((p) => ({
      id: p.id,
      name: p.name,
      domain: resolveDomain(p).label,
      updatedAt: p.updatedAt,
      engine: p.engine,
      stage: p.defects.length ? 5 : p.runs.length ? 4 : p.tcs.length ? 3 : p.design ? 2 : p.analysis ? 1 : 0,
      openP0: p.analysis?.questions.filter((q) => q.priority === "P0" && q.status === "open").length ?? 0,
      tcCount: p.tcs.filter((t) => t.status !== "deleted").length,
      defects: p.defects.filter(isOpenDefect).length,
      metrics: tcMetrics(p),
    })),
  );
}

export async function POST(req: Request) {
  return handle(async () => {
    const body = (await req.json()) as Partial<Project> & { sample?: string };
    const sample = body.sample ? getSample(body.sample) : undefined;
    if (body.sample && !sample) throw new HttpError(400, "없는 샘플입니다.");
    const spec = sample ? sample.spec : (body.spec ?? "").trim();
    if (!spec) throw new HttpError(400, "기획서 내용을 입력하세요.");
    const platforms = PLATFORMS.filter((x) => (body.platforms ?? ["Web"]).includes(x));
    if (!platforms.length) throw new HttpError(400, "대상 플랫폼을 하나 이상 고르세요.");
    const p: Project = {
      id: uid("PRJ"),
      name: sample ? sample.name : body.name?.trim() || spec.split("\n").find((l) => l.trim())?.replace(/^#+\s*/, "").slice(0, 40) || "새 과제",
      domain: sample ? sample.domain : body.domain || suggestDomain(spec) || "general",
      domainName: body.domainName?.trim() || undefined,
      riskWords: body.riskWords?.trim() || undefined,
      createdAt: now(),
      updatedAt: now(),
      spec,
      policy: sample ? sample.policy : body.policy ?? "",
      platforms: sample ? ["Web"] : platforms,
      // 샘플의 테스트 대상은 이 허브가 함께 띄우는 데모 화면 (웹: :3000, 설치형 앱: 임의 포트)
      targetUrl: sample ? new URL(req.url).origin : body.targetUrl?.trim() || "",
      screenMap: sample ? sample.screenMap : body.screenMap ?? "",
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
