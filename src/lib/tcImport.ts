import { TC_BATCH, TC_COLUMNS, type TcField, type TestCase } from "./types";

/** 엑셀에서 고칠 수 있는 칸. 자동 실행·검수 상태는 화면에서만 바꾼다 */
const EDITABLE: TcField[] = ["reqId", "platform", "depth1", "depth2", "depth3", "type", "priority", "risk", "precondition", "testData", "steps", "expected", "note"];
const CHOICES: Partial<Record<TcField, readonly string[]>> = { type: ["기능", "UI", "예외", "경계값", "회귀"], priority: ["High", "Medium", "Low"], risk: ["R1", "R2", "R3", "R4"] };

/** 엑셀에서 흔히 쓰는 다른 표기 */
const ALIAS: Partial<Record<TcField, Record<string, string>>> = { priority: { 높음: "High", 상: "High", 보통: "Medium", 중간: "Medium", 중: "Medium", 낮음: "Low", 하: "Low" } };

/** 내보낸 파일의 검수 상태 */
export const STATUS: Record<TestCase["status"], string> = { draft: "초안", reviewed: "검수 완료", deleted: "삭제" };

type Patch = Partial<Record<TcField, string>>;
export interface ImportPlan {
  changes: { id: string; patch: Patch; was: Patch }[];
  adds: Patch[];
  errors: string[];
  /** 가져오지 않는 것. 조용히 버리면 팀원이 적은 의견을 놓친다 */
  notes: string[];
}

/** 파일과 지금 TC를 견주어 달라진 칸만 고른다. 파일에 없는 TC는 지우지 않고 그대로 둔다 */
export function planImport(rows: string[][], tcs: TestCase[], reqIds: string[], platforms: string[], batch: number): ImportPlan {
  const [head = [], ...body] = rows;
  const at = new Map(TC_COLUMNS.map(([k, label]) => [k as TcField, head.findIndex((h) => h.trim() === label)]));
  const plan: ImportPlan = { changes: [], adds: [], errors: [], notes: [] };
  if (at.get("id")! < 0) return { ...plan, errors: ["TC-ID 칸을 찾지 못했습니다. [엑셀 내보내기]로 받은 파일의 첫 줄은 그대로 두고 고쳐 주세요."] };
  const made = head.findIndex((h) => h.trim() === TC_BATCH);
  if (made >= 0 && body.some((r) => r[made]?.trim() && Number(r[made]) !== batch)) return { ...plan, errors: ["TC를 다시 만들기 전에 받은 파일입니다. 같은 번호가 다른 TC일 수 있어 가져오지 않습니다. 새로 내보낸 파일에 고친 내용을 옮겨 주세요."] };
  const choices = { ...CHOICES, reqId: reqIds, platform: platforms };
  const mine = new Set<string>([...TC_COLUMNS.map(([, label]) => label), "최근 결과", "실행 메모", TC_BATCH]);
  const extra = head.filter((h, i) => h.trim() && !mine.has(h.trim()) && body.some((r) => r[i]?.trim()));
  if (extra.length) plan.notes.push(`가져오지 않는 칸: ${extra.join(", ")}. 남길 내용은 [비고] 칸에 옮겨 적으세요.`);
  const seen = new Set<string>();
  let [judged, same] = [0, 0];
  body.forEach((row, i) => {
    const id = row[at.get("id")!]?.trim() ?? "";
    const name = id || `${i + 2 + ((rows as { skipped?: number }).skipped ?? 0)}번째 줄`;
    const tc = tcs.find((t) => t.id === id);
    if (id && !tc) return plan.errors.push(`${id}는 이 과제에 없습니다. 새 TC라면 TC-ID를 비워 두세요.`);
    if (id && seen.has(id)) return plan.errors.push(`${id}가 두 번 나옵니다. 하나만 남기거나, 새 TC라면 TC-ID를 비워 두세요.`);
    seen.add(id);
    const said = row[at.get("status")!]?.trim();
    if (tc && said && said !== STATUS[tc.status]) judged++;
    const [patch, was]: Patch[] = [{}, {}];
    for (const k of EDITABLE) {
      const col = at.get(k)!;
      if (col < 0 || col >= row.length) continue;
      // 내보낼 때 수식으로 실행되지 않게 붙인 '를 뗀다
      const typed = row[col].replace(/^'(?=[=+@\t-])/, "").trim();
      const list = (choices as Partial<Record<TcField, readonly string[]>>)[k];
      const value = ALIAS[k]?.[typed] ?? list?.find((x) => x.toLowerCase() === typed.toLowerCase()) ?? typed;
      if (tc ? value === String(tc[k] ?? "").replace(/\r\n?/g, "\n").trim() : !value) continue;
      if (list && !list.includes(value)) { plan.errors.push(`${name}의 ${TC_COLUMNS.find(([c]) => c === k)![1]} "${value}"은(는) 쓸 수 없습니다. 쓸 수 있는 값: ${list.join(", ")}`); continue; }
      patch[k] = value;
      if (tc) was[k] = String(tc[k] ?? "");
    }
    if (!Object.keys(patch).length) return;
    // 요구사항을 비운 새 줄을 아무 데나 붙이면 추적표가 틀어진다
    if (!tc && !patch.reqId && !plan.errors.some((e) => e.startsWith(`${name}의 REQ-ID`))) return plan.errors.push(`${name}의 REQ-ID를 적어 주세요. 어느 요구사항을 확인하는 TC인지 알아야 합니다.`);
    if (tc) plan.changes.push({ id, patch, was });
    else if (tcs.some((t) => t.status !== "deleted" && Object.entries(patch).every(([k, v]) => k === "note" || String(t[k as TcField] ?? "").trim() === v))) same++;
    else plan.adds.push(patch);
  });
  if (same) plan.notes.push(`이미 있는 TC와 똑같은 새 줄 ${same}건은 추가하지 않습니다.`);
  if (judged) plan.notes.push(`검수 상태를 바꾼 ${judged}건은 상태를 그대로 둡니다. 내용을 확인한 뒤 ③ 화면에서 [검수 완료]를 눌러 주세요.`);
  return plan;
}
