import { boundPoints, extractBounds, rateTable, isFork, isNegative, openLimits, outsideOf, plainNumbers } from "./bounds";
import { answerGap, bareAnswer, withoutYes } from "../answers";
import { parseSpec, plain, policyLines } from "./parse";
import { MASKED, josa, situationsOf, withoutLabel } from "./situations";
import { plainTone } from "./tone";
import type { ResolvedDomain } from "../domains";
import type { Analysis, Budget, MatrixRow, Platform, Question, Requirement, TestCase } from "../types";

// ─────────────────────────────────────────────────────────────
// 규칙 엔진 (API 키 없이 임의의 기획서에 동작)
// 문장 패턴으로 요구사항을 뽑고, 모호한 표현·경계값·예외 누락을 찾아 문의표를 만든다.
// LLM만큼 똑똑하지는 않지만 '항상 같은 결과'를 내는 기준선 역할을 한다.
// ─────────────────────────────────────────────────────────────

const VAGUE = ["너무", "적절히", "적절한", "적당히", "추후", "나중에 정한", "나중에 정할", "나중에 결정", "TBD", "미정", "필요시", "필요 시", "빠르게", "일부", "협의", "검토 예정", "가능하면", "기타"];
// '학생 등'처럼 열거를 흐리는 '등'만 찾는다 ('등록'·'1등'은 제외)
const ETC = /[가-힣A-Za-z)]\s+등(?=[을를이의은는에과]|\s|[,.)]|$)/;
// "서너 개까지", "많이 다르면"처럼 사람마다 다르게 읽는 정도. 맞은 말 그대로 되묻는다
const ROUGH = /(?<![가-힣])(?:(?:한두|두세|두서너|서너|네댓|너댓|대여섯|예닐곱|일고여덟)\s?[가-힣]{1,2}?(?=까지|만|이상|이하|안에|이내|\s)|(?:많이|크게|꽤|조금|심하게)\s(?:다르면|늘면|줄면|오르면|내리면|벗어나면|늦으면|바뀌면))/;
/** 물음의 끝을 앞말에 맞춘다. "돌아오는지에 따라 어떻게 동작하고 …"는 무엇을 답할지 알 수 없다 */
export function asking(ask: string) {
  if (/어떻게 되는지에 따라$/.test(ask)) return ask.replace(/어떻게 되는지에 따라$/, "어떻게 되나요?");
  if (/지에 따라$/.test(ask)) return ask.replace(/에 따라$/, " 정해 주세요.");
  if (/기준에 따라$/.test(ask)) return ask.replace(/기준에 따라$/, "기준은 무엇인가요?");
  if (/방법은$/.test(ask)) return `${ask} 무엇인가요?`;
  if (/때는$/.test(ask) && /(빠지는|끝나는|바뀌는) 때는$/.test(ask)) return `${ask} 언제인가요?`;
  return `${ask} 어떻게 동작하고 어떤 문구를 보여 주나요?`;
}

const ERROR_WORDS = /(실패|오류|에러|불가|만료|잘못|예외|유효하지|없는|미달|비어|누락|잠긴|거부|차단|부족|막힌|막는)/;
const UI_ONLY = /(노출|표시|문구|버튼|화면|레이아웃|색상|아이콘)/;
// "배송비 제외 금액"처럼 규칙에 쓰인 '제외'는 해당하지 않는다
/** "수락, 거절, 미정 중 하나로 답한다"의 미정은 고를 수 있는 답이지 정하지 않은 것이 아니다 */
const noChoice = (text: string) => text.replace(/([가-힣]+\s*[,·/]\s*)미정(?=(?:\s*[,·/]\s*[가-힣]+)*\s*(?:중|가운데|으로 (?:답|표시|나뉘|고)|[을를] (?:고르|선택)))/g, "$1보류 답변");
/** 값이면 "19명으로 수행한다", 한 일이면 "다음과 같이 한다: 앱을 껐다 켬" */
const doing = (v: string) => /(?:요청|호출)$/.test(v) || /(?:[가-힣][을를만]|함께) (?:입력|등록|선택|신청|취소|저장|제출|예약|주문|결제|삭제|확인)$/.test(v) ? `${v}한다` : (/[함됨감봄김짐엶옴남둠켬끔씀음움힘림킴뀜름눔]$/.test(v) && (/[을를에] 그림$/.test(v) || !/(이름|여름|처음|다음|마음|그림|알림)$/.test(v)) ? `다음과 같이 한다: ${v}` : `${v}${ro(v)} 수행한다`);
const OUT_OF_SCOPE = /(별도 진행|별도 과제|범위 외|제외 범위|범위에서 제외|(이번|금번|본 과제|1차).{0,14}제외|차기|추후 진행)/;

export const splitRequirements = (spec: string): string[] => parseSpec(spec).reqs;

