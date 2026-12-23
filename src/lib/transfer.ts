import { HttpError, now, uid } from "./db";
import { pickEngine } from "./pipeline";
import { ACTION_TYPES, PLATFORMS, type Action, type Project } from "./types";

/** 기획서부터 TC까지 그대로 두고, 실행 기록과 결함은 비운 새 과제를 만든다. 다음 버전을 시험할 때 쓴다 */
export function copyProject(p: Project, name: string): Project {
  const { runs: _runs, defects: _defects, scan: _scan, ...rest } = structuredClone(p);
  return { ...rest, id: uid("PRJ"), name, archivedAt: undefined, createdAt: now(), updatedAt: now(), runs: [], defects: [], events: [{ at: now(), message: `"${p.name}"에서 복제` }] };
}

const FORMAT = "qa-ai-hub-project";

/**
 * 준비 동작에서 비밀번호를 넣는 칸. 칸 이름으로 알 수 없으면(css=input[name=p]) 로그인 차례로 짐작한다:
 * 두 칸 이상 채우고 누르기 바로 앞의 칸. 잘못 짐작해도 받은 사람이 값을 다시 넣으면 된다
 */
function passwordFills(setup: Action[]) {
  return setup.filter((a, i) => {
    if (a.type !== "fill" || !a.value || /^\{\{.*\}\}$/.test(a.value)) return false;
    if (/비밀번호|암호|passw|pwd/i.test(a.target ?? "")) return true;
    return setup[i - 1]?.type === "fill" && ["click", "press"].includes(setup[i + 1]?.type ?? "");
  });
}

/** 다른 PC의 허브로 넘길 파일. 스크린샷은 빼고, 준비 동작에 그대로 적은 비밀번호는 가린다 */
export function toFile(p: Project) {
  const x = structuredClone(p);
  const passwords = passwordFills(x.setup ?? []);
  const plain = new Set(passwords.map((a) => a.value));
  // 같은 비밀번호를 TC의 실행 동작에도 적었으면 함께 가린다
  for (const a of [...passwords, ...x.tcs.flatMap((t) => t.actions).filter((a) => a.type === "fill" && plain.has(a.value) && a.value!.length >= 4)]) a.value = "{{TEST_PASSWORD}}";
  for (const d of x.defects) delete d.screenshot;
  for (const r of x.runs.flatMap((r) => r.results)) delete r.screenshot;
  delete x.scan;
  delete x.archivedAt;
  return { format: FORMAT, version: 1, exportedAt: now(), project: x };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const texts = (v: unknown, keys: string[]) => isObj(v) && keys.every((k) => typeof v[k] === "string");
const every = (v: unknown, ok: (x: Record<string, unknown>) => boolean) => Array.isArray(v) && v.every((x) => isObj(x) && ok(x));
const actions = (v: unknown) => every(v, (a) => ACTION_TYPES.includes(a.type as Action["type"]));

/** 받은 파일을 새 과제로 읽는다. 화면이 깨지지 않도록 모양이 다르면 통째로 받지 않는다 */
export function fromFile(raw: unknown): Project {
  if (!isObj(raw) || raw.format !== FORMAT || !isObj(raw.project)) throw new HttpError(400, "QA AI Hub에서 내보낸 과제 파일이 아닙니다.");
  if (raw.version !== 1) throw new HttpError(400, "더 새로운 버전에서 만든 파일입니다. 앱을 업데이트한 뒤 다시 가져오세요.");
  const x = raw.project;
  const ok =
    texts(x, ["name", "spec", "policy", "targetUrl", "screenMap"]) && String(x.spec).trim() !== "" &&
    Array.isArray(x.platforms) && x.platforms.length > 0 && x.platforms.every((v) => (PLATFORMS as readonly unknown[]).includes(v)) &&
    (x.setup === undefined || actions(x.setup)) &&
    (x.analysis === undefined || (isObj(x.analysis) && typeof x.analysis.summary === "string" && ["keyRequirements", "policyGaps"].every((k) => Array.isArray((x.analysis as Record<string, unknown>)[k])) && every(x.analysis.questions, (q) => texts(q, ["id", "question", "priority", "status"])) && (x.analysis.reqs === undefined || (Array.isArray(x.analysis.reqs) && x.analysis.reqs.every((t) => typeof t === "string"))))) &&
    (x.design === undefined || (isObj(x.design) && every(x.design.requirements, (r) => texts(r, ["id", "title", "description", "expected"]) && Array.isArray(r.conditions)) && every(x.design.matrix, (m) => texts(m, ["reqId", "axis"])) && Array.isArray(x.design.budget) && isObj(x.design.gate) && Array.isArray(x.design.gate.checks))) &&
    every(x.tcs, (t) => texts(t, ["id", "reqId", "steps", "expected", "testData", "status"]) && actions(t.actions)) &&
    every(x.runs, (r) => texts(r, ["id", "status"]) && Array.isArray(r.tcIds) && (r.removed === undefined || Array.isArray(r.removed)) && every(r.results, (v) => texts(v, ["tcId", "status", "message"]))) &&
    every(x.defects, (d) => texts(d, ["id", "tcId", "title", "actual", "expected", "status"]) && Array.isArray(d.steps)) &&
    every(x.events, (e) => texts(e, ["at", "message"]));
  if (!ok) throw new HttpError(400, "과제 파일의 내용이 손상되어 가져오지 않았습니다. 다시 내보낸 파일로 시도해 주세요.");
  // 같은 허브로 다시 가져와도 실행과 결함이 섞이지 않게 번호를 새로 붙인다
  const p = toFile(x as unknown as Project).project;
  const ids = new Map([...p.runs.map((r) => [r.id, uid("RUN")] as const), ...p.defects.map((d) => [d.id, uid("DEF")] as const)]);
  const at = (id?: string) => (id && ids.get(id)) || id;
  // 사람이 하던 수동 실행은 받은 쪽에서 이어서 한다. 자동 실행은 하던 워커가 여기에 없다
  p.runs = p.runs.map((r) => ({ ...r, id: at(r.id)!, ...(r.kind !== "manual" && (r.status === "queued" || r.status === "running") && { status: "error" as const, error: "다른 PC에서 실행하던 중에 내보낸 기록입니다." }) }));
  p.defects = p.defects.map((d) => ({ ...d, id: at(d.id)!, runId: at(d.runId)!, passedRunId: at(d.passedRunId), reopenedRunId: at(d.reopenedRunId), waivedId: at(d.waivedId), duplicateOf: at(d.duplicateOf) }));
  return { ...p, id: uid("PRJ"), engine: pickEngine(p.spec), updatedAt: now(), events: [{ at: now(), message: "과제 파일에서 가져옴" }, ...p.events] };
}
