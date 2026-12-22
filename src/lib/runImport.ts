import type { Run, RunStatus } from "./types";

/** 수동 실행 결과를 적어 돌려받는 엑셀의 열 */
export const RUN_COLUMNS = ["TC-ID", "플랫폼", "확인할 것", "사전 조건", "테스트 데이터", "테스트 절차", "기대 결과", "결과", "실제 결과", "기기·버전", "실행 번호"] as const;

export interface Filled { tcId: string; status: RunStatus; message: string; device: string; was?: { status: RunStatus; message: string } }

const READ: [RegExp, RunStatus][] = [[/^(pass|통과|성공)$/i, "PASS"], [/^(fail|실패)$/i, "FAIL"], [/^(blocked|막힘|보류)$/i, "BLOCKED"]];

/** 채워 온 파일과 지금 실행을 견주어 새로 적거나 바뀐 결과만 고른다. 결과를 비운 줄은 아직 확인하지 않은 것으로 둔다 */
export function planResults(rows: string[][], run: Run): { filled: Filled[]; errors: string[] } {
  const [head = [], ...body] = rows;
  const at = (name: (typeof RUN_COLUMNS)[number]) => head.findIndex((h) => h.trim() === name);
  const [id, result, actual, device, made] = [at("TC-ID"), at("결과"), at("실제 결과"), at("기기·버전"), at("실행 번호")];
  if (id < 0 || result < 0) return { filled: [], errors: ["TC-ID와 결과 칸을 찾지 못했습니다. [결과 적을 엑셀 받기]로 받은 파일의 첫 줄은 그대로 두고 채워 주세요."] };
  if (made >= 0 && body.some((r) => r[made]?.trim() && r[made].trim() !== run.id)) return { filled: [], errors: ["다른 실행에서 받은 파일입니다. 이 실행에서 [결과 적을 엑셀 받기]로 받은 파일을 골라 주세요."] };
  const filled: Filled[] = [], errors: string[] = [];
  const seen = new Set<string>();
  const text = (r: string[], i: number) => (i < 0 ? "" : (r[i] ?? "").replace(/^'(?=[=+@\t-])/, "").trim());
  for (const r of body) {
    const [tcId, said, message] = [text(r, id), text(r, result), text(r, actual)];
    if (!tcId || (!said && !message)) continue;
    const status = READ.find(([re]) => re.test(said))?.[1];
    if (!run.tcIds.includes(tcId)) errors.push(`${tcId}는 이 실행에 없습니다.`);
    else if (seen.has(tcId)) errors.push(`${tcId}가 두 번 나옵니다. 하나만 남겨 주세요.`);
    else if (!said) errors.push(`${tcId}: 실제 결과만 있고 결과가 비었습니다. PASS, FAIL, BLOCKED 중에서 고르세요.`);
    else if (!status) errors.push(`${tcId}의 결과 "${said}"을(를) 알 수 없습니다. PASS, FAIL, BLOCKED 중에서 고르세요.`);
    else if (status !== "PASS" && !message) errors.push(`${tcId}: ${status}${status === "FAIL" ? "은" : "는"} 실제로 본 결과를 적어야 합니다.`);
    else {
      const old = run.results.find((x) => x.tcId === tcId);
      if (!old || old.status !== status || (message && old.message !== message) || (text(r, device) && (old.device ?? "") !== text(r, device))) filled.push({ tcId, status, message, device: text(r, device), was: old && { status: old.status, message: old.message } });
    }
    seen.add(tcId);
  }
  return { filled, errors };
}