/** 첫 절만 제목으로. 숫자 안의 쉼표·소수점(10,000 / 0.1)에서는 자르지 않는다. */
function titleOf(text: string) {
  // "…이면 "문구"를 노출한다"는 문구 앞 조건까지만
  const cond = text.match(/^([^"]{4,}?면)\s*"/)?.[1];
  const t = (cond ? `${cond} 안내 문구` : text).replace(/"/g, "")
    // 쉼표는 절이 끝나는 곳에서만 자른다 ("JPG, PNG, PDF만"처럼 나열한 것은 그대로)
    .split(/(?<=[고며면서나후때]|지만)[,，](?!\d)|\.(?!\d)| 하며| 이며/)[0].trim().replace(/(?<=\d\s?[가-힣]+)(이고|이며)$/, "");
  return t.length > 28 ? t.slice(0, 28) + "…" : t;
}

export function rulesAnalyze(spec: string, policy: string, dom: ResolvedDomain): Omit<Analysis, "createdAt"> {
  const { reqs, open, skipped } = parseSpec(spec);
  const questions: Question[] = [];
  const push = (q: Omit<Question, "id" | "status">) =>
    questions.push({ ...q, id: `Q-${String(questions.length + 1).padStart(2, "0")}`, status: "open" });

  reqs.forEach((r, i) => {
    const ref = `REQ-${String(i + 1).padStart(3, "0")}`;
    const vague = VAGUE.filter((w) => (w === "기타" ? /기타(?!\s*(\(|,|$))/.test(r) : w === "일부" ? /일부(?!터)/.test(r) : noChoice(plainTone(r)).includes(w))); // 선택지로 나열한 '기타'는 모호한 표현이 아니다
    if (ETC.test(r)) vague.push("등");
    const rough = plainTone(r).match(ROUGH)?.[0];
    if (rough) vague.push(rough);
    if (vague.some((w) => ["추후", "나중에 정한", "나중에 정할", "나중에 결정", "TBD", "미정", "협의", "검토 예정"].includes(w))) {
      push({ priority: "P0", category: "정의 누락", reqRef: ref, question: `"${titleOf(r)}"의 미정 부분을 정의해 주세요.`, reason: `'${vague.join("', '")}' 표현이 있어 기대 결과를 확정할 수 없습니다.` });
    } else if (vague.length) {
      push({ priority: "P1", category: "모호한 표현", reqRef: ref, question: `"${titleOf(r)}"에서 '${vague[0]}'의 구체 기준은 무엇인가요?`, reason: "검증 가능한 기준(수치·조건·문구)이 없으면 PASS/FAIL을 판정할 수 없습니다." });
    }
    const bounds = extractBounds(r);
    // 문구까지 정해진 조건은 다시 묻지 않는다
    const askBounds = bounds.length > 0 && !/\d\s*\+/.test(r) && (!/"[^"]+"/.test(r) || !!sideCase(r)) && !hasErrorCode(r);
    // "6개월 미만이면 경고한다": 벗어나면 경고하지 않을 뿐이라 물을 것이 없다
    const limits = openLimits(bounds).filter((b) => !(b.conditional && /(?:면|[은는])\s+[^."]*(?:승인한다|필요하다|무료다|낸다|(?:동의|승인|허락|서명|[가-힣]*료|[가-힣]*비|요금|수수료)[을를] 받는다|않는다|해야 한다|내야 한다|달아야 한다|경고|경보|알림|알린다|알려 준다|멈춘다|정지한다|켠다|끈다|묶는다)[^."]*\.?$/.test(plainTone(r))));
    if (askBounds && !situationsOf(r) && limits.length && !siblingRule(reqs, i) && !(i && siblingRule(reqs, i - 1))) {
      const range = [...new Set(limits.map((b) => b.text))].join(", ");
      const out = [...new Set(limits.map(outsideOf).filter(Boolean))].join(", ");
      push({ priority: dom.risk.test(r) ? "P0" : "P1", category: "경계값", reqRef: ref, question: `"${range}" 조건을 벗어나면(예: ${out}) 어떤 동작을 하고 어떤 문구를 보여 주나요?`, reason: "조건 안의 동작만 있고 벗어났을 때의 동작이 없습니다. 경계는 결함이 가장 많이 나는 구간입니다." });
    }
    // "100개를 넘으면 99+로 표시": 100개일 때 100인지 99+인지 알 수 없다
    const plus = r.match(/(\d[\d,]*)\s*(개|건|명|회|번|통)?(?:[을를이가]?\s*(넘으면|초과하면|초과 시)|\s*(이상이면|이상일 때))[^.]*?(\d[\d,]*)\s*\+/);
    if (plus) {
      const [from, shown] = [plus[1], plus[5]].map((x) => Number(x.replace(/,/g, "")));
      const first = plus[3] ? from + 1 : from;
      if (first !== shown + 1) push({ priority: "P1", category: "경계값", reqRef: ref, question: `${shown + 1}${plus[2] ?? ""}일 때 "${(shown + 1).toLocaleString("ko-KR")}"과 "${plus[5]}+" 가운데 무엇을 보여 주나요?`, reason: `"${plus[5]}+"는 ${shown + 1}부터라는 뜻인데, 기획서의 조건은 ${first}부터라서 서로 맞지 않습니다.` });
    }
    const promise = bounds.find((b) => b.promise);
    if (promise) push({ priority: "P1", category: "정의 누락", reqRef: ref, question: `"${promise.text.replace(/에$/, "")}"를 지키지 못하면 고객에게 무엇을 안내하거나 보상하나요?`, reason: "지키기로 한 기한만 있고, 늦었을 때의 안내·보상·담당자 알림이 없습니다." });
    const ask = situationsOf(r)?.ask;
    if (ask && !/"/.test(r) && !(rateTable(r) && siblingRule(reqs, i))) push({ priority: dom.risk.test(r) ? "P0" : "P1", category: "경계값", reqRef: ref, question: asking(ask), reason: /(기준일|날짜|지나|전날|다음 날|기한)/.test(ask) ? "기준일 안의 동작만 있고 벗어났을 때의 동작이 없습니다." : "기획서에 이 경우의 동작이 없습니다." });
    // "131m마다 100원씩": 단위를 다 채우지 못했을 때
    const per = r.match(/(\d[\d,.]*\s*(?:km|m|kg|g|분|초|시간|일|MB|GB|kWh))\s*(?:마다|당)\s*([\d,]+\s*원)/);
    if (per) push({ priority: dom.risk.test(r) ? "P0" : "P1", category: "경계값", reqRef: ref, question: `${josa(per[1], /[A-Za-z]$/.test(per[1]) ? "를" : "을", "를")} 다 채우지 못했을 때도 ${per[2]}을 더하나요?`, reason: "올림인지 버림인지에 따라 금액이 달라지는데 기획서에 없습니다." });
    if (/(입력|선택|업로드|적용|(?<!주민 ?|함께 |우선 )등록(?!번호))/.test(r) && !/만 (?:입력|선택)하면\s*"/.test(r) && !ERROR_WORDS.test(r) && !askBounds && !hasErrorCode(r) && !isEndpoint(r)) {
      push({ priority: "P2", category: "예외 처리", reqRef: ref, question: `"${titleOf(r)}" 실패 시(잘못된 값, 네트워크 오류 등) 보여 줄 동작과 문구는 무엇인가요?`, reason: "정상 흐름만 정의되어 있습니다." });
    }
  });

  for (const o of open)
    push({ priority: "P1", category: "정의 누락", question: /\?$/.test(o) ? o : `"${o}" — 어떻게 정해졌나요?`, reason: "기획서에 결론 없이 남아 있는 항목입니다. 답변하면 요구사항으로 추가됩니다." });

  if (!ERROR_WORDS.test(spec)) {
    push({ priority: "P0", category: "예외 처리", question: "기획서 전체에 실패·오류 상황 정의가 없습니다. 주요 예외 케이스와 안내 문구를 정의해 주세요.", reason: "예외 정의가 없으면 TC가 해피패스로 편중됩니다." });
  }

  const { conflicts, gaps } = comparePolicy(reqs, policy);
  for (const c of conflicts)
    push({ priority: "P0", category: "정책 충돌", reqRef: `REQ-${String(c.req + 1).padStart(3, "0")}`, question: `기획서는 "${c.spec}", 정책은 "${c.policy}"입니다. 어느 쪽이 맞나요?`, reason: `정책 원문: ${c.line}` });

  // 분야별 점검표: 그 분야에서 기획서가 자주 빠뜨리는 것
  const asked = new Set<string>();
  for (const c of dom.checks) {
    if (!c.when.test(spec) || c.missing.test(spec)) continue;
    // 팀 정책에 이미 답이 있으면 규칙을 다시 묻지 않고 그 정책을 적용할지만 확인한다
    const line = policyLines(policy).find((l) => c.when.test(l) && c.missing.test(l));
    if (!line) push({ priority: c.priority, category: c.category, question: c.question, reason: `${c.reason} (${dom.label} 점검표)` });
    else if (!asked.has(line)) push({ priority: c.priority, category: "정책 갭", question: `${line}${APPLIES}`, reason: `기획서에는 없지만 팀 정책에 있는 규칙입니다. ${c.reason}` });
    if (line) asked.add(line);
  }

  // 기획서와 주제가 겹치는 정책부터 묻고, 주제가 다른 정책은 갭 목록에만 남긴다
  const policyGaps = gaps.map((g) => `기획서에 반영되지 않은 정책: ${g.line}`);
  for (const g of gaps.filter((x) => x.related && !asked.has(x.line)).slice(0, 8))
    push({ priority: "P1", category: "정책 갭", question: `${g.line}${APPLIES}`, reason: "도메인 정책과 기획서 대조 결과 누락 가능성이 있습니다. '네'라고 답하면 요구사항으로 추가됩니다." });

  const order = { P0: 0, P1: 1, P2: 2 };
  questions.sort((a, b) => order[a.priority] - order[b.priority]);
  questions.forEach((q, i) => (q.id = `Q-${String(i + 1).padStart(2, "0")}`));

  return {
    engine: "rules",
    summary: `기획서에서 요구사항 후보 ${reqs.length}개를 추출했습니다. ${dom.label} 기준으로 ${reqs.filter((r) => dom.risk.test(r)).length}개를 고위험(R1)으로 분류했습니다.${skipped.length ? ` 설명으로 보고 읽지 않은 줄이 ${skipped.length}개 있습니다.` : ""} (규칙 엔진 결과 — Claude 엔진을 쓰면 문맥을 이해한 분석이 나옵니다)`,
    keyRequirements: reqs.slice(0, 8).map(titleOf),
    policyGaps,
    questions,
  };
}

const APPLIES = " — 이 정책이 본 기능에도 적용되나요?";

/** 무엇에 관한 규칙인지 나타내는 낱말. 조사와, 어느 규칙에나 나오는 말은 뺀다. */
const COMMON = /^(최대|최소|이상|이하|이내|초과|미만|하루|매일|매월|동안|까지|부터|가능|허용|제한|경우|모든|반드시|입력|사용|이용|한다|된다|있다|없다|있는|없는|수|할|해야|이어야|여야|다|만|안에|전|후)$/;
const topics = (text: string) =>
  new Set((text.replace(/^\[[^\]]*\]/, "").replace(/\d[\d,.]*\s*[가-힣A-Za-z%℃]*/g, " ").match(/[가-힣A-Za-z]{2,}/g) ?? [])
    .map((w) => w.replace(/(으로는|에서는|에게는|에는|으로|에서|에게|까지|부터|이나|은|는|이|가|을|를|의|에|로|와|과|도|만)$/, ""))
    .map((w) => (w.length > 2 ? w.replace(/(합니다|됩니다|한다|된다|하다|하면|되면|하는|되는|하고|한|된|할|될)$/, "") : w)).filter((w) => w.length > 1 && !COMMON.test(w)));

/** "발급 수수료는 1,000원이다" / "수수료는 무료이다" */
function priceOf(text: string) {
  if (extractBounds(text).length) return undefined;
  const name = text.match(/([가-힣]*(?:수수료|배송비|이용료|가입비|연회비|참가비|요금|위약금))[은는이가]?\s/)?.[1].match(/수수료|배송비|이용료|가입비|연회비|참가비|요금|위약금/)?.[0];
  const free = text.match(/무료|면제/)?.[0];
  const value = free ?? text.match(/\d[\d,]*\s*[천만]?\s*원/)?.[0];
  return name && value ? { name, value, free: !!free } : undefined;
}

/** "책은 10% 할인하고 5% 적립한다" → 할인 10%, 적립 5% / "포장은 한 권에 1,000원이다" → 값 1,000원. 범위가 아니라 딱 정한 값이다 */
function setValues(text: string) {
  const body = text.replace(/^\[[^\]]*\]\s*/, "");
  const about = body.match(/^([가-힣A-Za-z ]+?)[은는]\s/)?.[1].replace(/\s/g, "");
  if (!about || extractBounds(body).length) return undefined;
  const found = [...body.matchAll(/(\d+(?:\.\d+)?)\s*%[를을]?\s*(할인|적립|환불|돌려|차감|공제|인상)/g)].map((m) => ({ name: m[2], value: `${m[1]}%` }));
  const won = body.match(/\d[\d,]*\s*[천만]?\s*원/g) ?? [];
  if (won.length === 1) found.push({ name: "값", value: won[0] });
  // "제주에서 5,000원"처럼 조건이 붙었으면 그 조건까지 같아야 견준다. "한 권에"는 조건이 아니다
  const when = [...topics(body.slice(body.search(/[은는]\s/) + 1).replace(/(?:한|1) ?[가-힣]{1,2}(?:에|당)/g, " "))].filter((w) => !/^(할인|적립|환불|돌려|차감|공제|인상|원이|받|낸)/.test(w));
  return found.length && new Set(found.map((x) => x.name)).size === found.length ? { about, found, when } : undefined;
}

/** "다른 사람의 자원을 조회하면 404": 어떤 때에 어떤 오류 코드를 주는가. 원인이나 코드가 여럿이면 견주지 않는다 */
function codeOf(text: string) {
  const found = text.split(/(?<=다)\.\s*/).filter((s) => /(?<!\d)4\d\d(?![\d,.]*\s*(?:원|명|개|건|회|번|%))/.test(s));
  const codes = found[0]?.match(/(?<!\d)4\d\d(?!\d)/g) ?? [];
  if (found.length !== 1 || codes.length !== 1 || !/반환|응답|코드|HTTP|준다|돌려/i.test(found[0])) return undefined;
  const cause = Object.entries({ "권한이 없거나 다른 사람의 것이면": /다른 (?:사람|사용자|회원|계정)의|남의|권한[이]? ?없/, "인증되지 않았으면": /토큰|인증|로그인하지/, "이미 있으면": /이미|중복/, "대상이 없으면": /없는|존재하지 않는/ }).find(([, re]) => re.test(found[0]))?.[0];
  return cause ? { cause, code: codes[0] } : undefined;
}

/** "분당 60회를 초과하면 429", "분당 요청 한도는 100회" */
function callRate(text: string) {
  const m = /429|(?:요청|호출) ?(?:한도|수|횟수|제한)/.test(text) && text.match(/(초당|분당|시간당|하루|일일)[^\d.]{0,14}(\d[\d,]*)\s*(?:회|건|번)/);
  return m ? { per: m[1] === "일일" ? "하루" : m[1], n: `${m[2]}회` } : undefined;
}
/** "limit은 최대 100", "목록은 한 번에 최대 50건" */
function pageMax(text: string) {
  const m = text.match(/^(?:limit|page_?size|per_page|size)[은는이가]?\s[^.]*?최대 (\d[\d,]*)/i) ?? (/목록|페이지/.test(text) ? text.match(/(?:한 번에|한 페이지에?|페이지당) 최대 (\d[\d,]*)\s*(?:건|개)/) : null);
  return m ? { per: "목록 한 번에", n: `${m[1]}건` } : undefined;
}

/** 문의에 풀어 쓴 값("분당 최대 60회")은 기획서에 그대로 있지 않으므로 숫자만 바꾼다. "최대 100이며 넘으면 100으로"처럼 되풀이한 것도 함께 바꾼다 */
function renumber(text: string, from: string, to: string) {
  const [a, b] = [from, to].map((x) => x.match(/\d[\d,]*/g) ?? []);
  return a.length === 1 && b.length === 1 ? text.replace(new RegExp(`(?<![\\d,.])${a[0]}(?![\\d]|[.,]\\d)(을(?= )|를(?= )|으로(?= )|로(?= ))?`, "g"), (_, end?: string) => b[0] + (!end ? "" : /[을를]/.test(end) ? (/[013678]$/.test(b[0]) ? "을" : "를") : /[036]$/.test(b[0]) ? "으로" : "로")) : text;
}

/** "2번"과 "1회", "2년"과 "24개월", "1일"과 "24시간"을 같은 잣대로 견준다 */
const SCALES: Record<string, [string, number]> = { 번: ["회", 1], 인: ["명", 1], 사람: ["명", 1], 년: ["개월", 12], 시간: ["분", 60], 일: ["분", 1440], 주: ["분", 10080] };
const sameScale = <T extends { value: number; unit: string }>(b: T): T => {
  const [unit, rest] = [b.unit.replace(/\s*전$/, ""), /\s*전$/.test(b.unit) ? " 전" : ""];
  const to = SCALES[unit];
  return to ? { ...b, value: b.value * to[1], unit: to[0] + rest } : b;
};
/** 횟수를 세는 기간: "하루 3회"와 "한 달 3회"는 다른 규칙이다 */
const periodOf = (text: string) =>
  /하루|매일|일일|1일에/.test(text) ? "일" : /일주일|한 주|매주|1주에|주 \d/.test(text) ? "주" : /한 달|매월|매달|월 \d|1개월에/.test(text) ? "월" : /1년에|한 해|매년|연간|연 \d/.test(text) ? "년" : undefined;

/** 정책과 기획서를 견준다. 같은 주제에 값이나 허용 여부가 다르면 충돌, 기획서에 없으면 갭. */
function comparePolicy(reqs: string[], policy: string) {
  const conflicts: { req: number; spec: string; policy: string; line: string }[] = [];
  const gaps: { line: string; related: boolean }[] = [];
  const spec = reqs.join("\n");
  const all = reqs.map((r) => ({ words: topics(r), bounds: extractBounds(r).map(sameScale) }));
  for (const line of policyLines(policy)) {
    const words = topics(line);
    const bounds = extractBounds(line).map(sameScale);
    const whole = (x: string) => x.replace(/^\[[^\]]*\]\s*/, "").replace(/"/g, "").replace(/\.$/, "");
    const alike = (x: Set<string>) => (2 * [...words].filter((w) => x.has(w)).length) / (words.size + x.size || 1);
    let clash = false;
    const code = codeOf(line);
    const [rate, page] = [callRate(line), pageMax(line)];
    // 정책의 주제가 요구사항에 모두 들어 있으면, 요구사항에 다른 내용이 더 있어도 같은 규칙이다
    const within = (x: Set<string>) => words.size > 1 && [...words].every((w) => x.has(w));
    const fee = priceOf(line);
    const set = setValues(line);
    all.forEach((r, i) => {
      const mineCode = code && codeOf(reqs[i]);
      if (mineCode && mineCode.cause === code.cause) {
        clash = true;
        if (mineCode.code !== code.code) conflicts.push({ req: i, spec: `${code.cause} ${mineCode.code}`, policy: `${code.cause} ${code.code}`, line });
        return;
      }
      // 요청 한도와 한 페이지의 최대 건수는 쓰는 낱말이 서로 달라도 같은 규칙이다
      for (const [a, b] of [[rate, rate && callRate(reqs[i])], [page, page && pageMax(reqs[i])]]) {
        if (!a || !b || a.per !== b.per) continue;
        clash = true;
        if (a.n !== b.n) conflicts.push({ req: i, spec: `${b.per} 최대 ${b.n}`, policy: `${a.per} 최대 ${a.n}`, line });
      }
      if (clash && (rate || page)) return;
      const same = alike(r.words);
      const price = fee && priceOf(reqs[i]);
      if (price && price.name === fee.name && price.free !== fee.free) {
        conflicts.push({ req: i, spec: price.value, policy: fee.value, line });
        clash = true;
        return;
      }
      const mySet = set && setValues(reqs[i]);
      if (mySet && mySet.about === set.about && set.when.every((w) => r.words.has(w)) && mySet.when.every((w) => words.has(w))) {
        for (const x of set.found) {
          const y = mySet.found.find((o) => o.name === x.name);
          if (!y) continue;
          clash = true;
          if (y.value.replace(/[\s,]/g, "") !== x.value.replace(/[\s,]/g, "")) conflicts.push({ req: i, spec: x.name === "값" ? y.value : `${y.value} ${y.name}`, policy: x.name === "값" ? x.value : `${x.value} ${x.name}`, line });
        }
        if (clash) return;
      }
      if (same < 0.7 && !within(r.words)) return;
      const [mine, theirs] = [periodOf(reqs[i]), periodOf(line)];
      if (mine && theirs && mine !== theirs && bounds.some((p) => p.unit === "회" || p.unit === "건") && r.bounds.some((x) => bounds.some((p) => p.unit === x.unit && p.kind === x.kind))) {
        conflicts.push({ req: i, spec: whole(reqs[i]), policy: whole(line), line });
        clash = true;
        return;
      }
      // 한쪽에 같은 방향의 값이 여럿이면(등급표 등) 무엇끼리 견줄지 알 수 없으므로 넘어간다
      const only = (list: typeof bounds, b: (typeof bounds)[number]) => list.filter((x) => x.kind === b.kind && x.unit === b.unit).length === 1;
      for (const p of bounds) {
        const s = r.bounds.find((x) => x.kind === p.kind && x.unit === p.unit);
        if (!s || !only(bounds, p) || !only(r.bounds, s) || (s.value === p.value && s.inclusive === p.inclusive)) continue;
        conflicts.push({ req: i, spec: s.text, policy: p.text, line });
        clash = true;
      }
      const [can, cannot] = [/수 있(다|습니다|음)/, /수 없(다|습니다|음)|금지|불가/];
      if (same >= 0.8 && !bounds.length && ((can.test(reqs[i]) && cannot.test(line)) || (cannot.test(reqs[i]) && can.test(line)))) {
        conflicts.push({ req: i, spec: whole(reqs[i]), policy: whole(line), line });
        clash = true;
      }
    });
    if (clash) continue;
    const keys = line.replace(/^\[[^\]]*\]/, "").match(/[가-힣A-Za-z]{2,}/g) ?? [];
    const hit = keys.filter((k) => spec.includes(k)).length;
    // 낱말은 겹쳐도 정책의 기준 값이 기획서에 없으면 반영되지 않은 것이다
    const missingValue = bounds.length > 0 && !bounds.some((p) => all.some((r) => r.bounds.some((x) => x.unit === p.unit && x.value === p.value)));
    // "2,000원", "15%"처럼 정한 값이 기획서 어디에도 없을 때도 마찬가지다
    const values = line.match(/\d[\d,.]*\s*(?:%|[천만]?\s*원)/g) ?? [];
    const flat = (x: string) => x.replace(/[\s,]/g, "");
    const newValue = values.some((v) => !flat(spec).includes(flat(v)));
    if (keys.length && (hit / keys.length < 0.5 || missingValue || newValue)) gaps.push({ line, related: [...words].some((w) => spec.includes(w)) });
  }
  return { conflicts, gaps };
}

/** 바로 다음 요구사항이 한도를 넘었을 때의 동작이면 그 동작 ("최대 500자" 다음의 "500자를 넘으면 입력이 막힌다" → "입력이 막힌다") */
function siblingRule(reqs: string[], i: number) {
  // 취소 수수료표에 당일이 없고, "공연 당일에는 취소할 수 없다"가 따로 있을 때
  const table = rateTable(reqs[i]);
  if (table) return table.gaps.length === 1 && table.gaps[0][0] === 0 ? reqs.find((r, j) => j !== i && /당일/.test(r))?.replace(/\.$/, "") : undefined;
  const next = reqs[i + 1] ?? "";
  const limits = openLimits(extractBounds(reqs[i]));
  // "만 15세 이상만 예약할 수 있다" 다음의 "보호자가 함께 오면 만 12세부터 가능하다": 더 어려도 되는 때다
  const [age, less] = [reqs[i].match(/(\d+)세 이상(?:만|이어야)/), next.match(/^(?:보호자|부모|어른|성인)[이가]? ?(?:와|과)? ?(?:함께|같이|동반).{0,10}?(\d+)세(?:부터| 이상| 이상도|도)/)];
  if (age && less && Number(less[1]) < Number(age[1])) return next.replace(/\.$/, "");
  const over = extractBounds(next).find((b) => b.conditional && limits.some((l) => isFork(b, l) || isFork(l, b)));
  if (over === undefined && limits.length) {
    // "출발 4시간 전까지 온라인으로 살 수 있다" 다음의 "이후에는 카운터에서만 구매 가능"
    if (/^(이후에는|이후엔|그 ?이후|그 ?뒤|그 외|나머지)/.test(next)) return next.replace(/\.$/, "");
    // "7일 전까지 취소하면 위약금이 없다" 다음의 "6일 전부터 2일 전까지는 …"
    const [end, then] = [reqs[i].match(/(\d+)일 전까지/), next.match(/^(?:[가-힣]+ )?(\d+)일 전부터/)];
    if (end && then && Number(end[1]) === Number(then[1]) + 1) return next.replace(/\.$/, "");
    // 환불표처럼 "24시간 전까지: 전액" 다음 줄이 "4시간 전까지: 50%"이면 다음 구간으로 넘어간다
    const [a, b] = [reqs[i], next].map((x) => x.match(/^(.*?)(\d+)\s*(시간|일|주|개월)\s*전까지\s*[:：]/));
    if (a && b && a[1] === b[1] && a[3] === b[3] && Number(a[2]) > Number(b[2])) return next.replace(/\.$/, "");
  }
  return over ? next.replace(/^.*?(?:으면|이면|하면|되면)\s*,?\s*/, "").replace(/\.$/, "") : undefined;
}

function riskOf(text: string, dom: ResolvedDomain): Requirement["risk"] {
  if (dom.risk.test(text) || isRestricted(text)) return "R1";
  if (extractBounds(text).length || /(필수|제한|1장|1회|중복)/.test(text) || (PERSONAL.test(text) && isAfter(text))) return "R2";
  if (PERSONAL.test(text) && MASKED.test(text)) return "R2";
  if (UI_ONLY.test(text) && !/(입력|적용|저장|삭제|(?<!주민 ?)등록(?!번호))/.test(text)) return "R4";
  if (PERSONAL.test(text)) return "R2";
  return "R3";
}

/** "…할 수 없다"처럼 막혀 있어야 하는 동작. 시도해 보고 막히는지 확인한다. */
const isForbidden = (text: string) => !/면\s.*(?:복구|복원|되돌|되살)[^.]*(?:수 없|불가)/.test(text) && /(수 없(다|습니다|음|으며|고)|불가(하다|능하다|합니다)?\.?$|금지|면 안 (?:된다|됩니다|돼요|됨))/.test(text) && !/"/.test(text) && !extractBounds(text).length;

/** "의사만 볼 수 있다", "여성 환자에게만 표시"처럼 대상이 정해진 동작. 대상이 아닌 사람으로도 확인한다. */
const isRestricted = (text: string) => /[가-힣](?:사|자|원|장|인|님|생|모)만 (?:고칠|바꿀|지울|올릴|등록할|작성할) 수/.test(text) && !/(글자|숫자|문자|사진)만/.test(text) || /에게만|(?:회원|사용자|이용자|고객|관리자|작성자|구매자|판매자|보호자|직원|학생|환자|본인|멤버|등급|가입자|대상자)만 [^.]{0,12}?(?:선택|예매|예약|구매|주문|사용|발급|다운로드|입장|쓸|받을)|[가-힣]만 (볼|보이|조회|열람|접근|이용|수정|삭제|승인|신청|청구|양도|해지|참여|가입)/.test(text) && !extractBounds(text).length;

/** 비워 두어도 되는 입력 */
const OPTIONAL = /(선택 ?(입력|사항|항목)|\(선택\)|비워 ?둘 수|생략할 수|생략 가능)/;

/** "400과 INVALID_PARAMETER 코드를 반환한다"처럼 오류 응답이 정해진 문장 */
const hasErrorCode = (text: string) => /(?<![\d,.])[45]\d\d(?![\d,.]|\s*(원|개|자|명|건|회|번|점|ms|MB|KB|GB|px|m|g|kg|L))/.test(text) && /(반환|응답|코드|에러|오류|상태)/.test(text);
const isEndpoint = (text: string) => /^(GET|POST|PUT|PATCH|DELETE) \//.test(text);
/** 화면이 아니라 응답 내용을 정한 문장. 따옴표 안은 노출 문구가 아니라 응답 값이다. */
const isResponse = (text: string) => hasErrorCode(text) || (/(코드|반환|응답)/.test(text) && !/(문구|안내|팝업|메시지를 (보여|띄|노출))/.test(text));
/** 다른 플랫폼과 함께 만들 때 API에서만 확인할 요구사항 */
const isApiOnly = (text: string) => isEndpoint(text) || hasErrorCode(text) || /(응답 시간|분당|초당|엔드포인트|헤더|토큰)/.test(text);
const ENUM = /중 (하나|한 가지)|중에서 (하나|선택)/;
/** "필수 필드가 없으면 400을 반환한다" → "필수 필드가 없으면" */
const conditionOf = (text: string) => text.match(/^[^"]{3,50}?(?:면|때|경우)(?=[\s,])/)?.[0];

const isErrorCase = (text: string) => (hasErrorCode(text) && !!conditionOf(text) && !extractBounds(text).length) || ERROR_WORDS.test(text) && (/"[^"]+"/.test(text) || /(문구|안내|오류|에러)/.test(text)) && !extractBounds(text).length;

/** "위치 권한": 관리자·사용자 역할이 아니라 기기가 묻는 권한 */
const DEVICE_PERMIT = /(위치|카메라|알림|푸시|마이크|사진|갤러리|저장 ?공간|연락처|블루투스|추적)(?: ?(?:접근|사용))? ?권한/;

/** "조리가 시작되면 취소할 수 없다" → "조리가 시작되면"에 해당하는 상태, "품절된 메뉴는 담을 수 없다" → 품절된 메뉴 */
const bannedState = (said: string) => {
  const text = withoutLabel(said);
  // "판매자는 자신의 상품에 입찰할 수 없다"
  const own = text.match(/^([가-힣]{2,8})[은는]\s+(?:자신|본인|자기)(?:의|이 [가-힣]+)\s+([가-힣 ]{1,12}?)(?:에게?|을|를|은|는)\s/);
  if (own) return `${own[1]} 계정과 그 사람의 ${own[2]}`;
  // "본인이 올린 문서는 본인이 승인할 수 없다"
  const mine = text.match(/^(?:본인|자신|자기)[이가] ([가-힣]+) ([가-힣]+)[은는을를] (?:본인|자신|스스로)/);
  if (mine) return `${mine[2]} 하나와, 그 ${mine[2]}${(mine[2].charCodeAt(mine[2].length - 1) - 0xac00) % 28 ? "을" : "를"} ${mine[1]} 계정`;
  const when = text.match(/^([^.,"]{3,30}?(?:면|때는?|후에는|뒤에는))\s/)?.[1];
  return when ? `"${when}"에 해당하는 상태` : text.match(/^([가-힣 ]{1,15}[된한인] [가-힣]{1,8})[은는]\s/)?.[1];
};

/** "한 가게만 담을 수 있으며, 다른 가게 메뉴를 담으면 비울지 묻는다" → 다른 가게 메뉴를 담으면 */
const whenOf = (text: string) => withoutLabel(text).match(/(?:^|(?:고|며|만),?\s|[.,]\s)([^".,]{3,40}?[가-힣](?:면|때|경우))(?:에는|에|는|,)?\s/)?.[1];

/** "연속 2회까지만 할 수 있다" */
const RUN_CAP = /연속(?:으로)?\s*(?:최대\s*)?(\d+)\s*(회|번)\s*까지/;

/** "만 16세 이상이고 면허를 등록한 사람만": 나이는 맞지만 다른 조건이 모자란 사람 */
const alsoOf = (text: string) => {
  const m = text.match(/((?:만\s*)?\d+\s*\S+\s*(?:이상|이하|미만))이고,?\s+([가-힣]+[을를이가])\s*([가-힣]+)한 (사람|회원|고객|사용자|이용자)만/);
  return m && { data: `${m[1]}이지만 ${m[2]} ${m[3]}하지 않은 ${m[4]}` };
};

/** "60초 동안 화면을 만지지 않으면": 조작하면 시간을 처음부터 다시 세야 한다 */
const idleOf = (text: string) => {
  const m = text.match(/(\d+)\s*(초|분)\s*(?:동안|간|이상)\s[^.,"]{0,12}(?:만지|조작|입력|움직|움직임|사용|활동|터치|답|응답|반응)[가-힣]*\s?(?:않으면|없으면|안 하면)/);
  if (!m || Number(m[1]) < 2) return undefined;
  const reply = /(답|응답|반응)/.test(m[0]);
  return { at: `${m[1]}${m[2]}${m[2] === "분" ? "이" : "가"}`, before: `${Number(m[1]) - 1}${m[2]}`, act: reply ? "답" : "조작" };
};

/** 요구사항 내용에 맞는 예외 상황 하나를 고른다 */
function exceptionOf(text: string, platform: Platform): { name: string; data: string; step: string; expected: string } {
  const fail = FAILS[platform];
  if (isEndpoint(text)) return /^(POST|PUT|PATCH)/.test(text)
    ? { name: "필수 값 누락", data: "필수 값을 하나씩 뺀 요청, 형식이 다른 값", step: "필수 값을 빼거나 형식이 다른 값으로 호출한다", expected: `데이터가 바뀌지 않고 ${FAILS.API}` }
    : { name: "없는 대상", data: "존재하지 않는 ID, 다른 사용자의 ID", step: "없는 대상이나 권한이 없는 대상을 호출한다", expected: "404 또는 403을 응답하고 다른 사용자의 데이터가 나오지 않는다" };
  if (isForbidden(text)) return { name: "금지된 동작 시도", data: bannedState(text) ?? "금지 조건을 갖춘 계정·데이터", step: "막혀 있어야 하는 동작을 화면과 URL·API로 시도한다", expected: `동작이 막히고 데이터가 바뀌지 않는다: ${text.replace(/\.$/, "")}` };
  if (/^(확률|반복)/.test(measureOf(text)?.name ?? "")) return { name: "결과가 나오는 도중 중단", data: "결과가 나오기 직전에 종료하거나 연결을 끊은 상태", step: "결과가 나오기 직전에 종료하고 다시 접속한다", expected: "사용한 재화와 받은 결과가 짝이 맞는다. 재화만 줄거나 결과만 남지 않고, 결과가 다시 뽑히지도 않는다" };
  if (aheadOf(text)) return { name: "보낼 이유가 없어진 대상", data: "보낼 시점 전에 취소·해지·변경한 대상", step: "예정된 시점 전에 취소하거나 날짜를 바꾼다", expected: "취소한 대상에게는 가지 않고, 날짜를 바꾼 대상에게는 새 날짜에 맞춰 한 번만 간다" };
  const also = alsoOf(text);
  if (also) return { name: "다른 조건이 모자람", data: also.data, step: "숫자 조건만 맞추고 나머지 조건은 갖추지 않은 채 시도한다", expected: `허용되지 않고 ${fail}. 무엇이 모자란지 알 수 있다` };
  const run = text.match(RUN_CAP);
  if (run) return { name: "중간에 끊고 다시", data: `${run[1]}${run[2]} 연속으로 한 뒤 한 번 쉬고 다시 ${run[1]}${run[2]}`, step: `한도까지 연속으로 하고, 한 번은 하지 않은 다음 다시 해 본다`, expected: `세던 횟수가 처음부터 다시 시작되어 다시 ${run[1]}${run[2]}까지 된다. 규칙: ${text.replace(/\.$/, "")}` };
  const idle = idleOf(text);
  if (idle) return { name: `끝나기 직전에 다시 ${idle.act}`, data: `${idle.before}째에 한 번 ${idle.act}`, step: `${idle.before} 동안 두었다가 한 번 ${idle.act}하고, 다시 ${idle.before} 동안 둔다`, expected: `아무 일도 일어나지 않는다. 마지막 ${idle.act}부터 ${idle.at} 지나야 일어난다: ${text.replace(/\.$/, "")}` };
  const flow = flowOf(text);
  if (flow) return { name: "순서를 건너뛰거나 되돌리기", data: `"${flow[0]}"에서 바로 "${flow[2]}", "${flow.at(-1)}"에서 다시 "${flow[0]}"`, step: "중간 단계를 건너뛰거나 끝난 뒤 앞 단계로 되돌린다. 화면과 API 모두에서 시도한다", expected: `바뀌지 않고 원래 상태를 유지한다. 규칙: ${text.replace(/\.$/, "")}` };
  if (ONCE.test(text)) return { name: "두 번째 시도", data: "이미 한 번 완료한 계정", step: "완료한 뒤 같은 동작을 다시 한다. 다른 기기와 재설치 후에도 해 본다", expected: `두 번째는 처리되지 않고 ${fail}` };
  if (STREAK.test(text)) return { name: "중간에 끊김", data: "하루를 빠뜨린 기록", step: "중간에 하루를 건너뛰고 이어서 진행한다", expected: `연속 기록이 끊겨 조건에 해당하지 않는다. 규칙: ${text.replace(/\.$/, "")}` };
  const plan = planB(text);
  if (plan) return { name: "앞 단계 실패", data: "앞 단계가 실패하도록 만든 상태", step: "앞 단계를 일부러 실패하게 만든다", expected: `${plan}. 앞 단계가 성공했을 때는 일어나지 않는다` };
  if (CONTEND.test(text)) return { name: "두 사람이 동시에", data: "두 계정이 같은 대상을 같은 순간에 고른 상태", step: "두 기기에서 같은 대상을 동시에 고른다. 한쪽이 취소하거나 시간이 지난 뒤에도 해 본다", expected: `한 사람만 성공하고 다른 사람에게는 ${fail}. 풀린 뒤에는 다른 사람이 고를 수 있다` };
  if (RETRY.test(text)) return { name: "다시 해도 실패", data: "계속 실패하도록 만든 상태", step: "첫 시도와 다시 하는 시도가 모두 실패하게 만든다", expected: "정해진 횟수만 다시 하고 멈춘다. 중복으로 처리되지 않고, 끝내 실패한 것을 사용자가 알 수 있다" };
  const banned = text.match(/(이모지|특수 ?문자|공백|띄어쓰기|한글|영문|숫자)[은는을를이가]?\s[^.,]*(?:수 없|불가|않는|금지)/)?.[1];
  if (banned) return { name: "쓸 수 없는 글자", data: `${banned} 포함 값`, step: `${banned} 포함 값을 직접 입력하고, 붙여넣기로도 넣는다`, expected: `입력되지 않거나 저장되지 않고 ${fail}` };
  if (/(업로드|첨부|파일)/.test(text)) return { name: "허용하지 않는 파일", data: "확장자가 다른 파일, 0바이트 파일", step: "허용하지 않는 파일을 올린다", expected: `파일이 등록되지 않고 ${fail}` };
  if (isRestricted(text)) return { name: "대상이 아닌 사용자", data: "대상 조건에 맞지 않는 계정", step: "대상이 아닌 계정으로 화면과 URL을 연다", expected: `보이거나 실행되지 않는다. 규칙: ${text.replace(/\.$/, "")}` };
  if (isAfter(text)) return { name: "조건을 갖추기 전", data: `${text.match(/((?:[가-힣]+[이가을를] )?[가-힣]*[된한]) (?:뒤|후|이후|다음)/)?.[1].replace(/된$/, "되기").replace(/한$/, "하기") ?? "조건을 갖추기"} 전 상태`, step: "조건을 갖추기 전에 화면과 URL·API로 확인한다", expected: `아직 보이거나 실행되지 않는다. 규칙: ${text.replace(/\.$/, "")}` };
  if (OPTIONAL.test(text)) return { name: "비워 두기", data: "빈 값", step: "이 항목만 비우고 나머지를 채워 진행한다", expected: "비워 두어도 오류 없이 저장·제출된다" };
  if (/입력/.test(text) && extractBounds(text).length) return { name: "빈 값", data: "빈 값, 공백만 입력", step: "값을 비우거나 공백만 넣고 시도한다", expected: `저장·적용되지 않고 ${fail}` };
  if (ENUM.test(text)) return { name: "목록에 없는 값", data: "목록에 없는 값, 대소문자가 다른 값, 빈 값", step: "허용 목록에 없는 값으로 시도한다", expected: `저장·적용되지 않고 ${fail}` };
  if (platform === "API" && /(토큰|인증|로그인)/.test(text)) return { name: "잘못된 인증 토큰", data: "토큰 없음, 만료된 토큰, 변조한 토큰", step: "토큰을 빼거나 잘못된 토큰으로 호출한다", expected: "401을 응답하고 데이터가 나오지 않는다" };
  const age = text.match(/(성인|연령|나이) ?(?:인증|확인)/)?.[0];
  if (age) return { name: `${age}을 통과하지 못함`, data: `미성년자, ${age} 취소, ${age} 시간 초과`, step: `${age}을 마치지 못한 상태로 계속 진행한다. 화면을 뒤로 돌리거나 다시 시도해 건너뛸 수 있는지도 본다`, expected: `${age}이 필요한 동작이 되지 않고 ${fail}. 다른 상품이나 입력한 내용은 그대로 남는다` };
  if (/(비밀번호|로그인|인증)/.test(text)) return { name: "잘못된 인증 정보", data: "등록되지 않은 계정, 틀린 비밀번호", step: "틀린 정보로 시도한다", expected: `로그인되지 않고 ${fail}. 계정과 비밀번호 중 무엇이 틀렸는지는 알려 주지 않는다` };
  if (DEVICE_PERMIT.test(text)) return { name: "거부했다가 다시 허용", data: "권한을 두 번 거부해 더 묻지 않는 상태", step: "권한을 거부하고 기능을 쓴 다음, 기기 설정에서 허용하고 돌아온다", expected: "앱이 멈추지 않고 대신할 방법이나 설정으로 가는 길을 안내한다. 허용하고 돌아오면 바로 쓸 수 있다" };
  if (/(관리자|권한(?!다)|승인|결재)/.test(text)) return { name: "권한 없는 사용자", data: "해당 권한이 없는 계정", step: "권한이 없는 계정으로 같은 동작을 시도한다", expected: "동작이 막히고 데이터가 바뀌지 않는다" };
  // 내역을 보여 주기만 하는 문장에는 두 번 눌러 생기는 일이 없다
  const looking = /(내역|목록|기록|이력|현황)[은는을를이가]?\s[^.]*(보여|표시|조회|나온|노출|볼 수)/.test(text);
  if (!looking && /(이체|송금|입금|납부|결제|취소|환불|신청|주문|예약|제출|지급|발급|수령)/.test(text)) return { name: "중복 요청", data: "같은 요청을 1초 안에 두 번", step: "응답이 오기 전에 같은 동작을 한 번 더 실행한다", expected: "요청이 한 번만 처리되고 기록도 한 건만 남는다" };
  if (/(입력|선택|(?<!주민 ?)등록(?!번호)|작성|적용)/.test(text)) return { name: "빈 값", data: "빈 값, 공백만 입력", step: "값을 비우거나 공백만 넣고 시도한다", expected: `저장·적용되지 않고 ${fail}` };
  if (UI_ONLY.test(text)) return { name: "정보를 불러오지 못함", data: "네트워크를 끊은 상태, 값이 없는 데이터", step: "정보를 불러오지 못하는 상태에서 화면을 연다", expected: "빈칸이나 틀린 값 대신 불러오지 못했다는 안내가 나온다" };
  return { name: "연결 끊김", data: "네트워크를 끊은 상태", step: "처리 도중 네트워크를 끊는다", expected: "처리 중이던 데이터가 바뀌지 않고, 다시 시도할 수 있는 안내가 나온다" };
}

/** "예약이 확정된 뒤에 노출한다"처럼 때가 정해진 동작. 그 전에는 되지 않아야 한다. */
const isAfter = (text: string) => /[가-힣]+[된한] (?:뒤|후|이후|다음)에?(?:만|야)?\s.*(노출|표시|보이|보여|공개|열|있다)/.test(text) && !/"/.test(text) && !extractBounds(text).length;
const PERSONAL = /(연락처|전화번호|주민 ?(등록)?번호|계좌번호|개인정보|생년월일|집 ?주소|실명)/;

const YES = /^(?:네|예|넵|넹)(?=$|[\s,.!~])|^(맞|적용|그렇|동일)/;
/** "적용하지 않습니다", "해당 없음", "이번엔 제외" */
const NO = /^(?!네|예[,. ]|넵)(?:아니|안 |.*(?:적용|해당|맞|필요)[가-힣]{0,2} ?(?:않|안|없)|.{0,12}제외)/;
/** "3시간 전으로", "정장으로", "19벌로" */
// 숫자는 읽는 소리로 고른다: 영·십·백, 삼, 육 뒤에만 "으로"
const ro = (word: string) => { if (/[A-Za-z]$/.test(word)) return " 값으로"; if (/\d$/.test(word)) return /[036]$/.test(word) ? "으로" : "로"; const c = word.charCodeAt(word.length - 1) - 0xac00; return c < 0 || c > 11171 ? "(으)로" : c % 28 === 0 || c % 28 === 8 ? "로" : "으로"; };
/** 값을 넣어 보는 대신 여러 번 해 보고 확인할 것: 걸리는 시간, 보장된 결과, 확률 */
function measureOf(text: string): { name: string; data: string; step: string; expected: string; pre?: string } | undefined {
  const rule = text.replace(/\.$/, "");
  const bounds = extractBounds(text);
  const perf = bounds.find((b) => b.perf);
  if (perf?.promise) return { name: "약속한 기한 확인", data: "서로 다른 때에 접수한 5건 (늦은 밤, 휴일 직전 포함)", step: "접수한 시각과 끝난 시각을 적고 걸린 시간을 구한다", expected: `5건 모두 ${perf.text.replace(/에$/, "")}에 끝난다: ${rule}` };
  const mean = perf && rule.match(/평균 (\d[\d,.]*\s*(?:ms|밀리초|초|분))/)?.[1];
  if (perf) return { name: "걸린 시간 측정", data: "같은 동작 10회", step: "시작부터 끝날 때까지 걸린 시간을 10번 잰다", expected: `10번 모두 ${perf.text.replace(/에$/, "")}에 ${mean ? `끝나고, 10번의 평균은 ${mean} 이내이다` : "끝난다"}: ${rule}`, pre: "실제 사용 환경과 비슷한 네트워크와 데이터" };
  if (/(주말|공휴일|휴일)[^.]*(제외|빼고|포함하지)/.test(text) || /영업일/.test(text)) return { name: "휴일이 낀 기간", data: "금요일~월요일, 공휴일이 가운데 낀 기간, 대체공휴일, 해를 넘기는 기간", step: "기간마다 계산된 일수를 달력에서 직접 센 값과 비교한다", expected: `휴일을 뺀 일수와 같다: ${rule}` };
  if (!bounds.length && /(끊겨도|끊기면|끊어져도|끊어지면|오프라인)[^.]*(저장|전송|동기화|이어)/.test(text)) return { name: "끊긴 동안의 기록", data: "연결을 끊고 5건을 처리한 상태", step: "연결을 끊은 채 5건을 처리하고 앱을 껐다 켠 뒤 다시 연결한다", expected: `5건이 빠지거나 겹치지 않고 처리한 순서대로 한 번씩만 전송된다: ${rule}` };
  if ((!bounds.length || /안의 /.test(text)) && /(신청|등록|접수|도착|요청)[한된]? ?순(서|으로)|(가나다|[가-힣]{1,6}(율|수|량|일|점|도|액|가격|거리)) ?순(으로|서로|서대로)|(빠른|이른|늦은|높은|낮은|많은|적은|최근|최신|오래된|가까운|먼저|큰|작은)[가-힣 ]{0,10}?(순으로|순서|순서대로|부터)(?=[\s.]|$)/.test(text)) return { name: "순서 확인", data: "기준값이 서로 다른 3건과 같은 2건", step: "뒤섞어 등록한 뒤 나오는 순서를 적는다", expected: `기준대로 나오고, 값이 같은 2건의 순서도 매번 같다: ${rule}` };
  const every = !bounds.length && text.match(/(\d+(?:\.\d+)?\s*(?:밀리초|ms|초|분|시간))\s*(?:마다|간격으로|주기로)\s[^.]*(갱신|업데이트|새로고침|전송|측정|저장|기록|동기화|수집|보고|바뀌|바뀐|반복|보내|보낸|알리|알린|공유)/);
  if (every) every[2] = /보내|보낸/.test(every[2]) ? "전송" : /알리|알린/.test(every[2]) ? "알림" : every[2];
  if (every) return { name: "간격 측정", data: `연속으로 ${every[2]}된 10번의 시각`, step: `${every[2]}될 때마다 시각을 적고 앞뒤 간격을 구한다. 화면을 껐다 켠 뒤에도 잰다`, expected: `간격이 모두 ${every[1]}이다(허용 오차는 PM과 정한다): ${rule}` };
  const flow = flowOf(text);
  if (flow) return { name: "순서대로 진행", data: flow.join(", "), step: `${flow.join(", ")}까지 한 단계씩 진행하며 매번 상태를 확인한다`, expected: `단계마다 상태가 하나씩만 바뀐다: ${rule}` };
  const ahead = aheadOf(text);
  if (ahead) return { name: "보내는 시점 확인", data: `${ahead.n + 1}${ahead.unit}, ${ahead.n}${ahead.unit}, ${ahead.n - 1}${ahead.unit} 남은 대상`, step: "남은 기간이 다른 대상을 준비하고 언제 몇 번 받는지 기록한다", expected: `${ahead.n}${ahead.unit} 남았을 때 한 번만 받고, 그 전후에는 받지 않는다: ${rule}` };
  const sure = bounds.find((b) => b.guarantee);
  if (sure && /^(dB|W|kW|V|rpm|m\/s|fps|bar|kPa|MPa|℃|°C)$/.test(sure.unit)) return { name: "출력 값 측정", data: "같은 조건에서 5번 잰 값", step: "계측기를 정해진 거리와 위치에 두고 5번 작동시켜 잰다", expected: `5번 모두 ${sure.text}이다(재는 거리와 허용 오차는 PM과 정한다): ${rule}`, pre: "교정된 계측기, 주변 소음·온도를 적어 둔 상태" };
  if (sure) return { name: "반복해서 보장 확인", data: "같은 동작 100회의 결과 기록", step: "같은 동작을 100번 되풀이하고 매번 결과를 센다", expected: `100번 모두 ${sure.text}이다: ${rule}` };
  const rates = /확률/.test(text) && !bounds.length ? [...text.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1]) / 100).filter((p) => p > 0 && p < 1) : [];
  if (!rates.length) return undefined;
  // 가장 드문 결과도 100번쯤 나올 만큼 반복해야 우연과 오류를 가를 수 있다
  const need = 100 / Math.min(...rates);
  const n = [1, 2, 5].flatMap((k) => [1e2, 1e3, 1e4, 1e5, 1e6, 1e7].map((e) => k * e)).sort((a, b) => a - b).find((x) => x >= need) ?? 1e7;
  const ko = (v: number) => Math.max(0, v).toLocaleString("ko-KR");
  const spans = rates.map((p) => { const gap = 3 * Math.sqrt(n * p * (1 - p)); return `${Number((p * 100).toFixed(6))}%는 ${ko(Math.ceil(n * p - gap))}~${ko(Math.floor(n * p + gap))}회`; });
  return { name: "확률 집계", data: `${ko(n)}회 시도한 기록 (서버 로그 또는 테스트 도구)`, step: `${ko(n)}회 시도한 결과를 종류별로 센다`, expected: `나온 횟수가 오차 범위(표준편차의 3배) 안이다: ${spans.join(", ")}. 확률 안내 화면의 표기도 기획서와 같다` };
}
/** "결제일 3일 전에 알림을 보낸다": 정해진 시점에 보내는 것 */
function aheadOf(text: string) {
  const m = !extractBounds(text).length && text.match(/(\d+)\s*(개월|주|일|시간|분)\s*전에\s[^.]*(보내|보낸|발송|알림|안내|전송|발급|지급)/);
  return m ? { n: Number(m[1]), unit: m[2] } : undefined;
}
/** "대기 → 배차 → 탑승 → 완료 순서로 바뀐다"의 단계들 */
function flowOf(text: string) {
  if (!/(순서|상태|단계)/.test(text)) return undefined;
  const steps = text.match(/[가-힣A-Za-z ]+(?:\s*(?:→|->|⇒)\s*[가-힣A-Za-z]+(?: [가-힣A-Za-z]+(?=\s*(?:→|->|⇒)))?){2,}/)?.[0].split(/\s*(?:→|->|⇒)\s*/);
  return steps?.map((s, i) => (i ? s : s.trim().split(/\s+/).at(-1)!).trim());
}
/** "바코드는 13자리이며 등록되지 않은 상품이면 "미등록…"을 노출한다": 문구가 숫자 조건이 아니라 뒤의 다른 상황에 붙은 문장 */
function sideCase(text: string) {
  const cond = text.slice(0, Math.max(0, text.indexOf('"'))).match(/(?:이며|하며|이고|하고|[고며],)\s+([^"]*?(?:면|때|경우)),?\s*$/)?.[1];
  return cond && extractBounds(text).length && !extractBounds(cond).length ? cond : undefined;
}
/** "알림톡을 보내고, 실패하면 문자로 다시 보낸다"의 뒷부분 */
function planB(text: string) {
  const m = text.match(/[가-힣]{2,}[^.]*[고며],?\s+((?:[가-힣]+[이가] )?(?:실패하면|실패 시|안 되면|받지 못하면)[^.]*)/);
  return m && !/"/.test(text) && !extractBounds(text).length ? m[1] : undefined;
}
/** "3초 안에 다시 스캔하면 한 번만 처리한다": 계정당 한 번이 아니라 잇따른 중복을 막는 것 */
const DEBOUNCE = /(다시|중복|연달아|연속|여러 번)[^.]*면[^.]*한 ?번만/;
/** 한 사람이 한 번만 할 수 있는 동작 */
const ONCE = /^(?!.*(?:다시|중복|연달아|연속|여러 번)[^.]*면[^.]*한 ?번만).*(한 ?[번건]만|1회만|(?:1회|한 ?번)에 한(?:해|하여)|1[번건]만|(계정|1?인|아이디|ID)(당|별)? ?(한|1) ?(번|회|계좌|구좌|회선|개|건|매|장)(?![가-힣]*씩))/;
/** "자동이체가 실패하면 다음 날 한 번 더 출금한다" */
const RETRY = /실패(?:하면|한 경우|했을 때| 시)[^."]*(?:다시|한 번 더|재시도|재출금|재전송|재발송)/;
/** "선택한 좌석은 10분 동안 다른 사람이 선택할 수 없다": 하나를 두고 다투는 것 */
const CONTEND = /다른 (?:사람|사용자|회원|고객|이용자)[이은는]\s[^.]*(?:선택|예약|예매|구매|주문|신청|수정|편집)[^.]*(?:수 없|못|막)/;
const STREAK = /\d+\s*일\s*연속/;


/** "4시간으로 늘려 주세요", "3시간이 아니라 4시간입니다": 기획서의 값 자체를 바꾸는 답변이면 고친 문장과 나머지 답변 */
function revalued(text: string, answer: string) {
  const limits = openLimits(extractBounds(text)).filter((b) => /^[^\d\s]/.test(b.unit));
  for (const b of limits) {
    if (limits.filter((x) => x.unit === b.unit).length > 1) continue; // 하한과 상한 가운데 어느 쪽인지 알 수 없다
    const unit = b.unit.replace(/\s*전$/, "");
    const was = b.text.match(new RegExp(`\\d[\\d,.]*(?:\\s*[천만억])?\\s*${unit}`))?.[0];
    const m = answer.match(new RegExp(`(?:아니(?:라|고)\\s*)(\\d[\\d,.]*(?:\\s*[천만억])?\\s*${unit})(?:까지|이하|이내)?(?:입니다|이에요|예요|이요|으로|로)?|(\\d[\\d,.]*(?:\\s*[천만억])?\\s*${unit})(?:까지|이하|이내)?(?:으로|로)\\s*(?:늘|줄|변경|바꾸|바꿔|바꿀|바뀌|바뀝|수정|올려|올리|낮추|낮춰|고쳐|정정|확대|축소)[가-힣]*(?: ?(?:주세요|합니다|했습니다|됩니다|해요|할게요))?`));
    // "8명까지 가능하고 넘으면 막아요": 묻지 않은 한도를 새로 말했다
    const allow = m || !/까지|이하|이내|최대/.test(text) ? null : answer.match(new RegExp(`^(?:최대\\s*)?(\\d[\\d,.]*(?:\\s*[천만억])?\\s*${unit})까지(?:는|만)?\\s*(?:가능|허용|됩니다|돼요|되고|됨|할 수 있|받)(?:합니다|해요|하고|하며|함|습니다|어요|고)?`));
    // "8명이요": 값만 말했다
    const only = m || allow ? null : answer.trim().match(new RegExp(`^(?:최대\\s*)?(\\d[\\d,.]*(?:\\s*[천만억])?\\s*${unit})(?:까지)?(?:이요|요|입니다|이에요|예요)?[\\s.!~]*$`));
    const now = m?.[1] ?? m?.[2] ?? allow?.[1] ?? only?.[1];
    // "다섯 개까지"처럼 말로 적은 값은 숫자로 바꾼 문장에서 고친다
    const base = was && text.includes(was) ? text : plainNumbers(text);
    if (!was || !now || was.replace(/\s/g, "") === now.replace(/\s/g, "") || !base.includes(was)) continue;
    const rest = only ? "" : answer.slice((m ?? allow)!.index! + (m ?? allow)![0].length).replace(/^[\s,.]+/, "");
    return { text: base.replace(was, now), rest: rest.length >= 4 ? rest : undefined };
  }
  return undefined;
}

export function rulesDesign(spec: string, platforms: Platform[], dom: ResolvedDomain, questions: Question[] = []) {
  const reqs: Requirement[] = splitRequirements(spec).map((text, i, all) => {
    const bounds = extractBounds(text);
    const quoted = text.match(/"([^"]+)"/);
    // "팝업을 띄우고 상점으로 이동하는 버튼을 제공한다"처럼 문구 뒤에 이어지는 동작도 기대 결과에 남긴다
    const also = quoted && text.slice(quoted.index! + quoted[0].length).match(/^[^."]*?(?:[우하되이]고|하며|되며),?\s+([^"]{6,}?)\.?$/)?.[1];
    return {
      id: `REQ-${String(i + 1).padStart(3, "0")}`,
      title: titleOf(text),
      description: text,
      scope: OUT_OF_SCOPE.test(text) ? "제외" : /(추후|나중에 (?:정한|정할|결정)|미정|TBD)/.test(noChoice(plainTone(text))) ? "보류" : "진행",
      conditions: bounds.length ? [...new Set(bounds.map((b) => b.text))] : [situationsOf(text)?.note ?? "기본 조건"],
      expected: quoted && !isResponse(text) ? `"${quoted[1]}" 문구가 노출된다${also ? `. 그리고 ${also}` : ""}` : text.replace(/\.$/, ""),
      risk: riskOf(text, dom),
      outside: siblingRule(all, i),
    };
  });

  // PM 답변 반영: 문의한 요구사항의 기대 결과를 답변으로 확정하고, 기획서에 없던 규칙은 요구사항으로 추가한다
  for (const q of questions) {
    if (answerGap(q.question, q.answer)) continue; // "논의 중", 어떻게냐고 물었는데 "네"
    const said = q.answer?.trim().replace(/\.$/, "");
    const answer = said && (q.question.endsWith(APPLIES) || q.category === "정책 충돌" ? said : withoutYes(said));
    const policy = q.question.endsWith(APPLIES) ? q.question.slice(0, -APPLIES.length) : undefined;
    if (answer && policy) {
      // "네, 적용합니다" → 정책 문장을 요구사항으로. 다르게 답했으면 답변을 요구사항으로 쓴다.
      if (NO.test(answer)) continue;
      const text = YES.test(answer) ? policy.replace(/^\[[^\]]*\]\s*/, "").replace(/\.$/, "") : answer;
      if (text === answer && bareAnswer(answer)) continue;
      const code = policy.match(/^\[([^\]]*)\]/)?.[1];
      const bounds = extractBounds(text);
      reqs.push({ id: `REQ-${String(reqs.length + 1).padStart(3, "0")}`, title: titleOf(text), description: text, scope: "진행", conditions: bounds.length ? [...new Set(bounds.map((b) => b.text))] : [`정책 ${code ?? "확인"} (${q.id})`], expected: text, risk: riskOf(text, dom) });
      // "네, 단 VIP는 적용하지 않습니다"의 뒷부분도 따로 확인할 요구사항이다
      const except = text !== answer && answer.match(/(?:^|[,.\s])(?:다만|단지|단|하지만)[,\s]+(.{4,})$/)?.[1];
      if (except) reqs.push({ id: `REQ-${String(reqs.length + 1).padStart(3, "0")}`, title: `${titleOf(except)} (${code ?? "정책"} 예외)`, description: `${code ? `정책 ${code}` : titleOf(text)}의 예외: ${except}`, scope: "진행", conditions: [`PM 답변 ${q.id}`], expected: except, risk: riskOf(except, dom) });
      continue;
    }
    if (!answer || bareAnswer(answer)) continue;
    if (q.category === "정책 충돌") {
      const target = reqs.find((x) => x.id === q.reqRef);
      const [, inSpec, policyValue] = q.question.match(/^기획서는 "(.*?)", 정책은 "(.*?)"/) ?? [];
      if (!target || !policyValue) continue;
      // 정책이 "60일"처럼 값만 말하면, 기획서의 "30일 동안"에서 값만 바꿔 "동안"·"이내"를 지킨다
      const VALUE = /\d[\d,.]*\s*[천만억]?\s*(?:영업일|개월|시간|[가-힣%])/;
      const fit = (v: string) => v.replace(VALUE, "").trim() === "" && VALUE.test(inSpec) ? inSpec.replace(VALUE, v) : v;
      // "기획서가 오타입니다, 5건이 맞아요"에서 틀렸다고 한 쪽은 빼고 읽는다
      const heard = answer.replace(/[^,.]*?(아니|오타|잘못|틀[렸린]|말고)[가-힣]*/g, "");
      const num = (s: string) => s.match(/\d[\d,.]*/)?.[0] ?? s;
      const has = (word: string, v: string) => heard.includes(word) || (num(v) !== v && new RegExp(`(?<![\\d,.])${num(v).replace(/[.]/g, "\\.")}(?![\\d])`).test(heard));
      const [toPolicy, toSpec] = [has("정책", policyValue), has("기획서", inSpec)];
      const wrongSpec = heard !== answer && /기획서[^,.]*(아니|오타|잘못|틀[렸린])/.test(answer);
      // "둘 다 아니고 7권이에요": 두 값이 모두 아니라 새로 정한 값이면 그 값으로 바꾼다
      const unit = inSpec.match(/\d[\d,.]*\s*([천만억]?\s*(?:영업일|개월|시간|[가-힣%]))/)?.[1].trim();
      const said = unit ? heard.match(new RegExp(`\\d[\\d,.]*\\s*${unit}(?![가-힣]*\\s*(?:전|뒤))`, "g")) ?? [] : [];
      const newValue = !toPolicy && !toSpec && said.length === 1 ? said[0] : undefined;
      if ((toPolicy || wrongSpec || newValue) && !toSpec) {
        const value = newValue ?? policyValue;
        const next = fit(value);
        target.description = target.description.replace(/"/g, "").replace(/\.$/, "") === inSpec ? next : target.description.includes(inSpec) ? target.description.replace(inSpec, next) : renumber(target.description, inSpec, value);
        const bounds = extractBounds(target.description);
        target.title = titleOf(target.description);
        target.expected = target.description.replace(/\.$/, "");
        target.conditions = bounds.length ? [...new Set(bounds.map((b) => b.text))] : ["기본 조건"];
        target.risk = riskOf(target.description, dom);
      } else if (!toSpec || toPolicy) target.expected = answer; // 어느 쪽인지 알 수 없는 답은 그대로 남긴다
      continue;
    }
    // QA가 직접 물은 것은 원래 문장을 바꾸는 답이 아니라 새로 정해진 규칙이다
    const r = q.manual ? undefined : reqs.find((x) => x.id === q.reqRef);
    if (r) {
      const fixed = q.category === "경계값" ? revalued(r.description, answer) : undefined;
      if (fixed) {
        r.description = fixed.text;
        r.title = titleOf(fixed.text);
        r.expected = fixed.text.replace(/\.$/, "");
        r.conditions = [...new Set(extractBounds(fixed.text).map((b) => b.text))];
        r.risk = riskOf(fixed.text, dom);
        r.outside = fixed.rest;
      } else if (q.category === "경계값") {
        // "6명까지 가능합니다"는 적힌 한도를 되풀이한 것이라, 넘었을 때의 동작이 아니다
        const again = openLimits(extractBounds(r.description)).some((b) => new RegExp(`^(?:최대\\s*)?${b.text.replace(/까지.*$/, "").replace(/^최대\s*/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:까지)?(?:만)?\\s*(?:이요|요|입니다|이에요|예요|가능|허용|됩니다|돼요|맞)[가-힣]{0,4}[\\s.!~]*$`).test(answer));
        if (!again) r.outside = answer;
      }
      else if (q.category === "예외 처리") r.failure = answer;
      else {
        r.expected = answer;
        if (r.scope === "보류") r.scope = "진행";
      }
    } else if (answer.length >= 8 || q.manual) {
      const bounds = extractBounds(answer);
      reqs.push({ id: `REQ-${String(reqs.length + 1).padStart(3, "0")}`, title: titleOf(q.question.replace(/\?.*$/, "")), description: answer.length < 8 ? `${q.question.replace(/\?+\s*$/, "")}: ${answer}` : answer, scope: "진행", conditions: bounds.length ? bounds.map((b) => b.text) : [`PM 답변 ${q.id}`], expected: answer, risk: riskOf(`${q.question} ${answer}`, dom) });
    }
  }

  return { requirements: reqs, ...planOf(reqs, platforms) };
}

/** 요구사항마다 어떤 축으로 몇 건을 만들지 정한다 */
export function planOf(reqs: Requirement[], platforms: Platform[]) {
  const matrix: MatrixRow[] = [];
  for (const r of reqs) {
    if (r.scope !== "진행" && r.scope !== "회귀") continue;
    for (const platform of platforms) {
      if (platform !== "API" && platforms.includes("API") && isApiOnly(r.description)) continue;
      const points = boundPoints(extractBounds(r.description)).length;
      // 숫자는 없지만 기준이 있는 규칙("잔여 연차보다 많이", "시작일 전날까지")
      const cases = situationsOf(r.description);
      if (cases) {
        matrix.push({ reqId: r.id, axis: cases.axis, platform, planned: cases.points.length, note: cases.note });
        if (r.risk === "R1" && cases.axis === "정상") matrix.push({ reqId: r.id, axis: "예외", platform, planned: 1, note: exceptionOf(r.description, platform).name });
        continue;
      }
      if (sideCase(r.description)) matrix.push({ reqId: r.id, axis: "예외", platform, planned: 1, note: "오류 상황과 안내" });
      // 요구사항 자체가 오류 상황이면("비어 있으면 …문구") 정상 흐름을 따로 만들지 않는다
      if (isForbidden(r.description)) matrix.push({ reqId: r.id, axis: "예외", platform, planned: 1, note: "금지된 동작 시도" });
      else if (sideCase(r.description)) matrix.at(-1)!.planned = 1;
      else if (isErrorCase(r.description)) matrix.push({ reqId: r.id, axis: "예외", platform, planned: 1, note: "오류 상황과 안내" });
      else {
        const isUi = r.risk === "R4";
        // 경계값 TC가 조건 안의 값을 이미 다루므로 정상 흐름과 겹치지 않게 한다
        if (!points || measureOf(r.description)?.name === "순서 확인") matrix.push({ reqId: r.id, axis: isUi ? "UI" : "정상", platform, planned: 1, note: isUi ? "노출·문구" : measureOf(r.description)?.name ?? "기본 흐름" });
        if (points ? !!alsoOf(r.description) || RUN_CAP.test(r.description) || idleOf(r.description) || CONTEND.test(r.description) || /(입력|첨부|업로드)/.test(r.description) || STREAK.test(r.description) || ONCE.test(r.description) : r.risk === "R1" || flowOf(r.description) || aheadOf(r.description) || planB(r.description) || RETRY.test(r.description) || ONCE.test(r.description) || isAfter(r.description) || isEndpoint(r.description) || ENUM.test(r.description) || /(입력|적용|(?<!주민 ?)등록(?!번호)|업로드|첨부|신청)/.test(r.description)) matrix.push({ reqId: r.id, axis: "예외", platform, planned: 1, note: exceptionOf(r.description, platform).name });
      }
      if (points && restOf(r.description) && !matrix.some((m) => m.reqId === r.id && m.platform === platform && m.axis === "정상")) matrix.push({ reqId: r.id, axis: "정상", platform, planned: 1, note: "함께 적힌 규칙" });
      if (points) matrix.push({ reqId: r.id, axis: "경계값", platform, planned: points, note: extractBounds(r.description).map((b) => b.text).join(" / ") });
    }
  }
  const budget: Budget[] = platforms.map((p) => {
    const est = matrix.filter((m) => m.platform === p).reduce((s, m) => s + m.planned, 0);
    return { platform: p, estimated: est, cap: Math.ceil(est * 1.3) + 2, rationale: `진행 REQ ${reqs.filter((r) => r.scope === "진행").length}개 × 축(정상/경계값/예외). 경계값은 경계마다 3점(직전·경계·직후) 기준.` };
  });
  return { matrix, budget };
}

/** "사진은 30장까지 올릴 수 있고, 다른 아이 얼굴은 흐리게 처리한다": 숫자 조건 뒤에 이어 적힌 다른 규칙 */
function restOf(text: string) {
  const parts = text.replace(/\.\s*$/, "").split(/(?<=[고며]),\s+|(?<=수 있고)\s+(?=[^,]*(?:겹칠|중복될) 수 없다)|(?<=[가-힣]고)\s+(?=[^,]*순서를? (?:바꾼다|바꿀 수 있다))/);
  if (parts.length !== 2 || /"/.test(text) || isForbidden(text) || sideCase(text)) return undefined;
  const [first, rest] = parts;
  if (!extractBounds(first).length || /\d/.test(rest) || rest.length < 8 || !/다$/.test(rest)) return undefined;
  // 앞의 숫자 조건을 되짚는 말이면 경계값 TC가 이미 다룬다
  return /(넘|초과|벗어|모자라|미만|부족|이후|그 ?(?:뒤|후|때|이상|전)|그렇지|아니면|못하면|않으면|나머지|실패)/.test(rest) ? undefined : rest;
}

const START: Record<Platform, string> = { Web: "대상 화면에 진입한다", iOS: "앱의 대상 화면에 진입한다", Android: "앱의 대상 화면에 진입한다", "PC앱": "프로그램의 대상 화면을 연다", API: "대상 API를 호출할 준비를 한다", "기기": "기기를 대상 상태로 준비한다" };
const FAILS: Record<Platform, string> = { Web: "실패 안내 문구가 노출된다", iOS: "실패 안내 문구가 노출된다", Android: "실패 안내 문구가 노출된다", "PC앱": "실패 안내 문구가 노출된다", API: "오류 상태 코드(4xx)와 오류 메시지를 응답한다", "기기": "안전 상태를 유지하고 오류를 표시한다" };

/** 기획서 제목을 TC 대분류로 쓴다 */
const areaOf = (spec: string) => {
  const lines = spec.split(/\r?\n/).map((l) => (/^#/.test(l.trim()) ? l.trim().match(/^#+/)![0] + " " : "") + plain(l.trim().replace(/^#+/, ""))).filter(Boolean);
  // 제목 표시가 없으면 첫 줄이 문장·목록이 아닐 때만 제목으로 본다
  const first = /^[가-힣A-Za-z][^.:|]{1,30}$/.test((lines[0] ?? "").replace(/\s*v?\d+(\.\d+)+\s*$/i, "")) && !/다$/.test(lines[0]) ? lines[0] : undefined;
  const title = lines.find((l) => /^#\s/.test(l)) ?? first;
  return title?.replace(/^#\s*/, "").replace(/\s*(기획서|요구사항|명세서?)?\s*(v?\d[\d.]*)?\s*$/, "").slice(0, 24) || "기능";
};

export function rulesTcs(reqs: Requirement[], matrix: MatrixRow[], spec: string): TestCase[] {
  const out: TestCase[] = [];
  // 절이 둘 이상이면 절 이름을, 아니면 기획서 제목을 대분류로 쓴다
  const parsed = parseSpec(spec);
  const byReq = parsed.reqs.length === reqs.length && new Set(parsed.areas.filter(Boolean)).size > 1 ? new Map(reqs.map((r, i) => [r.id, parsed.areas[i].slice(0, 24)])) : undefined;
  const title = areaOf(spec);
  let n = 1;
  for (const m of matrix) {
    const r = reqs.find((x) => x.id === m.reqId);
    if (!r) continue;
    const area = byReq?.get(r.id) || title;
    const cases = situationsOf(r.description, m.platform);
    const bounds = m.axis === "경계값" && cases?.axis !== m.axis ? extractBounds(r.description) : [];
    const points = boundPoints(bounds);
    // "7일 이내이고 10% 미만이면": 한쪽만 벗어나게 하려면 다른 쪽은 맞춰 두어야 한다
    const joint = bounds.length > 1 && bounds.every((b) => b.conditional) && new Set(bounds.map((b) => b.unit)).size === bounds.length && /(이상|이하|이내|미만|초과)(이고|이며|이면서)\s/.test(r.description);
    const side = sideCase(r.description);
    const rest = m.axis === "정상" && m.note === "함께 적힌 규칙" ? restOf(r.description) : undefined;
    const ex = m.axis === "예외" && !side && !isErrorCase(r.description) ? exceptionOf(r.description, m.platform) : null;
    const variants = points.length ? points.map((p) => p.label) : Array.from({ length: m.planned }, (_, i) => (ex?.name ?? (m.axis === "예외" ? "오류 상황" : m.axis === "정상" ? "기본 흐름" : m.axis)) + (m.planned > 1 ? ` ${i + 1}` : ""));
    if (cases?.axis === m.axis) variants.splice(0, variants.length, ...cases.points.map((c) => c.label));
    for (const [vi, v] of variants.entries()) {
      const pt = points[vi];
      const kase = cases?.axis === m.axis ? cases.points[vi] : undefined;
      const conditions = r.conditions.join(", ");
      const quote = isResponse(r.description) || (side && pt) ? undefined : r.description.match(/"([^"]+)"/)?.[1];
      const perf = m.axis === "정상" && !kase && !rest ? measureOf(r.description) : undefined;
      const cause = m.axis === "예외" && !ex ? side ?? conditionOf(r.description) : m.axis === "정상" && !kase && !perf ? whenOf(rest ?? r.description) : undefined;
      const rule = r.description.replace(/\.$/, "");
      const boundExpected = pt && (pt.expected ? `${pt.expected}. 규칙: ${rule}` : pt.beyond && !pt.inside ? `다음 규칙이 적용된다: ${pt.beyond}${r.outside ? ` (${r.outside})` : ""}`
        : DEBOUNCE.test(rule) && !pt.inside ? `두 번 모두 따로 처리된다. 규칙: ${rule}`
        : pt.branch ? `다음 규칙이 적용된다: ${pt.branch}`
        : quote
        // 문구가 정해진 경우: 조건문이면 조건 안에서, 제한이면 조건 밖에서 문구가 나온다
        ? pt.inside === pt.conditional ? `"${quote}" 문구가 노출된다` : pt.conditional ? `"${quote}" 문구가 노출되지 않는다` : `"${quote}" 문구 없이 허용된다`
        : pt.duration ? pt.inside ? `기간 안이므로 적용된다: ${rule}` : `기간(${pt.label.split(" 직후")[0]})이 지나 더는 적용되지 않는다: ${rule}`
        : pt.inside
        ? pt.conditional ? `조건에 해당한다: ${rule}` : `허용된다: ${rule}`
        : pt.conditional ? `조건(${conditions})에 해당하지 않아 ${r.outside ? `다음과 같이 동작한다: ${r.outside}` : isNegative(rule) ? `이 제한을 받지 않는다: ${rule}` : `다음이 일어나지 않는다: ${rule}`}` : `조건(${conditions})을 벗어나 ${r.outside ? `다음과 같이 동작한다: ${r.outside}` : `허용되지 않고 ${FAILS[m.platform]}`}`);
      const block = isNegative(rule) || !!quote;
      const caseExpected = kase && (kase.open && r.outside ? `다음과 같이 동작한다: ${r.outside}` : kase.expected ? `${kase.expected}. 규칙: ${rule}`
        : quote ? `"${quote}" 문구가 ${kase.applies ? "노출된다" : "노출되지 않고 진행된다"}`
        : kase.applies ? block ? `막히고 데이터가 바뀌지 않는다: ${rule}` : `${cases!.ask ? "허용된다" : "조건에 해당한다"}: ${rule}`
        : block ? `이 제한을 받지 않고 진행된다: ${rule}` : cases!.ask ? r.outside ? `다음과 같이 동작한다: ${r.outside}` : `허용되지 않고 ${FAILS[m.platform]}` : `다음이 일어나지 않는다: ${rule}`);
      const type: TestCase["type"] = m.axis === "정상" ? "기능" : m.axis === "UI" ? "UI" : m.axis === "회귀" ? "회귀" : m.axis;
      out.push({
        id: `TC-${String(n++).padStart(3, "0")}`,
        reqId: r.id,
        platform: m.platform,
        depth1: area,
        depth2: r.title,
        depth3: rest ? "함께 적힌 규칙" : perf?.name ?? v,
        type,
        priority: r.risk === "R1" ? "High" : r.risk === "R4" ? "Low" : "Medium",
        risk: r.risk,
        precondition: pt ? `적용 조건: ${conditions}` : perf?.pre ?? r.conditions[0] ?? "기본 조건",
        testData: (pt && joint ? `${pt.value} (${bounds.filter((b) => !pt.label.startsWith(b.text)).map((b) => b.text).join(", ")} 조건은 맞춰 둔다)` : pt?.value) ?? kase?.value ?? ex?.data ?? (perf ? perf.data : cause ? `${m.axis === "예외" ? "오류 상황" : "상황"}: ${cause}` : m.axis === "예외" ? "요구사항에 적힌 오류 상황" : "유효한 값"),
        steps:
          `1. ${START[m.platform]}: ${r.title}\n2. ${pt || kase ? doing((pt ?? kase)!.value) : ex ? ex.step : perf ? perf.step : cause ? `"${cause}"에 해당하는 상황을 만든다` : m.axis === "예외" ? "요구사항에 적힌 오류 상황을 만든다" : "유효한 값으로 수행한다"}\n3. 결과를 기대 결과와 비교한다`,
        expected: rest || boundExpected || caseExpected || perf?.expected || (ex && r.failure) || ex?.expected || r.expected,
        automatable: false,
        status: "draft",
        note: (kase && !kase.applies && !kase.expected && !block && cases!.ask && !r.outside ? "기준을 벗어났을 때의 동작은 추정 — PM 답변으로 확정 필요. " : "") + (pt && !pt.inside && !quote && !pt.duration && !pt.expected && !pt.beyond && !r.outside ? "조건을 벗어났을 때의 동작은 추정 — PM 답변으로 확정 필요. " : "") + (m.platform === "Web" ? "규칙 엔진 초안 — 실행 액션을 추가하면 자동 실행, 없으면 수동 실행" : "규칙 엔진 초안 — 수동 실행"),
        actions: [],
        origin: "ai",
      });
    }
  }
  return out;
}
