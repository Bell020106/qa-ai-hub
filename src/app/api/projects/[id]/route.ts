import { handle } from "@/lib/http";
import { deleteProject, getProject, now, uid, updateProject, HttpError } from "@/lib/db";
import { analyze, design, draftDefect, generateTcs, regate, tcEdited, tcMetrics } from "@/lib/pipeline";
import { hasClaude, MODEL } from "@/lib/engine/claude";
import { createJiraIssue, jiraConfigured } from "@/lib/jira";
import type { Defect, Project, RunResult, TestCase } from "@/lib/types";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

function view(p: Project) {
  return {
    project: { ...p, tcs: p.tcs.map((t) => ({ ...t, edited: tcEdited(t) })) },
    metrics: tcMetrics(p),
    env: { claude: hasClaude(), model: MODEL, jira: jiraConfigured() },
  };
}

export async function GET(_: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(() => {
    const p = getProject(id);
    if (!p) throw new HttpError(404, "과제를 찾을 수 없습니다.");
    return view(p);
  });
}

export async function DELETE(_: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(() => {
    deleteProject(id);
    return { ok: true };
  });
}

type Body = {
  type: string;
  qid?: string;
  answer?: string;
  tcId?: string;
  patch?: Record<string, unknown>;
  force?: boolean;
  tcIds?: string[];
  runId?: string;
  verdict?: RunResult["verdict"];
  defectId?: string;
  fields?: Partial<Project>;
};

const TC_EDITABLE: (keyof TestCase)[] = ["depth1", "depth2", "depth3", "type", "priority", "risk", "precondition", "testData", "steps", "expected", "note", "platform", "reqId"];
const DEFECT_EDITABLE: (keyof Defect)[] = ["title", "severity", "priority", "environment", "precondition", "steps", "expected", "actual"];

