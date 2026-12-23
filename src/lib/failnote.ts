// ─────────────────────────────────────────────────────────────
// QA가 FAIL에 적은 말을 읽어 결함의 제목을 정한다
// ─────────────────────────────────────────────────────────────

/** 양식의 다른 칸: 실제로 본 것이 아니다 */
const OTHER_FIELD = /^(?:기대(?:한| ?하는)? ?(?:결과|값|동작)?|예상(?: ?결과)?|정상(?: ?동작)?|재현 ?(?:절차|방법|경로|단계|율|빈도)|절차|순서|환경|기기|단말|버전|OS|사전 ?조건|계정|첨부|영상|참고)\s*[:：]/i;
const SEEN_FIELD = /^(?:실제(?: ?(?:결과|값|동작))?|현상|증상|문제)\s*[:：]\s*/;
const STEP = /^(?:\d{1,2}[.)]|[①-⑳])\s*(?=\D)/;

/** 제목에 쓸 한마디. 링크나 "ㅇㅇ"처럼 무엇을 봤는지 알 수 없는 말뿐이면 빈 글 */
export function headline(message: string): string {
  const lines = message.split(/\r?\n/).map((l) => l.trim().replace(/^\[([^\]]{2,8})\]\s*/, "$1: ").replace(/^[-*•]\s+/, "")).filter(Boolean);
  const at = lines.findIndex((l) => SEEN_FIELD.test(l));
  const told = at < 0 ? undefined : lines[at].replace(SEEN_FIELD, "") || lines[at + 1]?.replace(STEP, "");
  // "1. 앱을 켠다 2. 누른다" 아래에 본 것을 적었으면 절차가 아닌 줄을, 절차뿐이면 마지막 줄을 쓴다
  const rest = lines.filter((l) => !OTHER_FIELD.test(l) && !/^https?:\/\/\S+$/.test(l));
  const steps = rest.filter((l) => STEP.test(l)).length > 1;
  const line = told ?? (steps ? rest.find((l) => !STEP.test(l)) ?? rest.at(-1) : rest[0]) ?? "";
  // "2,500원으로 나온다. 다시 들어가면 정상"은 첫 문장이면 된다
  const first = line.replace(STEP, "").split(/(?<=[가-힣][.!?])\s+/)[0].replace(/[.。]$/, "").trim();
  return /[가-힣a-z\d]/i.test(first) ? first : "";
}
