// ─────────────────────────────────────────────────────────────
// PM 답변 읽기: 답이 된 것과, 말은 있지만 아직 정해지지 않은 것을 가른다
// ─────────────────────────────────────────────────────────────

/** "네", "넵 확인했습니다", "아니요"처럼 그 말뿐인 답. "예약을 막습니다", "네트워크 오류를 안내한다"는 아니다. */
const YES_ONLY = /^(?:(?:네+|예|넵+|넹|응|ㅇㅇ|ㅇㅋ|맞(?:아요|습니다|음)|그렇(?:습니다|게 해 ?주세요)|확인(?:했습니다|했어요|함|요)?|알겠습니다|좋(?:아요|습니다)|ok|okay|yes)[\s,.!~^ㅎㅋ]*)+$/i;
const NO_ONLY = /^(?:아니[요오]?|아뇨|아닙니다|no)[\s,.!~]*$/i;
const NONE_ONLY = /^(?:해당 ?없음|해당 ?없습니다|없음|없습니다|없어요)[\s,.!~]*$/;
const UNDECIDED = /(미정|TBD|추후(?: ?(?:안내|공유|결정|확정|논의|협의|답|전달|정)|[\s.]*$)|나중에 (?:답|알려|정)|(?:논의|협의|검토|확인|고민) ?중(?=[\s.!~]*$|입니다|이에요|이예요|이라서|이니|이요|이고)|(?:논의|협의|검토|확인|결정) ?(?:예정|필요)(?=[\s.!~]*$|합니다|해요|입니다|이에요)|(?:논의|협의|검토|확인|알아보|물어보)(?:해 ?보)? ?(?:후에?|고|하고) (?:다시 |곧 )?(?:답|알려|말씀|회신|공유)|아직 (?:안 정|못 정|정해지지|결정)|모르겠)/i;

/** "내일까지 알려 드릴게요", "QA에서 정해 주세요". "문자로 알려 드립니다"는 동작을 적은 답이다. */
const LATER = /(?:오늘|내일|모레|이번 ?주|다음 ?주|[월화수목금]요일|회의|\d{1,2}일)[^.]{0,10}(?:알려|답변?|회신|전달|공유|말씀)[^.]{0,4}(?:드릴|드리겠|줄게|할게|하겠|예정)|QA ?(?:팀)?(?:에서|가|쪽에서)[^.]{0,8}(?:정해|판단|결정)/;
/** "기존과 동일": 무엇이 맞는 결과인지 알 수 없다 */
const SAME_AS = /^(?:기존|이전|예전|위|앞)(?:과|와|이랑|랑|처럼|대로)?\s*(?:동일|같|(?:그대로|하)|유지)?[가-힣 ]{0,8}[\s.!~]*$/;

/** "개발팀이랑 얘기해 볼게요", "다음 버전에서 할게요": 지금 무엇이 맞는지는 아직 모른다 */
const TALK = /(?:얘기|이야기|상의|논의|의논|확인|문의|검토|고민)(?:를|을|는)?\s?(?:해 ?볼게|해 ?보겠|해 ?봐야|해 ?보고|좀 해|하고 (?:알려|답|말))/;
const NEXT_TIME = /(?:다음|차기|이후) ?(?:버전|배포|릴리스|릴리즈|분기|스프린트|차수)(?:에서|에|으로|때)?\s*(?:할게|하겠|진행|반영|처리|추가|고려|볼게|넘기|넘길)/;
/** "기획서대로요", "그대로 진행": 기획서에 없어서 물었는데 기획서대로라고 하면 알 수 없다 */
const AS_WRITTEN = /^(?:(?:기획서|문서|적힌|써 ?있는|있는|원래|지금|현재)(?:에 (?:적힌|있는|쓴))?\s?)?(?:그?대로)(?:\s?(?:요|입니다|이에요|예요|해 ?주세요|진행[가-힣 ]{0,6}|가시?죠|갈게요|가요|하면 ?(?:돼요|됩니다)|두세요|유지[가-힣 ]{0,6}))?[\s.!~]*$/;
const ANYTHING = /^(?:상관 ?없|아무거나|아무렇게나|편한 ?대로|알아서|무시해도)[가-힣 ]{0,12}[\s.!~]*$/;
const LINK_ONLY = /^(?:[가-힣 ]{0,8}[:：]?\s*)?https?:\/\/\S+\s*[가-힣 ]{0,12}[\s.!~]*$/;

/** 네/아니요로는 답이 되지 않는 물음 */
const OPEN_QUESTION = /(어떤|어떻게|어느|무엇|무슨|몇|언제|누가|누구|얼마|어디|정의해|정해 주세요|알려 주세요)/;

export const bareAnswer = (answer: string) => YES_ONLY.test(answer.trim()) || NO_ONLY.test(answer.trim()) || NONE_ONLY.test(answer.trim());