function pick<T>(raw: Record<string, unknown> | undefined, keys: (keyof T)[]) {
  const src = raw as Partial<T> | undefined;
  const out: Partial<T> = {};
  for (const k of keys) if (src && src[k] !== undefined) out[k] = src[k];
  return out;
}

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(async () => {
    const b = (await req.json()) as Body;
    switch (b.type) {
      // ── 단계 실행 ──
      case "analyze":
        return view(await analyze(id));
      case "design":
        return view(await design(id));
      case "generateTcs":
        return view(await generateTcs(id, b.force));

      // ── ① PM 문의표 ──
      case "answerQuestion":
        return view(updateProject(id, (p) => {
          const q = p.analysis?.questions.find((x) => x.id === b.qid);
          if (!q) throw new HttpError(404, "문의를 찾을 수 없습니다.");
          q.answer = b.answer?.trim() || undefined;
          q.status = q.answer ? "answered" : "open";
        }, `PM 답변 기록 (${b.qid})`));

      case "updateSettings":
        return view(updateProject(id, (p) => {
          const f = b.fields ?? {};
          if (typeof f.targetUrl === "string") p.targetUrl = f.targetUrl.trim();
          if (typeof f.screenMap === "string") p.screenMap = f.screenMap;
          if (typeof f.name === "string" && f.name.trim()) p.name = f.name.trim();
        }));

      // ── ③ TC 검수 ──
      case "updateTc":
        return view(updateProject(id, (p) => {
          const t = p.tcs.find((x) => x.id === b.tcId);
          if (!t) throw new HttpError(404, "TC를 찾을 수 없습니다.");
          Object.assign(t, pick<TestCase>(b.patch, TC_EDITABLE));
          regate(p);
        }));
      case "addTc":
        return view(updateProject(id, (p) => {
          const max = Math.max(0, ...p.tcs.map((t) => Number(t.id.replace(/\D/g, "")) || 0));
          const reqId = (b.patch?.reqId as string | undefined) || p.design?.requirements.find((r) => r.scope === "진행")?.id || "REQ-001";
          p.tcs.push({
            id: `TC-${String(max + 1).padStart(3, "0")}`, reqId, platform: p.platforms[0] ?? "Web",
            depth1: "", depth2: "", depth3: "", type: "기능", priority: "Medium", risk: "R3",
            precondition: "", testData: "", steps: "1. ", expected: "", automatable: false,
            status: "draft", note: "QA 직접 작성", actions: [], origin: "manual",
            ...pick<TestCase>(b.patch, TC_EDITABLE),
          });
          regate(p);
        }, "QA가 TC 추가"));
      case "setTcStatus":
        return view(updateProject(id, (p) => {
          const ids = b.tcId === "*" ? p.tcs.filter((t) => t.status === "draft").map((t) => t.id) : [b.tcId];
          const status = ((b.patch?.status as string) ?? "reviewed") as TestCase["status"];
          p.tcs.forEach((t) => ids.includes(t.id) && (t.status = status));
          regate(p);
        }, b.tcId === "*" ? "TC 전체 검수 완료" : undefined));

      // ── ④ 실행 ──
      case "startRun":
        return view(updateProject(id, (p) => {
          if (!p.tcs.length) throw new HttpError(400, "실행할 TC가 없습니다.");
          if (!p.targetUrl) throw new HttpError(400, "테스트 대상 URL을 먼저 입력하세요.");
          if (p.runs.some((r) => r.status === "queued" || r.status === "running")) throw new HttpError(409, "이미 대기·실행 중인 실행이 있습니다.");
          const tcIds = (b.tcIds?.length ? b.tcIds : p.tcs.filter((t) => t.status !== "deleted").map((t) => t.id));
          p.runs.unshift({ id: uid("RUN"), createdAt: now(), status: "queued", baseUrl: p.targetUrl, tcIds, results: [] });
        }, "④ 실행 요청 — 워커 대기 중"));
      case "judge":
        return view(updateProject(id, (p) => {
          const run = p.runs.find((r) => r.id === b.runId);
          const r = run?.results.find((x) => x.tcId === b.tcId);
          if (!run || !r) throw new HttpError(404, "실행 결과를 찾을 수 없습니다.");
          r.verdict = b.verdict;
          const existing = p.defects.find((d) => d.runId === run.id && d.tcId === r.tcId);
          const isFail = b.verdict === "confirmed" ? r.status === "FAIL" : b.verdict === "reclassified-fail";
          if (isFail && !existing) {
            const d = draftDefect(p, run.id, r);
            if (d) p.defects.unshift(d);
          } else if (existing && !isFail && existing.status === "draft") {
            existing.status = "dismissed";
          } else if (existing && isFail && existing.status === "dismissed") {
            existing.status = "draft";
          }
        }, `QA 판정: ${b.tcId} → ${b.verdict}`));

      // ── ⑤ 결함 ──
      case "updateDefect":
        return view(updateProject(id, (p) => {
          const d = p.defects.find((x) => x.id === b.defectId);
          if (!d) throw new HttpError(404, "결함을 찾을 수 없습니다.");
          Object.assign(d, pick<Defect>(b.patch, DEFECT_EDITABLE));
          if (b.patch?.status === "dismissed" || b.patch?.status === "draft") d.status = b.patch.status;
        }));
      case "registerDefect": {
        const p0 = getProject(id);
        const d = p0?.defects.find((x) => x.id === b.defectId);
        if (!d) throw new HttpError(404, "결함을 찾을 수 없습니다.");
        if (!jiraConfigured()) throw new HttpError(400, "Jira 환경 변수가 없습니다. .env에 JIRA_BASE_URL·JIRA_EMAIL·JIRA_API_TOKEN을 설정하세요.");
        const key = await createJiraIssue(d);
        return view(updateProject(id, (p) => {
          const x = p.defects.find((y) => y.id === b.defectId)!;
          x.status = "registered";
          x.jiraKey = key;
        }, `⑤ Jira 등록: ${key}`));
      }
      default:
        throw new HttpError(400, `알 수 없는 작업: ${b.type}`);
    }
  });
}
