// ─────────────────────────────────────────────────────────────
// PM 답변 읽기: 답이 된 것과, 말은 있지만 아직 정해지지 않은 것을 가른다
// ─────────────────────────────────────────────────────────────

/** "네", "넵 확인했습니다", "아니요"처럼 그 말뿐인 답. "예약을 막습니다", "네트워크 오류를 안내한다"는 아니다. */
const YES_ONLY = /^(?:(?:네+|예|넵+|넹|응|맞(?:아요|습니다|음)|그렇(?:습니다|게 해 ?주세요)|확인(?:했습니다|했어요|함|요)?|알겠습니다|좋(?:아요|습니다)|ok|okay|yes)[\s,.!~^ㅎㅋ]*)+$/i;
const NO_ONLY = /^(?:아니[요오]?|아뇨|아닙니다|no)[\s,.!~]*$/i;
const NONE_ONLY = /^(?:해당 ?없음|해당 ?없습니다|없음|없습니다|없어요)[\s,.!~]*$/;
const UNDECIDED = /(미정|TBD|추후(?: ?(?:안내|공유|결정|확정|논의|협의|답|전달|정)|[\s.]*$)|나중에 (?:답|알려|정)|(?:논의|협의|검토|확인|고민) ?중(?=[\s.!~]*$|입니다|이에요|이예요|이라서|이니|이요|이고)|(?:논의|협의|검토|확인|결정) ?(?:예정|필요)(?=[\s.!~]*$|합니다|해요|입니다|이에요)|(?:논의|협의|검토|확인|알아보|물어보)(?:해 ?보)? ?(?:후에?|고|하고) (?:다시 |곧 )?(?:답|알려|말씀|회신|공유)|아직 (?:안 정|못 정|정해지지|결정)|모르겠)/i;

/** 네/아니요로는 답이 되지 않는 물음 */
const OPEN_QUESTION = /(어떤|어떻게|어느|무엇|무슨|몇|언제|누가|누구|얼마|어디|정의해|정해 주세요|알려 주세요)/;

export const bareAnswer = (answer: string) => YES_ONLY.test(answer.trim()) || NO_ONLY.test(answer.trim()) || NONE_ONLY.test(answer.trim());

/** 답변이 있어도 아직 미해결로 두어야 하는 까닭. 없으면 답이 된 것이다. */
export function answerGap(question: string, answer?: string): string | undefined {
  const a = answer?.trim();
  if (!a) return undefined;
  // 문구나 수치까지 적었으면 "추후 변경될 수 있음" 같은 말이 있어도 답으로 본다
  if (UNDECIDED.test(a) && a.length <= 40 && !/["“”\d]/.test(a)) return "아직 정해지지 않았다는 답변";
  if ((YES_ONLY.test(a) || NO_ONLY.test(a)) && OPEN_QUESTION.test(question)) return "네/아니요로는 알 수 없는 문의";
  return undefined;
}

export const answerStatus = (question: string, answer?: string): "open" | "answered" => (answer?.trim() && !answerGap(question, answer) ? "answered" : "open");

/** "네, 안내 문구를 띄웁니다" → "안내 문구를 띄웁니다" */
export const withoutYes = (answer: string) => answer.trim().replace(/\.$/, "").replace(/^(?:네|예|넵|아니요?|아뇨)[\s]*[,.!~]\s*(?=.{4,})/, "");

/**
 * 메신저로 온 답을 문의별로 나눈다. "Q-01 할인 후 금액이요", "3번: 막아 주세요"처럼 번호로 시작하는 줄을 찾고,
 * 번호 없는 줄은 앞 답에 잇는다. "3번까지 됩니다", "3번 이상이면"은 횟수이지 문의 번호가 아니다. 물음을 그대로 인용한 줄은 답이 아니므로 뺀다.
 */
export function readReply(text: string, questions: { id: string; question: string; basis?: string }[]) {
  const norm = (x: string) => x.replace(/\s+/g, " ").trim();
  const found = new Map<string, string[]>();
  const unknown: string[] = [];
  let cur: string[] | undefined;
  let quoted: string | undefined;
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim().replace(/^[>*•]\s*/, "");
    const m = line.match(/^(?:Q\s*-?\s*0*(\d{1,3})(?!\d)\s*(?:번)?\s*[.):\-–→]*|0*(\d{1,3})\s*(?:번(?:\s*[.):\-–→]+|은|\s+(?!이상|이하|초과|미만|넘|틀|연속|까지|안에|만))|[.):](?!\d)))\s*/i);
    if (m) {
      const id = questions.find((q) => Number(q.id.replace(/\D/g, "")) === Number(m[1] ?? m[2]))?.id;
      if (!id) { unknown.push(norm(line)); cur = undefined; continue; }
      cur = found.get(id) ?? [];
      found.set(id, cur);
      quoted = questions.find((q) => q.id === id)!.question;
      line = line.slice(m[0].length);
    }
    if (!cur) continue;
    line = norm(line).replace(/^\[먼저\]\s*/, "");
    if (quoted && line.startsWith(norm(quoted))) line = line.slice(norm(quoted).length).trim();
    if (/^기획서:/.test(line)) continue;
    line = line.replace(/^(?:→|->|=>|답변?\s*[:：]|A\s*[:：.])\s*/, "");
    if (line) cur.push(line);
  }
  return { answers: [...found].map(([id, x]) => ({ id, answer: x.join("\n") })).filter((x) => x.answer), unknown };
}
