import { handle } from "@/lib/http";
import { getProject, insertProject, listProjects, now, uid, HttpError } from "@/lib/db";
import { pickEngine, tcMetrics } from "@/lib/pipeline";
import { findSample, getSample } from "@/lib/samples";
import { finalStatus } from "@/lib/trace";
import { copyProject, fromFile } from "@/lib/transfer";
import { resolveDomain, suggestDomain } from "@/lib/domains";
import { isOpenDefect, PLATFORMS, type Project } from "@/lib/types";

export const dynamic = "force-dynamic";

/** 첫 화면에서 과제를 열지 않고도 마지막 실행이 어떻게 됐는지 보이게 한다 */
function lastRunOf({ runs: [r] }: Project) {
  if (!r) return undefined;
  const n = (s: string) => r.results.filter((x) => finalStatus(x) === s).length;
  return { status: r.status, manual: r.kind === "manual", at: r.createdAt, done: r.results.length, all: r.tcIds.length, pass: n("PASS"), fail: n("FAIL"), blocked: n("BLOCKED") };
}

/** 기획서 문장이나 결함 제목에 찾는 말이 모두 든 줄 하나 */
function lineWith(p: Project, words: string[]) {
  const has = (s: string) => words.every((w) => s.toLowerCase().includes(w));
  const line = p.spec.split("\n").map((l) => l.replace(/^[\s#>*\-\d.)]+/, "").trim()).find((l) => l && has(l));
  if (line) return `기획서: ${line}`;
  const defect = p.defects.find((d) => has(`${d.id} ${d.jiraKey ?? ""} ${d.title}`));
  return defect && `결함: ${defect.title}`;
}

export async function GET(req: Request) {
  const find = new URL(req.url).searchParams.get("find");
  if (find !== null) {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    return handle(() => (words.length ? listProjects() : []).flatMap((p) => { const line = lineWith(p, words); return line ? [{ id: p.id, line: line.slice(0, 160) }] : []; }));
  }
  return handle(() =>
    listProjects().map((p) => ({
      id: p.id,
      name: p.name,
      domain: resolveDomain(p).label,
      updatedAt: p.updatedAt,
      archived: !!p.archivedAt,
      hasPolicy: !!p.policy.trim(),
      engine: p.engine,
      stage: p.defects.length ? 5 : p.runs.length ? 4 : p.tcs.length ? 3 : p.design ? 2 : p.analysis ? 1 : 0,
      openP0: p.analysis?.questions.filter((q) => q.priority === "P0" && q.status === "open").length ?? 0,
      tcCount: p.tcs.filter((t) => t.status !== "deleted").length,
      defects: p.defects.filter(isOpenDefect).length,
      metrics: tcMetrics(p),
      lastRun: lastRunOf(p),
    })),
  );
}

/** 이미 있는 이름이면 뒤에 붙여 구분한다: "앱 점검 (가져옴)", "앱 점검 (가져옴 2)" */
function freeName(base: string, mark: string) {
  const names = new Set(listProjects().map((x) => x.name));
  // 복사본을 또 복제해도 "(복사본) (복사본)"으로 길어지지 않게 하고, 이름 칸의 한도 100자를 지킨다
  const own = base.replace(new RegExp(`( \\(${mark}(?: \\d+)?\\))+$`), "") || base;
  const named = (tail: string) => `${own.slice(0, 100 - tail.length).trimEnd()}${tail}`;
  let name = named(` (${mark})`);
  for (let i = 2; names.has(name); i++) name = named(` (${mark} ${i})`);
  return name;
}

export async function POST(req: Request) {
  return handle(async () => {
    const body = (await req.json()) as Partial<Project> & { sample?: string; copyOf?: string; file?: unknown };
    if (body.file) {
      const made = fromFile(body.file);
      // 샘플의 테스트 대상은 이 허브가 띄우는 화면이라 주소가 PC마다 다르다
      if (findSample(made.spec)) made.targetUrl = new URL(req.url).origin;
      if (listProjects().some((x) => x.name === made.name)) made.name = freeName(made.name, "가져옴");
      insertProject(made);
      return { id: made.id, name: made.name };
    }
    if (body.copyOf) {
      const from = getProject(body.copyOf);
      if (!from) throw new HttpError(404, "복제할 과제를 찾을 수 없습니다.");
      const made = copyProject(from, freeName(from.name, "복사본"));
      insertProject(made);
      return { id: made.id };
    }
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