/** 답변이 있어도 아직 미해결로 두어야 하는 까닭. 없으면 답이 된 것이다. */
export function answerGap(question: string, answer?: string): string | undefined {
  const a = answer?.trim();
  if (!a) return undefined;
  // 문구나 수치까지 적었으면 "추후 변경될 수 있음" 같은 말이 있어도 답으로 본다
  if (UNDECIDED.test(a) && a.length <= 40 && !/["“”\d]/.test(a)) return "아직 정해지지 않았다는 답변";
  if (LATER.test(a) && a.length <= 40 && !/["“”]/.test(a)) return "나중에 알려 주겠다는 답변";
  if ((TALK.test(a) || NEXT_TIME.test(a)) && a.length <= 40 && !/["“”]/.test(a)) return "아직 정해지지 않았다는 답변";
  if (LINK_ONLY.test(a)) return "링크만 있어 내용을 알 수 없는 답변";
  // "어느 쪽이 맞나요?"에는 "기획서대로요"가 답이다
  if (AS_WRITTEN.test(a) && OPEN_QUESTION.test(question) && !question.startsWith("기획서는 ")) return "기획서에 없어 물은 것이라 알 수 없는 답변";
  if (ANYTHING.test(a) && OPEN_QUESTION.test(question)) return "무엇이 맞는 결과인지 알 수 없는 답변";
  if (SAME_AS.test(a)) return "무엇과 같은지 알 수 없는 답변";
  if ((YES_ONLY.test(a) || NO_ONLY.test(a)) && OPEN_QUESTION.test(question)) return "네/아니요로는 알 수 없는 문의";
  return undefined;
}

export const answerStatus = (question: string, answer?: string): "open" | "answered" => (answer?.trim() && !answerGap(question, answer) ? "answered" : "open");

/** "네, 안내 문구를 띄웁니다" → "안내 문구를 띄웁니다" */
export const withoutYes = (answer: string) => answer.trim().replace(/\.$/, "").replace(/^(?:네|예|넵|아니요?|아뇨|ㅇㅇ|ㅇㅋ)[\s]*[,.!~]\s*(?=.{4,})/, "")
  // "네 막아 주세요"의 대답도 뗀다. "네 명까지 됩니다"의 네는 넷이다
  .replace(/^(?:네|넵|넹|ㅇㅇ|ㅇㅋ)\s+(?!(?:명|개|번|장|시|분|가지|권|대|곳|자리|팀|잔|달|살|건|줄|칸|단계|사람|판|층|배|쪽|마리|벌|켤레|주|해|통)(?:[^가-힣]|까지|부터|이|을|를|은|는|에|만|씩|으로|로|$))(?=.{2,})/, "");

/** "Q-01, Q-03:", "1번 3번은", "1~3번은"처럼 여러 문의에 한꺼번에 단 답의 번호와 그 길이 */
function severalOf(line: string): { nums: number[]; length: number } | undefined {
  const one = "(?:Q\\s*-?\\s*0*\\d{1,3}|0*\\d{1,3})(?!\\d)(?:\\s*번)?";
  const m = line.match(new RegExp("^(" + one + "(?:(?:\\s*(?:,|·|/|&|~|-|와|과|이랑|랑|하고|및)\\s*|\\s+(?=\\d+\\s*번))" + one + ")+)(?:은|는|\\s*[.):\\-–→]+|(?=\\s+(?:둘 다|셋 다|모두|전부|다|같은)\\s))\\s*", "i"));
  if (!m || !/번|Q/i.test(m[1])) return undefined;
  const nums: number[] = [];
  for (const [, to, n] of m[1].replace(/Q\s*-?\s*/gi, "").matchAll(/([~-])?\s*(\d{1,3})/g)) {
    // "1~3번"은 1, 2, 3번이다
    for (let k = to ? nums[nums.length - 1] + 1 : Number(n); k <= Number(n) && nums.length < 100; k++) nums.push(k);
  }
  return { nums, length: m[0].length };
}

/**
 * 메신저로 온 답을 문의별로 나눈다. "Q-01 할인 후 금액이요", "3번: 막아 주세요"처럼 번호로 시작하는 줄을 찾고,
 * 번호 없는 줄은 앞 답에 잇는다. "3번까지 됩니다", "3번 이상이면"은 횟수이지 문의 번호가 아니다. 물음을 그대로 인용한 줄은 답이 아니므로 뺀다.
 */
export function readReply(text: string, questions: { id: string; question: string; basis?: string }[]) {
  const norm = (x: string) => x.replace(/\s+/g, " ").trim();
  const found = new Map<string, string[]>();
  const unknown: string[] = [];
  const rest: string[] = []; // 어느 문의의 답인지 적지 않은 말
  // 문의를 "Q-01"이나 "1번"으로 가리켰으면, 그 아래 "1) … 2) …"는 답 안의 목록이다
  const named = /^[\s>*•]*(?:\[[^\]]*\]\s*){0,2}(?:Q\s*-?\s*\d|\d{1,3}\s*번)/im.test(text);
  let cur: string[] | undefined;
  let also: string[][] = []; // 같은 답을 함께 받는 문의
  let quoted: string | undefined;
  // 한 줄에 이어 쓴 "1번 막아 주세요. 2번은 허용입니다"를 나눈다
  const lines = text.replace(/([.!?요다])[ \t]+(?=(?:Q\s*-?\s*\d{1,3}|\d{1,3}\s*번)(?:은\s|는\s|\s*[:：)]))/gi, "$1\n").split(/\r?\n/);
  for (const raw of lines) {
    // 카카오톡에서 복사하면 "[이름] [오후 3:21] 1번 …", 대화를 내보내면 "2026. 12. 23. 오후 3:21, 이름 : 1번 …"이 된다
    if (/^-{5,}.*-{5,}$/.test(raw.trim())) continue;
    let line = raw.trim().replace(/^\[[^\]]{1,30}\]\s*\[(?:오전|오후)?\s*\d{1,2}:\d{2}(?::\d{2})?\]\s*/, "").replace(/^\d{4}(?:[.년/-]\s*)\d{1,2}(?:[.월/-]\s*)\d{1,2}[.일]?\s*(?:오전|오후)?\s*\d{1,2}:\d{2},\s*[^:]{1,30}?\s:\s/, "").replace(/^[>*•]\s*/, "");
    // "① …", "(1) …"도 번호다
    line = line.replace(/^[①-⑳]\s*/, (c) => `${c.charCodeAt(0) - 0x245f}. `).replace(/^\((\d{1,3})\)\s*/, "$1. ");
    const list = named && !!cur && /^\d{1,3}\s*[.):](?!\d)/.test(line);
    const m = list ? null : line.match(/^(?:Q\s*-?\s*0*(\d{1,3})(?!\d)\s*(?:번)?\s*[.):\-–→]*|0*(\d{1,3})\s*(?:번(?:\s*[.):\-–→]+|은|\s+(?!이상|이하|초과|미만|넘|틀|연속|까지|안에|만))|[.):](?!\d)))\s*/i);
    const several = severalOf(line);
    if (several) {
      const ids = several.nums.map((n) => questions.find((q) => Number(q.id.replace(/\D/g, "")) === n)?.id);
      if (ids.includes(undefined)) unknown.push(norm(line));
      const lists = [...new Set(ids)].filter((x) => x !== undefined).map((id) => { if (!found.has(id)) found.set(id, []); return found.get(id)!; });
      [cur, ...also] = lists;
      quoted = undefined;
      line = line.slice(several.length);
    } else if (m) {
      also = [];
      const id = questions.find((q) => Number(q.id.replace(/\D/g, "")) === Number(m[1] ?? m[2]))?.id;
      if (!id) { unknown.push(norm(line)); cur = undefined; continue; }
      cur = found.get(id) ?? [];
      found.set(id, cur);
      quoted = questions.find((q) => q.id === id)!.question;
      line = line.slice(m[0].length);
    }
    // "Q-04는 …", "Q4에 대한 답: …", "4번 질문은 …"에서 번호에 딸린 말을 뗀다
    if (m || several) line = line.replace(/^(?:에 대한 (?:답변?|내용)(?:은|는)?|(?:질문|문의|항목)(?:은|는|(?=\s*[:：])))\s*[:：]?\s*/, "").replace(/^[은는]\s+/, "");
    // 인사말은 답이 아니고, "나머지는 …"은 앞 문의의 답이 아니다
    if (/^(?:감사합니다|고맙습니다|수고하세요|수고하셨습니다|(?:확인 ?)?부탁 ?드립니다|부탁드려요|이상입니다)[\s.!~^ㅎㅋ]*$/.test(line)) continue;
    if (/^(?:나머지|그 ?외|그 밖)(?: (?:것|건|문의|질문))?(?:들?은|는|에는)?\s/.test(line)) { rest.push(norm(line)); cur = undefined; continue; }
    if (!cur) continue;
    line = norm(line).replace(/^\[먼저\]\s*/, "");
    if (quoted && line.startsWith(norm(quoted))) line = line.slice(norm(quoted).length).trim();
    if (/^기획서:/.test(line)) continue;
    line = line.replace(/^(?:→|->|=>|답변?\s*[:：]|A\s*[:：.])\s*/, "");
    if (line) for (const list of [cur, ...also]) list.push(line);
  }
  // "3번 위와 같아요", "3번 1번과 동일"은 가리킨 답을 그대로 쓴다
  const ids = [...found.keys()];
  ids.forEach((id, i) => {
    const m = found.get(id)!.join(" ").match(/^(?:(위|앞|바로 위)(?: ?(?:답|것|내용))?|(?:Q\s*-?\s*)?0*(\d{1,3})(?:번)?)(?:와|과|이랑|랑|하고)?\s*(?:동일|같)[가-힣]*[\s.!~]*$/i);
    const from = m && (m[1] ? ids[i - 1] : ids.find((x) => Number(x.replace(/\D/g, "")) === Number(m[2])));
    if (from && from !== id) found.set(id, found.get(from)!);
  });
  return { answers: [...found].map(([id, x]) => ({ id, answer: x.join("\n") })).filter((x) => x.answer), unknown, rest };
}
