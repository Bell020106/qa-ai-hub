// ─────────────────────────────────────────────────────────────
// 경계값 추출: "8자 이상 20자 이하" → 7·8·9 / 19·20·21자
// 경계마다 3점(직전·경계·직후)을 실제 숫자로 만들고,
// 그 값이 조건 안인지 밖인지까지 계산해 기대 결과를 다르게 쓴다.
// ─────────────────────────────────────────────────────────────

import { plainTone } from "./tone.ts";

// "-40℃", "영하 10도"의 부호까지. "10-20자"의 하이픈은 부호가 아니다.
const NUM = "(?:(?<![\\w가-힣)\\]%℃.])[-−]|영하\\s*)?(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)";
export const toNumber = (s: string) => Number(s.replace(/,/g, "").replace(/^(?:[-−]|영하\s*)/, "-"));
const UNIT = "살(?![균림])|봉지|바구니|병(?![가-힣]*(?:원|실|동))|가지(?!고)|팀(?!장)|판(?![매단정])|일치|회분|인분|문제|문항|과목|학점|페이지|쪽|차시|챕터|원|달러|개월|개|글자|자리|자|회|번|주|일|시간|초|분|년|%p|%|퍼센트|부|통|종(?!류)|좌석|석|칸|줄|벌|잔|켤레|마리|매|건|대|박스|상자|박|권|편|곡|곳|배|명|인|세|살|점|단계|레벨|층|장|(?:MB|GB|KB|km|cm|mm|mg|kg|m|g|ml|L)(?![A-Za-z/])|℃|°C|도|밀리초|(?:ms|MHz|kHz|Hz|rpm|kPa|MPa|bar|kWh|mAh|mA|A|V|kW|W|dB|bpm|mmHg|km/h|m/s|fps|px|Mbps)(?![A-Za-z/])";
const SCALE: Record<string, number> = { 천: 1e3, 만: 1e4, 억: 1e8 };
const VALUE = `(${NUM})\\s*([천만억])?\\s*(${UNIT})?`;

export interface Extra { label: string; value: string; expected: string }

export interface Bound {
  value: number;
  unit: string;
  kind: "min" | "max";
  /** 경계값 자체가 조건에 들어가는가 */
  inclusive: boolean;
  step: number;
  /** 원문 표현 (예: "8자 이상") */
  text: string;
  /** "60점 이상이면 합격"처럼 조건을 말하는가, "20자 이하로 입력"처럼 제한을 말하는가 */
  conditional: boolean;
  /** "7일 동안"처럼 지속 시간을 말하는가. 벗어나면 오류가 아니라 효력이 끝난다. */
  duration?: boolean;
  /** "3초 이내에 발송"처럼 시스템이 지킬 시간. 입력해 보는 값이 아니라 재서 확인한다. */
  perf?: boolean;
  /** 회사가 지키기로 한 기한: "48시간 이내에 배송한다" */
  promise?: boolean;
  /** "10회 뽑기에는 1개 이상 나온다"처럼 시스템이 보장하는 결과. 여러 번 해 보고 확인한다. */
  guarantee?: boolean;
  /** "7일 연속", "매일 5시에"처럼 그때가 되면 일어나는 일. 벗어났을 때를 따로 묻지 않는다. */
  event?: boolean;
  /** 그 값에 이르면 일이 일어나 끝난다. 더 큰 값은 시험하지 않는다. */
  reach?: boolean;
  /** "요금의 30%, 최대 5,000원까지 할인"의 상한. 넘으면 거부가 아니라 상한만큼만 준다. */
  cap?: { name: string; base: string; rate?: number; floor?: boolean };
  /** "1.6km까지 4,800원, 이후 131m마다 100원"처럼 벗어났을 때의 규칙이 같은 문장에 있으면 그 규칙 */
  beyond?: string;
  /** 한 문장에 단위가 같은 조건이 여럿일 때 무엇의 값인지 (수축기 120, 이완기 80) */
  subject?: string;
  /** "현재가보다 1,000원 이상 높아야": 값 뒤에 붙는 방향 ("높은 값") */
  tail?: string;
  /** 붙어 있는 조건 묶음("5kg 초과 20kg 이하")의 번호와, 거기서 다음 묶음 앞까지의 문장 */
  group?: number;
  clause?: string;
  /** "30분 단위로 선택": 단위에 맞지 않는 값도 확인한다 */
  grain?: string;
  /** "평일 09:00부터 18:00까지": 주말 같은 시각도 확인한다 */
  weekday?: string;
  days?: string;
  /** 경계 말고 더 확인할 것: 여러 번 했을 때 남는 점수, 할인 전 금액 기준 */
  more?: Extra[];
  /** "2km까지 3,000원, 이후 500m마다 500원": 경계 대신 구간마다 계산한 요금을 확인한다 */
  tier?: Extra[];
}

export interface BoundPoint {
  label: string;
  value: string;
  inside: boolean;
  conditional: boolean;
  duration?: boolean;
  /** "50만원 이상은 A, 미만은 B"처럼 양쪽 모두 규칙이 있을 때 이 값에 적용되는 쪽 */
  branch?: string;
  /** 계산해 둔 기대 결과 */
  expected?: string;
  beyond?: string;
}

const RULES: [RegExp, Bound["kind"], boolean][] = [
  [new RegExp(`${VALUE}\\s*이상`, "g"), "min", true],
  [new RegExp(`${VALUE}\\s*(?:이하|이내|안에|내에|안의)`, "g"), "max", true],
  // "배터리가 80%가 되면"
  [new RegExp(`${VALUE}\\s*[이가]\\s*(?:되면|됐을 때|되었을 때)`, "g"), "min", true],
  // "3회를 초과할 수 없다" = 3회까지
  [new RegExp(`${VALUE}[을를이가]?\\s*초과\\s*(?:할 수 없|하지 (?:않|못)|하면 안|불가|금지)`, "g"), "max", true],
  [new RegExp(`${VALUE}[을를이가]?\\s*초과`, "g"), "min", false],
  [new RegExp(`${VALUE}\\s*미만`, "g"), "max", false],
  // "최대 2시간 전부터", "최소 1일 전까지"는 아래의 "전부터·전까지"로 읽는다
  [new RegExp(`최대\\s*${VALUE}(?!\\s*전\\s*(?:부터|까지))`, "g"), "max", true],
  // "2명부터 예약할 수 있다". 따옴표 안의 "만 19세부터 가입할 수 있습니다"는 보여 줄 문구다
  [new RegExp(`${VALUE}(?<=명|인|인분|개|세|살|원|장|잔|점)부터(?!\\s*(?:최대\\s*)?\\d)(?=\\s[^."]*수 있)(?![^"]*"(?:[^"]*"[^"]*")*[^"]*$)`, "g"), "min", true],
  [new RegExp(`최소\\s*${VALUE}(?!\\s*전\\s*(?:부터|까지))`, "g"), "min", true],
  [new RegExp(`${VALUE}\\s*까지`, "g"), "max", true],
  // "하루에 3개 놀이기구까지 쓸 수 있다"
  [new RegExp(`(${NUM})\\s*()(개|명|곳|편|권)(?=\\s[가-힣]{2,8}까지)`, "g"), "max", true],
  // "최소 대여 시간은 4시간이다"
  [new RegExp(`(?<=최소\\s[가-힣 ]{1,12}[은는]\\s)${VALUE}(?=이다|입니다|이며|이고)`, "g"), "min", true],
  [new RegExp(`(?<=(?:최대|최장)\\s(?!\\S*(?:할인|적립|보상|환급|지원))[가-힣 ]{1,12}[은는]\\s)${VALUE}(?=이다|입니다|이며|이고)`, "g"), "max", true],
  // "첨부 파일은 개당 20MB, 최대 5개까지"
  [new RegExp(`(?<=(?:개당|건당|장당|파일당|하나당|한 개당|각각?)\\s)(${NUM})\\s*()(MB|KB|GB)(?=\\s*(?:,|이며|이고|이다|입니다|\\.|$))`, "g"), "max", true],
  // "5천원보다 적으면", "10MB보다 작아야"
  [new RegExp(`${VALUE}보다\\s*(?:더\\s*)?(?:적|작|낮|짧|가벼|싸)[가-힣]*`, "g"), "max", false],
  [new RegExp(`${VALUE}보다\\s*(?:더\\s*)?(?:많|크|큰|커|높|길|긴|무거|비싸)[가-힣]*`, "g"), "min", false],
  // "60점이 안 되면", "60점에 못 미치면"
  [new RegExp(`${VALUE}\\s*(?:[이가]\\s*(?:안 ?되|못 ?되|되지 않으)면|에\\s*(?:못 ?미치|모자라|미치지 못하)면)`, "g"), "max", false],
  // "영하 10도 아래로 내려가면", "30도 위로 올라가면"
  [new RegExp(`${VALUE}\\s*(?:아래로|밑으로)\\s*[가-힣]+면`, "g"), "max", false],
  [new RegExp(`${VALUE}\\s*위로\\s*[가-힣]+면`, "g"), "min", false],
  // "하루 사용 한도는 3만원이다"
  [new RegExp(`(?<=(?:한도|상한)[은는]\\s)${VALUE}(?=이다|입니다|이며|이고)`, "g"), "max", true],
  // "목표를 100% 채우면"
  [new RegExp(`(${NUM})\\s*()(%|퍼센트)[을를]?\\s*(?:다\\s*)?채우면`, "g"), "min", true],
  // "20kg을 넘는 짐은", "2km를 벗어나면"
  [new RegExp(`${VALUE}\\s*(?:[을를이가]?\\s*넘는|[을를]\\s*벗어나면)`, "g"), "min", false],
  // "8시간을 넘겨 일할 수 없다"
  [new RegExp(`${VALUE}\\s*[을를]?\\s*넘겨(?:서)?(?=[^.,]*(?:수 없|못한다|않는다))`, "g"), "min", false],
  // "많아야 10장이다", "적어도 3명이", "1인당 2매로 제한한다"
  [new RegExp(`(?:많아야|많아도|기껏해야)\\s*${VALUE}`, "g"), "max", true],
  [new RegExp(`적어도\\s*${VALUE}`, "g"), "min", true],
  [new RegExp(`${VALUE}(?:으로|로)\\s*(?:제한|한정)`, "g"), "max", true],
  // "30분 넘게 늦으면"
  [new RegExp(`${VALUE}\\s*[을를이가]?\\s*넘게`, "g"), "min", false],
  // "500자를 넘으면", "3장을 넘지 않아야"
  [new RegExp(`${VALUE}\\s*[을를이가]?\\s*넘으면`, "g"), "min", false],
  // "투표율이 50%를 넘어야 통과된다"
  [new RegExp(`${VALUE}\\s*[을를이가]?\\s*넘어야`, "g"), "min", false],
  [new RegExp(`${VALUE}\\s*[을를이가]?\\s*넘(?:지 (?:않아야|않도록|않는다|않게|못)|을 수 없)`, "g"), "max", true],
  // "7일 전까지" = 7일 이상 남았을 때, "2일 전부터" = 2일 이하로 남았을 때
  [new RegExp(`(${NUM})\\s*()((?:일|시간|분|주|개월)\\s*전)\\s*까지`, "g"), "min", true],
  [new RegExp(`(${NUM})\\s*()((?:일|시간|분|주|개월)\\s*전)\\s*부터`, "g"), "max", true],
  // "3일이 지나면", "14일이 지난 상품"
  [new RegExp(`(${NUM})\\s*()(개월|시간|일|주|분|초|년)[이가]?\\s*(?:지나면|지나야|지나서|지난(?=\\s)|경과하면|경과한)`, "g"), "min", true],
  // "재생을 시작하면 48시간 후 만료된다"
  [new RegExp(`(${NUM})\\s*()(개월|시간|일|주|분|초|년)\\s*(?:후|뒤)에?(?=\\s[^.,]*(?:만료|삭제|종료|해제|파기|소멸|자동))`, "g"), "min", true],
  // "7일 동안", "30분간"
  [new RegExp(`(${NUM})\\s*()(개월|시간|일|주|분|초|년)\\s*(?:동안|간(?=\\s))`, "g"), "max", true],
  // "비밀번호를 5회 틀리면" = 5회 이상이면
  [new RegExp(`(${NUM})\\s*()(회|번)\\s*(?:이상 )?(?:틀리|실패하|잘못 [가-힣]+?|불일치하|쌓이|발생하|누적되|채우|모이)면(?=\\s|,)`, "g"), "min", true],
  // "5회 연속 틀리면" = 5회 이상이면
  [new RegExp(`(${NUM})\\s*()(회|번|일|주|개월)\\s*(?:연속|누적)[^.,]{0,12}?면(?=\\s|,)`, "g"), "min", true],
  // "면책 기간은 가입 후 90일이다"
  [new RegExp(`(?<=기간[은이]\\s[^.\\d]{0,15})(${NUM})\\s*()(개월|일|주|년)(?=이다|입니다|이며|이고|\\s*\\.?\\s*$)`, "g"), "max", true],
];

// "1~4명", "3일 전 ~ 6일 전", "0점에서 10점 사이"
const RANGE = new RegExp(`(${NUM})\\s*(?:${UNIT})?(?:\\s*전)?\\s*(?:[~∼～]|에서|부터|[과와](?=[^.,]{1,10}\\s사이))\\s*(?:만\\s*)?(${NUM})\\s*(${UNIT})(\\s*전)?`, "g");

// "오후 11시 이후", "09:00 ~ 18:00", "18시 30분까지". "24시간"은 시각이 아니다.
const CLOCK = "(오전|오후|새벽|아침|낮|점심|저녁|밤)?\\s*(\\d{1,2})(?::(\\d{2})|시(?!간)(?:\\s*(\\d{1,2})분)?)";
const CLOCK_RANGE = new RegExp(`${CLOCK}\\s*(?:[~∼～]|부터)\\s*(?:익일|다음 ?날|이튿날|당일)?\\s*${CLOCK}`, "g");
const CLOCK_ONE = new RegExp(`${CLOCK}\\s*(이후|부터|이전|전|까지)`, "g");
const TIME = "시각";

// "12월 24일 00:00부터 1월 7일 23:59까지", "2026-12-24 ~ 2027-01-07"
const DATE = `(?:(\\d{4})\\s*[년.-]\\s*)?(\\d{1,2})\\s*[월.-]\\s*(\\d{1,2})(?:\\s*일)?(?:\\s*\\([월화수목금토일]\\))?(?:\\s*${CLOCK}(?!\\d))?`;
const DATE_RANGE = new RegExp(`(?<![\\d.-])${DATE}\\s*(?:부터|[~∼～]|에서|-)\\s*(?:다음 ?해|이듬해|익년)?\\s*${DATE}(?![\\d.-]*\\d)`, "g");
const DATE_ONE = new RegExp(`(?<![\\d.-])${DATE}\\s*(부터|이후|까지|이전)`, "g");
const [DAY, MOMENT] = ["날짜", "일시"];
const TODAY = "오늘 기준";

/** 날짜를 분 단위 숫자로. 연도가 없으면 평년으로 셈한다. */
function dateValue(g: (string | undefined)[], year?: number) {
  const [y, mo, d, , h] = g;
  if (Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31) return undefined;
  const base = Date.UTC(Number(y ?? year ?? 2025), Number(mo) - 1, Number(d)) / 60000;
  return { v: base + (h ? minutes(g.slice(3, 7)) + (Number(h) === 24 || (Number(h) === 12 && /밤|저녁/.test(g[3] ?? "")) ? 1440 : 0) : 0), timed: !!h, year: y ? Number(y) : year };
}
const dateText = (v: number, timed: boolean) => {
  const d = new Date(v * 60000);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일${timed ? ` ${clock(((v % 1440) + 1440) % 1440)}` : ""}`;
};

function minutes([ap, h, m1, m2]: (string | undefined)[]) {
  const n = Number(h);
  // "저녁 8시"는 20시, "낮 2시"는 14시, "밤 12시"는 0시다
  const noon = ap === "낮" || ap === "점심";
  const pm = ap === "오후" || ap === "저녁" || (ap === "밤" && n >= 6) || (noon && n <= 6);
  return ((n % 24) + (pm && n < 12 ? 12 : ap && ap !== "오후" && !noon && n === 12 ? -12 : 0)) * 60 + Number(m1 ?? m2 ?? 0);
}

/** "저녁 6시부터 10시까지"의 10시는 저녁 10시고, "9시부터 6시까지"의 6시는 저녁 6시다. "밤 11시부터 5시까지"는 다음 날 새벽이다 */
function clockRange(m: RegExpMatchArray): [number, number] {
  const [from, to] = [minutes(m.slice(1, 5)), minutes(m.slice(5, 9))];
  const [, ap, h1, colon1] = m;
  const [ap2, h2, colon2] = m.slice(5, 8);
  const plain = !ap2 && Number(h2) <= 12 && !/익일|다음 ?날|이튿날/.test(m[0]) && (ap ? !colon2 || Number(h2) < 10 : Number(h1) <= 12 && !colon1 && !colon2);
  return plain && to <= from && to + 720 > from ? [from, (to + 720) % 1440] : [from, to];
}

/** 못 하게 막는 문장인가. 조건을 벗어나면 막지 않을 뿐이라 따로 묻지 않는다. */
export const isNegative = (text: string) => /(수 없|(?:하지|되지) 않(?!으면|을 경우|을 때|는 경우)|못한다|못하고|불가|금지|막힌|막는)/.test(text);

// 뒤에 "…하면", "…부터는"이 이어지면 제한이 아니라 조건을 말하는 문장이다 ("화면"은 제외)
const BENEFIT = /^\s+[가-힣]{2,8}(?:이며|이고),?\s[^.]*(?:할인|적립|무료|우대|증정)/;
const isCondition = (after: string) =>
  // "현금이 10만원 이상 든 물건은 바로 경찰서로 넘긴다": 어떤 물건인지 가르는 말이다
  /^\s+(?:든|담긴|들어 있는|걸린|쌓인|남은) [가-힣]{1,8}[은는]\s/.test(after) ||
  // "18도와 26도 사이일 때만 작동한다"
  /^\s*사이(?:일 때|이면|에서)/.test(after) ||
  // "5만원 이상 결제할 때는 서명해야 한다"
  /^\s+[가-힣 ]{1,10}[할될볼살탈갈쓸을낼릴] 때(?:는|에는|마다)?[\s,]/.test(after) ||
  // "12개월 이하 아기는 무료다"
  /^(?:의|인)?\s+[가-힣]{1,8}[은는]\s+(?:무료|공짜|면제)/.test(after) ||
  // "밤 10시 이후 이용할 수 없다", "두 개 이상 고를 수 없다", "1시부터 5시까지 점검하며 그동안은 접속할 수 없다"
  /^\s+(?![^.,]*(?:면\s|수 있|넘|초과|이상))[^.,]{1,16}(?:수 없|못한다|금지|불가)/.test(after) || /^(?:까지)?\s[^.]*그 ?(?:동안|시간)(?:은|에는)?\s[^.]*(?:수 없|못한다|금지|불가)/.test(after) ||
  // "밤 10시부터 오전 7시까지는 결제할 수 없다": 그 시간이 막히는 때다
  (/^까지(?:는|에는)\s/.test(after) && isNegative(after)) ||
  // "19세 미만 프로필에는 노출하지 않는다", "19세 미만 회원은 가입할 수 없다"
  // "30일 미만으로 남은 상품은 입고할 수 없다"
  (/^(?:으로|로) [가-힣]+ [가-힣]{1,8}[은는]\s/.test(after) && isNegative(after)) ||
  // "조조 영화는 오전 10시 이전 상영작이며 30% 할인한다": 혜택을 받는 대상을 정하는 말
  BENEFIT.test(after) ||
  // "반경 5km 안의 충전소를 보여 준다": 벗어난 것은 나오지 않을 뿐이다
  /^(?:의)?\s+[^.,]*(?:보여|보인|표시|노출|추천|검색)/.test(after) && /^의|^\s+[가-힣]+[을를]/.test(after) ||
  // "유아(만 2세 미만)는 추가 구매 불가"
  (/^\)[은는]\s/.test(after) && isNegative(after) && !/초과|넘/.test(after)) ||
  /^\s+(?:의 )?[가-힣]{1,8}(?:에는|에게는|에게)\s/.test(after) || (/^(?:\s+[가-힣]{1,8})?[은는]\s/.test(after) && isNegative(after)) ||
  // "1만원을 초과하는 결제는 부모가 승인한다", "10MB를 초과하는 파일은 올릴 수 없다"
  (/^(?:하는|되는|인)\s+[가-힣]{1,8}[은는]\s/.test(after) && !/(?:수 있|가능|허용)/.test(after)) ||
  // "90% 초과 시 환기팬을 켠다"
  /^\s*시(?:에는|에)?(?=[\s,])/.test(after) ||
  /^\s*(이?면|일 ?때(?!만)|인 ?경우(?!에?만)|일 ?경우|이 되면|이거나|는|은(?=\s)|에는)/.test(after) || /^(?:(?!(?:이며|하며|이고|유지하고|제한하고) )[^.,"])*(?:하|되|이|으|르|기|치|보|오|가|내|지|나|리|키|우|히|추|쓰|타|사|주|두|끄|켜|들|걸|풀|열|쉬|뛰|자|차|매|떼|피|새)면[\s,]/.test(after);

// 시스템이 걸리는 시간인가, 사용자에게 주어진 시간인가
const SYSTEM_WORK = /(응답|로딩|로드|표시|노출|발송|전송|전달|반영|갱신|도착|구동|부팅|조회|완료|처리|울린|울려|감지|정지|멈춘|복구)/;
const USER_WORK = /(입력|인증번호|취소|환불|신청|제출|결제|재시도|유효|로그인|반납|답변|승인)/;

/** 음수가 될 수 없는 값(개수·금액 등)에서 0보다 작은 값은 만들지 않는다 */
const impossible = (v: number, b: Bound) => v < 0 && b.value >= 0 && !/^(℃|°C|도|오늘 기준)$/.test(b.unit);

const decimals = (s: string) => (s.split(".")[1] ?? "").length;

/** "10원 미만은 절사한다": 조건이 아니라 끝수를 처리하는 방법 */
export const ROUNDING = /(?:(\d[\d,]*)\s*)?원\s*(?:단위\s*)?미만[을은는의]?\s*[^."]{0,10}?(버린|버리|버림|절사|반올림|올림|올린)/;

export interface RateTable { name: string; unit: string; base: string; rows: { from: number; to: number; result: string }[]; gaps: [number, number][] }

/** "10일 전까지 무료, 9일 전부터 7일 전까지 10%, … 당일 90%": 남은 기간마다 값이 다른 표 */
export function rateTable(text: string): RateTable | undefined {
  const RESULT = "(\\d+(?:\\.\\d+)?\\s*%|전액|무료|면제|없음|불가|[\\d,]+\\s*원)";
  const part = new RegExp(`(?:(\\d+)\\s*(?:일|시간)?\\s*(?:전\\s*)?(?:부터|[~∼～-])\\s*(\\d+)\\s*(일|시간)\\s*전(?:까지)?|(\\d+)\\s*(일|시간)\\s*(?:이상\\s*)?전까지|(당일))(?:에?는|은)?\\s*[:：]?\\s*(?:[가-힣]+(?:의|은|는|을|를)\\s+)?${RESULT}`, "g");
  const found = [...text.matchAll(part)];
  const ranged = found.filter((m) => m[1]);
  const units = new Set(found.map((m) => m[3] ?? m[5]).filter(Boolean));
  if (!ranged.length || found.length < 2 || units.size !== 1) return undefined;
  const rows = found.map((m) => ({ from: m[1] ? Number(m[1]) : m[4] ? Infinity : 0, to: Number(m[2] ?? m[4] ?? 0), result: m[7].replace(/\s+/g, "") })).sort((a, b) => b.to - a.to);
  if (rows.some((r) => r.from < r.to)) return undefined;
  // "10일 전까지 무료" 말고도 "전까지"만 적은 줄은 바로 윗줄 다음부터다
  rows.forEach((r, i) => { if (i && r.from === Infinity) r.from = rows[i - 1].to - 1; });
  const gaps: [number, number][] = [];
  rows.forEach((r, i) => { const low = rows[i + 1]?.from ?? -1; if (r.to - 1 > low) gaps.push([r.to - 1, low + 1]); });
  const head = text.slice(0, found[0].index);
  return {
    name: head.match(/((?:[가-힣]+\s)?[가-힣]*(?:수수료|위약금|환불액|환불금|환불율|환불|환급|할인율|할인))[은는이가]?/)?.[1] ?? "적용 값",
    unit: [...units][0]!, base: head.match(/([가-힣]*[^은는이가을를\s\d])\s*$/)?.[1] ?? "", rows, gaps,
  };
}

/** "예산의 80%를 쓰면 경고 알림을, 100%를 넘으면 초과 알림을 보낸다": 단계마다 하는 일이 다른 기준 */
export function stagesOf(text: string) {
  const mark = "(\\d[\\d,]*)\\s*(%|GB|MB|원|점|회|건)[을를이가에]?\\s*(쓰|사용하|소진하|채우|도달하|넘으|넘기|초과하)면\\s+";
  const m = text.match(new RegExp(`${mark}([^,.]+?)[,，]\\s*${mark}([^.]+)`));
  if (!m || m[2] !== m[6] || toNumber(m[1]) >= toNumber(m[5]) || /"/.test(text)) return undefined;
  const stage = (n: string, how: string, act: string) => ({ from: toNumber(n) + (/^(넘|초과)/.test(how) ? 1 : 0), act: act.trim() });
  return { unit: m[2], stages: [stage(m[1], m[3], m[4]), stage(m[5], m[7], m[8])] };
}

/** "밤 10시부터 새벽 6시까지는 기본 요금이 1,500원이다": 이용할 수 있는 시간이 아니라 요금이 달라지는 시간 */
export function feeHours(text: string) {
  const [m, more] = [...text.matchAll(CLOCK_RANGE)];
  if (!m || more) return undefined;
  const fee = text.slice(m.index + m[0].length).match(/^\s*(?:까지)?(?:는|에는|은|에)\s+(?:[가-힣]+\s)?[가-힣]*(?:요금|가격|금액|이용료|배송비|배달비|주차비|수수료)[이가은는]?\s*(\d[\d,]*)\s*원/)?.[1];
  if (!fee) return undefined;
  const [from, to] = clockRange(m);
  const at = (v: number) => clock((v + 1440) % 1440);
  return { fee: `${fee}원`, from: at(from), before: at(from - 1), to: at(to), last: at(to - 1), after: at(to + 1) };
}

/** 뒤에 한도를 가리키는 말이 이어질 때만 바꾼다 */
const LIMIT = "(?=\\s*(?:까지|이상|이하|이내|미만|초과|안에|[을를이가] ?(?:넘|초과|지나)|넘게|보다))";
const DIGIT = "일이삼사오육칠팔구";
const SCALED = new RegExp(`(?<![가-힣\\d.,]|(?:몇|수) )((?:\\d[\\d,]*(?:\\.\\d+)?|[${DIGIT}](?=[십백천만억])|[십백천만억]|[${DIGIT}](?=\\s*(?:원|명|분|초|일|년|개월|회|점|자|건|미터|퍼센트))|\\s(?=[\\d${DIGIT}십백천만억]))+)\\s*(원|명|분|초|시간|일|개월|년|개|건|회|번|자|점|장|권|걸음|미터|퍼센트|km|kg|m|g|%)${LIMIT}`, "g");

/** "만 오천" → 15000, "1억 2천만" → 120000000 */
function koreanNumber(s: string) {
  let [total, section, num] = [0, 0, 0];
  for (const t of s.replace(/[\s,]/g, "").match(/\d+(?:\.\d+)?|[가-힣]/g) ?? []) {
    if (/\d/.test(t)) num = Number(t);
    else if (DIGIT.includes(t)) num = DIGIT.indexOf(t) + 1;
    else if (t === "만" || t === "억") [total, section, num] = [total + (section + num || 1) * (t === "만" ? 1e4 : 1e8), 0, 0];
    else [section, num] = [section + (num || 1) * (t === "십" ? 10 : t === "백" ? 100 : 1000), 0];
  }
  return total + section + num;
}

/** "열네" → 14, "스무" → 20 */
function nativeNumber(s: string) {
  const tens = ["", "열", "스물", "서른", "마흔", "쉰"].findIndex((t) => t && s.startsWith(t));
  if (s === "스무") return 20;
  return tens < 0 ? COUNT.indexOf(s) : tens * 10 + Math.max(0, COUNT.indexOf(s.slice(tens === 1 || tens === 5 ? 1 : 2)));
}

/** 말로 적은 수를 숫자로 바꾼다: "만 오천 원 이상" → "15,000원 이상" */
export function plainNumbers(text: string): string {
  // "10만 원"은 그대로 읽을 수 있고, "만 19세"의 만은 수가 아니다
  text = text.replace(SCALED, (all, n: string, unit: string) => (!/[십백천만억]/.test(n) || /^\d[\d,.]*\s*[천만억]$/.test(n.trim()) || /^만\s*\d/.test(n) ? all : `${koreanNumber(n).toLocaleString("ko-KR")}${unit}`));
  // "두 번까지", "세 명 이상"
  text = text.replace(/(?<![가-힣\d])((?:열|스물|서른|마흔|쉰)?(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉)|열|스무|서른|마흔|쉰)\s(살|번|명|사람|개|장|달|시간|글자|곳|대|칸|권|잔|병|봉지|상자|박스|바구니|가지|마리|벌|켤레|자리|줄|팀|판)(?=\s*(?:까지|이상|이하|이내|안에|미만|초과|[을를] (?:넘|초과)|넘게|보다))/g, (_, n: string, u: string) => `${nativeNumber(n)}${{ 사람: "명", 달: "개월" }[u] ?? u}`);
  // "이틀 연속", "사흘 안에". "이틀 전까지"는 시각까지 나눠 보는 dayWord가 맡는다
  text = text.replace(/(?<![가-힣])(이틀|사흘|나흘|열흘)(?=\s*(?:연속|이상|이내|안에|동안|넘게|이 지나|이 넘))/g, (w) => `${{ 이틀: 2, 사흘: 3, 나흘: 4, 열흘: 10 }[w]}일`);
  // "2시간 10분부터 3시간 20분까지"
  text = text.replace(/(?<![가-힣\d.])(\d+)\s*시간(?:\s*(\d+)\s*분)?\s*(부터|에서|[~∼～])\s*(\d+)\s*시간(?:\s*(\d+)\s*분)?/g, (all, h1: string, m1: string | undefined, mid: string, h2: string, m2: string | undefined) => (m1 || m2 ? `${Number(h1) * 60 + Number(m1 ?? 0)}분${mid} ${Number(h2) * 60 + Number(m2 ?? 0)}분` : all));
  // "1시간 30분까지"는 90분이지 30분이 아니다
  text = text.replace(new RegExp(`(?<![가-힣\\d])(\\d+|한|두|세|네|다섯|여섯)\\s*시간\\s*(?:(\\d+)\\s*분|반)${LIMIT}`, "g"), (_, h: string, m?: string) => `${(Number(h) || COUNT.indexOf(h)) * 60 + Number(m ?? 30)}분`);
  // "₩10,000 이상", "$50까지"
  text = text.replace(new RegExp(`([₩￦$])\\s*(\\d[\\d,]*(?:\\.\\d+)?)${LIMIT}`, "g"), (_, sign: string, n: string) => `${n}${sign === "$" ? "달러" : "원"}`).replace(new RegExp(`(\\d)\\s*[₩￦]${LIMIT}`, "g"), "$1원");
  // "반년 안에", "반년이 지나면". "반년 동안"은 기간을 다루는 규칙이 맡는다
  text = text.replace(/(?<![가-힣])반\s?년(?=\s*(?:이내|안에|까지|넘게|이 지나|이 넘))/g, "6개월");
  // "일주일 안에", "보름 안에", "오 분 안에"
  text = text.replace(/(?<![가-힣])(일주일|한 주|두 주|보름)(?=\s*(?:이내|안에|넘게))/g, (w) => `${{ 일주일: 7, "한 주": 7, "두 주": 14, 보름: 15 }[w]}일`);
  text = text.replace(/(?<![가-힣\d])([삼사오육칠팔구])\s?(분|초|일|개월|년)(?=\s*(?:이내|안에|까지|넘게))/g, (_, n: string, u: string) => `${DIGIT.indexOf(n) + 1}${u}`);
  // "2026년 12월까지", "12/24까지"
  text = text.replace(/(?<!월\s*(?:부터|[~∼～-])\s*(?:\d{4}년\s*)?)((?:\d{4}년\s*)?)(?<!\d)(\d{1,2})월(?=\s*까지)/g, (all, y: string, mo: string) => (Number(mo) >= 1 && Number(mo) <= 12 ? `${y}${mo}월 ${new Date(Date.UTC(Number(y.slice(0, 4)) || 2025, Number(mo), 0)).getUTCDate()}일` : all));
  text = text.replace(/(?<![\d/.])(\d{1,2})\/(\d{1,2})(?![\d/])(?=\s*(?:까지|부터|이후|이전))/g, (all, mo: string, d: string) => (Number(mo) <= 12 && Number(d) > 4 && Number(d) <= 31 ? `${mo}월 ${d}일` : all));
  // "1만 원에서 5만 원까지", "1만~5만원"
  const won = `((?:\\d[\\d,]*(?:\\.\\d+)?|[${DIGIT}](?=[십백천만억])|[십백천만억]|\\s(?=[\\d${DIGIT}십백천만억]))+)`;
  text = text.replace(new RegExp(`(?<![가-힣\\d.,])${won}\\s*원?\\s*(부터|에서|[~∼～])\\s*${won}\\s*원`, "g"), (all, a: string, mid: string, b: string) => (/[십백천만억]/.test(a + b) ? `${koreanNumber(a).toLocaleString("ko-KR")}원${mid} ${koreanNumber(b).toLocaleString("ko-KR")}원` : all));
  // (읽기 쉬운 수 끝)
  return text;
}

export function extractBounds(text: string): Bound[] {
  if (feeHours(text)) return [];
  if (rateTable(text) || stagesOf(text)) return [];
  // 버튼을 눌렀을 때 나오는 문구 속 숫자는 조건이 아니다: 자리 비움을 누르면 "20분 안에 돌아와 주세요"가 나온다
  if (/(?:누르|클릭하|탭하)면,?\s*"/.test(text) && !/(입력|적|짧|길|넘|많|적게)/.test(text.split('"')[0])) text = text.replace(/"[^"]*"/g, (m) => " ".repeat(m.length));
  // "정오까지", "자정부터"
  text = text.replace(/(?<!(?:당일|그날|오늘|전날|다음 ?날|매일)\s*)(정오|자정)(?=\s*(?:까지|부터|이후|이전|전|[~∼～]))/g, (w) => (w === "정오" ? "낮 12시" : "밤 12시"));
  text = plainNumbers(text);
  // "다음 달 10일까지"의 10일은 길이가 아니라 날짜다
  text = text.replace(/(?:다음 ?달|이번 ?달|이달|매달|매월|익월|당월)\s*\d{1,2}일(?:\s*(?:부터|에서|[~∼～-])\s*(?:다음 ?달\s*)?\d{1,2}일)?(?=\s*(?:까지|부터|이후|이전|사이))/g, (m) => " ".repeat(m.length));
  text = text.replace(ROUNDING, (m) => " ".repeat(m.length));
  const out: (Bound & { at: number })[] = [];
  const add = (b: Omit<Bound, "conditional">, at: number, end: number) => {
    if (out.some((x) => x.at === at)) return;
    const after = plainTone(text.slice(end));
    // "저녁 7시까지 찾아가지 않으면 취소" = 7시를 넘기면. 7시 전에 취소되는 것이 아니다
    const missed = b.kind === "max" && [TIME, DAY, MOMENT].includes(b.unit) && isCondition(text.slice(end)) && after.match(/^(?:까지)?[^.,"]*?(?:않으면(?! 안 )|못하면(?! 안 )|없으면(?! 안 )|않은|못한|없는|(?<![가-힣])안 [가-힣]+면(?! 안 ))/)?.[0];
    if (missed) out.push({ ...b, kind: "min", inclusive: !b.inclusive, conditional: true, event: true, text: b.text + missed.replace(/^까지/, ""), at, ...(b.more && { more: b.more.map((x, i) => ({ ...x, expected: i ? "기한이 지났으므로 그 일이 일어난다" : "아직 기한 전이므로 일어나지 않는다" })) }) });
    else {
      // "5시까지 답하지 않아도 예약은 남는다": 넘겨도 막히지 않는다. "8시까지 올리지 않으면 안 된다"는 8시까지 올리라는 말이다
      const still = b.kind === "max" && [TIME, DAY, MOMENT].includes(b.unit) && after.match(/^(?:까지)?[^.,"]*?(?:않아도|못해도|없어도) ([^.]+)/)?.[1];
      const must = /^(?:까지)?[^.,"]*?(?:않으면|못하면|없으면|면) 안 (?:된다|돼)/.test(after);
      out.push({ ...b, conditional: !must && !still && isCondition(text.slice(end)), at, ...(still && { beyond: still }) });
    }
  };
  // 날짜로 읽은 부분은 비워 두어, 그 안의 "24일"·"00:00"을 다시 읽지 않는다
  const whole = text;
  const hide = (m: RegExpMatchArray) => { text = text.slice(0, m.index) + " ".repeat(m[0].length) + text.slice(m.index! + m[0].length); };
  const isDate = (s: string) => /월|\d{4}/.test(s);
  for (const m of whole.matchAll(DATE_RANGE)) {
    const from = dateValue(m.slice(1, 8));
    let to = dateValue(m.slice(8, 15), from?.year);
    if (!from || !to || !isDate(m[0])) continue;
    if (to.v < from.v && !m[8]) to = dateValue(m.slice(8, 15), (from.year ?? 2025) + 1)!; // 해를 넘기는 기간
    const timed = from.timed || to.timed;
    if (timed && !to.timed) to.v += 1439; // "24일 10:00부터 27일까지" = 27일이 끝날 때까지
    const base = { unit: timed ? MOMENT : DAY, inclusive: true, step: timed ? 1 : 1440 };
    add({ ...base, value: from.v, kind: "min", text: `${dateText(from.v, timed)}부터` }, m.index, m.index + m[0].length);
    add({ ...base, value: to.v, kind: "max", text: `${dateText(to.v, timed)}까지` }, m.index + 1, m.index + m[0].length);
    hide(m);
  }
  // "1월 3일부터 5일까지"는 같은 달. "1월 3일부터 5일 동안"은 길이이므로 제외한다
  for (const m of text.matchAll(/(\d{1,2})월\s*(\d{1,2})일?\s*(?:부터|[~∼～-]|에서)\s*(\d{1,2})일(?!\s*(?:동안|간|이내|안에|내에|전|뒤|후))/g)) {
    const [from, to] = [dateValue([undefined, m[1], m[2]]), dateValue([undefined, m[1], m[3]])];
    if (!from || !to || to.v <= from.v) continue;
    const base = { unit: DAY, inclusive: true, step: 1440 };
    add({ ...base, value: from.v, kind: "min", text: `${dateText(from.v, false)}부터` }, m.index, m.index + m[0].length);
    add({ ...base, value: to.v, kind: "max", text: `${dateText(to.v, false)}까지` }, m.index + 1, m.index + m[0].length);
    hide(m);
  }
  for (const m of text.matchAll(DATE_ONE)) {
    const at = dateValue(m.slice(1, 8));
    if (!at || !isDate(m[0])) continue;
    add({ unit: at.timed ? MOMENT : DAY, value: at.v, kind: /부터|이후/.test(m[8]) ? "min" : "max", inclusive: true, step: at.timed ? 1 : 1440, text: m[0].trim() }, m.index, m.index + m[0].length);
    hide(m);
  }
  // "오늘부터 30일 이내": 지난 날짜는 고를 수 없다
  const today = text.match(/오늘부터(?=\s*\d+\s*(?:일|주|개월))/);
  if (today) add({ value: 0, unit: TODAY, kind: "min", inclusive: true, step: 1, text: "오늘부터" }, today.index!, today.index! + 4);
  // "매일 오전 5시에 초기화된다"
  for (const m of text.matchAll(RECUR)) {
    out.push({ value: minutes(m.slice(2, 6)), unit: TIME, kind: "min", inclusive: true, step: 1, text: m[0].replace(/에$/, "").trim(), conditional: true, event: true, at: m.index });
    hide(m);
  }
  // "레벨 10부터", "랭크 5까지"
  for (const m of text.matchAll(/(레벨|랭크|Lv\.?)\s*(\d+)\s*(부터|까지)/gi))
    add({ value: Number(m[2]), unit: "", kind: m[3] === "부터" ? "min" : "max", inclusive: true, step: 1, text: m[0] }, m.index + m[0].indexOf(m[2]), m.index + m[0].length);
  for (const m of text.matchAll(CLOCK_RANGE)) {
    // "심야(22시~익일 4시)에는"의 닫는 괄호까지
    const end = m.index + m[0].length + (text.slice(m.index + m[0].length).match(/^\s*\)(?=에는|에 )/)?.[0].length ?? 0);
    const [from, to] = clockRange(m);
    const every = text.match(/(\d+)\s*(분|시간)\s*(?:단위|간격)/);
    const base = { unit: TIME, inclusive: true, step: every ? Number(every[1]) * (every[2] === "시간" ? 60 : 1) : 1 };
    // "평일 09:00부터 18:00까지이고 이후 신청은 다음 날 접수된다"
    const beyond = text.slice(end).match(/^\s*(?:까지)?[^.]{0,12}?(?:고|며|[,，])\s*((?:이후|그 ?이후|그 외|이외|마감 후)[^.]+)/)?.[1];
    const before = text.slice(0, m.index);
    const days = /(?:평일(?:은|에|에는|에만)?|월요일(?:부터|에서|[~∼～-])\s*금요일(?:까지)?(?:만|는)?)\s*$/.test(before) ? "평일" : /주말에만\s*$/.test(before) ? "주말" : undefined;
    add({ ...base, value: from, kind: "min", text: `${clock(from)} 이후`, ...(days && { weekday: `${days === "평일" ? "토요일" : "월요일"} ${clock(from + 60)}`, days }), ...(every && { grain: `${every[1]}${every[2]} 단위` }) }, m.index, end);
    add({ ...base, value: to, kind: "max", text: `${clock(to)} 이전`, ...(beyond && { beyond }) }, m.index + 1, end);
  }
  const ranged = out.some((b) => b.unit === TIME && !b.event);
  if (!ranged) for (const m of text.matchAll(CLOCK_ONE)) {
    const word = m[5];
    const max = !/이후|부터/.test(word);
    const at = minutes(m.slice(1, 5));
    // "밤 12시까지"의 1분 전은 23:59다
    // "토요일 오후 6시까지 신청": 금요일 저녁은 되고 일요일 아침은 안 된다. 날마다 되풀이되는 영업시간은 아니다
    const day = max && word !== "전" && !/매주|마다|운영|영업|연다|엽니다|열어/.test(text) && text.slice(0, m.index).match(/([월화수목금토일])요일\s*$/)?.[1];
    const near = (by: number) => `${"일월화수목금토"[("일월화수목금토".indexOf(day || "일") + by + 7) % 7]}요일`;
    const around = day ? { subject: `${day}요일`, more: [
      { label: "하루 전 늦은 시각", value: `${near(-1)} ${clock(Math.min(at + 60, 1439))}`, expected: "시각이 더 늦어도 날짜가 지나지 않았으므로 할 수 있다" },
      { label: "다음 날 이른 시각", value: `${near(1)} ${clock(Math.max(at - 60, 0))}`, expected: "시각이 더 일러도 날짜가 지났으므로 할 수 없다" },
    ] } : {};
    add({ value: max && at === 0 ? 1440 : at, unit: TIME, kind: max ? "max" : "min", inclusive: word !== "전", step: 1, text: `${day ? `${day}요일 ` : ""}${m[0].trim()}`, ...around }, m.index, m.index + m[0].length);
    // "8시 30분까지"의 30분은 길이가 아니다
    if (m[4]) hide(m);
  }
  for (const m of text.matchAll(RANGE)) {
    const nums = [m[1], m[2]].map(toNumber);
    if (m[3] === "년" && nums[0] > 1900) continue; // 연도
    // "20명부터 10% 할인": 단위가 다르면 범위가 아니다
    const first = m[0].slice(m[1].length).match(new RegExp(`^\\s*(${UNIT})`))?.[1];
    if (first && first !== m[3] && /부터|에서/.test(m[0])) continue;
    if (m[3] === "일" && /월\s*$/.test(text.slice(0, m.index))) continue; // "1월 3일부터 5일까지"는 날짜
    const [lo, hi] = nums.sort((a, b) => a - b);
    const unit = m[3] + (m[4] ? " 전" : "");
    // "1점부터 5점까지 0.5점 단위"
    const every = m[4] ? undefined : text.match(new RegExp(`(${NUM})\\s*${m[3].replace(/%/g, "\\%")}\\s*단위(?=로|만)`));
    const step = every ? toNumber(every[1]) : 10 ** -Math.max(decimals(m[1]), decimals(m[2]));
    const end = m.index + m[0].length;
    const base = { unit, inclusive: true, step };
    add({ ...base, value: lo, kind: "min", text: `${formatValue(lo, base)} 이상`, ...(every && step !== 1 && { grain: every[0].trim() }) }, m.index, end);
    add({ ...base, value: hi, kind: "max", text: `${formatValue(hi, base)} 이하` }, m.index + m[0].indexOf(m[2], m[1].length), end);
  }
  for (const [re, ruleKind, ruleInclusive] of RULES) {
    for (const m of text.matchAll(re)) {
      let [kind, inclusive] = [ruleKind, ruleInclusive];
      const [whole, num, scale, unit = ""] = m;
      const at = m.index + whole.indexOf(num);
      if (out.some((b) => b.at === at)) continue; // "최대 4회까지"를 두 번 세지 않는다
      if (/\d\s*분의\s*$/.test(text.slice(0, at))) continue; // "3분의 2 이상"의 2는 개수가 아니다
      // 단위가 없으면 "레벨 20 이상"처럼 비교하는 말이 붙은 것만 경계로 본다 (날짜·버전·항목 번호 제외)
      const compared = /(이상|이하|초과|미만)$/.test(whole);
      if (!unit && !/[천만억]/.test(scale ?? "") && !compared) continue;
      if (unit === "대" && /^[1-9]0$/.test(num) && !/(기기|시청|차량|서버|PC|장비|접속)/.test(text)) continue; // "20대 이상"은 나이
      const subject = unit ? "" : (text.slice(0, m.index).match(/([가-힣A-Za-z]+)\s+$/)?.[0] ?? "");
      const value = toNumber(num) * (scale ? SCALE[scale] : 1);
      const grain = text.match(new RegExp(`(${NUM})\\s*([천만억])?\\s*${unit.replace(/[%]/g, "\\$&")}\\s*단위`));
      // "30분 단위로 예약하며 최대 8시간까지"
      const part = !grain && unit === "시간" ? text.match(/(\d+)\s*분\s*단위로\s*(?:예약|신청|선택|고르|고른|입력|설정|조절|대여|빌)/) : null;
      const step = part ? Number(part[1]) / 60 : grain ? Number(grain[1].replace(/,/g, "")) * (grain[2] ? SCALE[grain[2]] : 1) : 10 ** -decimals(num);
      const after = plainTone(text.slice(m.index + whole.length));
      const conditional = /(면|넘는|지나서|지난|경과한|후에?|뒤에?)$/.test(whole) || isCondition(after);
      // "최근 90일까지 보관한다"도 기간이다
      const duration = /(동안|(?<!시)간)$/.test(whole) || (kind === "max" && /^[\d,.]+\s*(개월|일|주|년)$/.test(whole)) || (kind === "max" && /^(일|주|개월|년)$/.test(unit) && /^[을를]?\s*(보관|보존|유지|저장)/.test(after));
      // "10분 안에 결제하지 않으면" = 10분을 넘기면, "5분 동안 입력이 없으면" = 5분 이상이면
      const lead = /^(?:이다|입니다|이며|이고)/.test(after) ? text.slice(0, m.index).match(/(최소|최대|최장)\s[가-힣 ]{1,12}[은는]\s$/)?.[1] : undefined;
      let [name, negated] = [(lead ? `${lead} ` : "") + whole.trim().replace(/안의$/, "안"), false];
      if (conditional && (duration || /(안에|내에|이내)$/.test(whole)) && /^[^.,"]*(않으면|못하면|없으면)/.test(after)) {
        kind = "min";
        negated = true;
        name += after.match(/^[^.,"]*?(?:않으면|못하면|없으면)/)![0];
        // "80회 안에 나오지 않으면 80회째에 지급"처럼 그 값에서 일어난다고 적혀 있으면 경계를 포함한다
        inclusive = duration || new RegExp(`${num}\\s*${unit}\\s*째`).test(after);
      }
      // "10명 이상 모이지 않으면" = 10명 미만이면. "5분 이상 움직이지 않으면"은 시간이 5분을 넘긴 것이라 그대로 둔다
      const short = conditional && !negated && kind === "min" && inclusive && /이상$/.test(whole) && !/^(초|분|시간|일|주|개월|년|달)$/.test(unit) && after.match(/^\s+[가-힣 ]{1,14}?지 (?:않으면|못하면)/)?.[0];
      if (short) {
        kind = "max";
        inclusive = false;
        negated = true;
        name += short;
      }
      // "10분 동안 쉬고 있으면" = 10분을 채우면. 10분까지가 아니다
      const kept = conditional && !negated && /동안$/.test(whole) && after.match(/^\s+[가-힣 ]{1,20}?(?<!려|원하|싶으)면(?=[\s,])/)?.[0];
      if (kept) {
        kind = "min";
        negated = inclusive = true;
        name += kept;
      }
      // "80회까지 나오지 않으면 다음에 지급" = 80회째에도 없으면
      let reach = /채우면$/.test(whole) && value === 100 && /%|퍼센트/.test(unit) || /연속|누적/.test(whole) && /^(일|주|개월)$/.test(unit);
      if (conditional && /까지$/.test(whole) && /^[^.,"]*(않으면|못하면|없으면)/.test(after)) {
        [kind, inclusive, reach] = ["min", true, true];
        name += after.match(/^[^.,"]*?(?:않으면|못하면|없으면)/)![0];
      }
      // "80dB 이상의 경보음을 낸다": 넣는 값이 아니라 기기가 내야 하는 값
      const output = !conditional && /^(dB|W|kW|V|rpm|m\/s|fps|bar|kPa|MPa|℃|°C)$/.test(unit) && /^\s*(?:까지)?(?:의|로|으로)\s[^.,]*(?:낸다|냅니다|내야|울린다|울려야|출력|발생|작동|동작|회전)/.test(after);
      // "3번 실패하면 직원을 부른다", "30분 전부터는 받지 않는다": 벗어난 값에서는 평소대로이므로 문구를 물을 것이 없다
      const fires = (/^(번|회)$/.test(unit) && /^[^.,]*?(실패|틀리|틀렸|오류)[가-힣]*면(?=\s|$)/.test(whole.slice(whole.indexOf(unit) + unit.length) + after)) || (/전부터$/.test(whole.trim()) && /^는?\s[^.]*(받지|않는다|못한다|수 없|마감|중단)/.test(after));
      // "20명을 넘으면 대기 시간을 보여 준다": 넘지 않으면 보여 주지 않으면 그만이다
      const shows = conditional && /^\s*[은는]?\s*무료(?:로|이다|입니다|다)/.test(after) || conditional && /^[^."]*(?:보여 ?준다|보여줍니다|표시한다|알린다|안내한다|연결한다|넘긴다|보낸다|띄운다|옮긴다|끝낸다|종료한다|다시 찾는다|켠다|끈다)\.?$/.test(after) && !/(않으면|못하면|없으면)/.test(after);
      // "30초 이상 들어야 재생 횟수로 집계된다": 모자라면 막히는 것이 아니라 세지 않을 뿐이다
      const counted = after.match(/^\s*[가-힣]{1,4}야\s([^."]*?)(집계|인정|반영)(?:된다|한다|됩니다|합니다)/);
      const uncounted = counted ? `오류 없이 ${counted[1]}${counted[2]}되지 않는다` : undefined;
      const guarantee = output || (kind === "min" && !conditional && /^\s*[이가은]?\s*(나온다|나옵니다|나와야|보장|등장|확정)/.test(after));
      // "요금의 30%를 할인하며 최대 5,000원까지 할인한다"
      const gives = kind === "max" && !conditional && /^(원|점|배)$/.test(unit) && after.match(/^\s*(?:까지|만)?\s*(할인|적립|환급|감면|보상)/)?.[1];
      const rate = gives && text.match(/(?:([가-힣]+)의\s*)?(\d+(?:\.\d+)?)\s*(?:%|퍼센트)/);
      // "자기부담금은 20%이고 최소 1만원이다": 넣는 값이 아니라 계산한 금액의 하한·상한
      const calc = !conditional && /^(원|점)$/.test(unit) && /^(최소|최대)/.test(whole) && /^\s*(?:까지)?(?:이다|입니다|이고|이며|으로 한다|[,，.]|$)/.test(after) && text.slice(0, m.index).match(/(?:([가-힣]+)[은는]\s[^.%]*?)?(\d+(?:\.\d+)?)\s*(?:%|퍼센트)(?:이고|이며|이되|로 하되|[,，])\s[^.%]{0,20}$/);
      // "하루 요금은 최대 20,000원이다": 넘으면 막는 것이 아니라 그만큼만 받는다
      const fee = kind === "max" && !conditional && unit === "원" && /^최대/.test(whole) ? text.slice(0, m.index).match(/(요금|주차비|이용료|수수료|위약금|연체료|배송비)[은는]\s*$/)?.[1] : undefined;
      const cap = calc ? { name: calc[1] ?? "계산한 금액", base: "기준 금액", rate: Number(calc[2]), floor: kind === "min" } : fee ? { name: fee, base: "금액" } : gives ? { name: `${gives}액`, base: (rate && rate[1]) || "금액", ...(rate && { rate: Number(rate[2]) }) } : undefined;
      // "2대까지 재생할 수 있고, 3대째 재생하면 먼저 재생하던 기기가 멈춘다"
      const nth = kind === "max" && !conditional && inclusive ? after.match(new RegExp(`(?:[,，]|고|며)\\s*((\\d+|${COUNT.slice(2).join("|")})\\s*${unit}(?:째|부터|이상)[^.]*)`)) : null;
      const beyond = nth && (Number(nth[2]) || COUNT.indexOf(nth[2])) === value + 1 ? nth[1].trim() : kind === "max" && !conditional ? after.match(/(?:[,，]|고|며)\s*((?:그 ?)?(?:이후|초과분|초과하면|초과 시|넘으면|그 ?뒤|(?:시간이 )?지나면|넘기면|모두 실패하면|다 실패하면|그래도|추가(?:되는)? ?[가-힣]{0,6}(?:은|는|마다|부터는?)(?=\s))[^.]*)/)?.[1] : undefined;
      // "스탠다드 2대, 프리미엄 4대까지": 앞에 나열한 값도 같은 조건
      if (unit && /^[가-힣A-Za-z]+\s*$/.test(text.slice(0, m.index).split(/[,，]/).at(-1)!.trim()))
        for (let head = text.slice(0, m.index).replace(/[,，][^,，]*$/, ""), prev; (prev = head.match(new RegExp(`(?:^|\\s)[가-힣A-Za-z]+\\s+(${NUM})\\s*([천만억])?\\s*${unit}$`))); head = head.slice(0, prev.index).replace(/[,，]\s*$/, "")) {
          const p = head.length - prev[0].length + prev[0].lastIndexOf(prev[1]);
          if (!out.some((b) => b.at === p)) out.push({ value: toNumber(prev[1]) * (prev[2] ? SCALE[prev[2]] : 1), unit, kind, inclusive, step: 10 ** -decimals(prev[1]), text: prev[0].slice(prev[0].lastIndexOf(prev[1])).trim() + whole.match(/\s*(?:이상|이하|이내|까지|미만|초과)$/)?.[0], conditional, at: p });
        }
      // "24시간 전까지 취소하면 전액, 이후에는 50%만 환불한다"
      const otherwise = conditional ? after.match(/(?:[,，]|고|며)\s*((?:이후에는|이후엔|그 ?이후|그 ?뒤에는|그 ?뒤엔|그 ?다음에는|아니면|그렇지 않으면|그 외에는|나머지는)[^.]*)/)?.[1] : undefined;
      // "1천원 단위로 입력": 단위에 맞지 않는 값은 한 번만 확인한다
      const unitOnly = grain && step > 1 && !conditional && !cap && /단위(?:로|만)/.test(text) && !out.some((b) => b.grain) ? { grain: grain[0].trim() } : part && !conditional && !cap ? { grain: `${part[1]}분 단위` } : undefined;
      const promise = kind === "max" && !conditional && /^(분|시간|일|영업일|주)$/.test(unit) && /(이내|안에|내에)$/.test(whole) && /^에?\s+(?:[가-힣]+(?:을|를|이|가|으로|로)\s+)?(?:배송|답변|처리|환불|지급|입금|발송|회신|답장|환급)(?:한다|된다|합니다|됩니다|해야|돼야|되어야)/.test(after)
        // "보호자에게 5분 이내에 알림을 보낸다"
        || kind === "max" && !conditional && /^(초|분|시간|일|영업일)$/.test(unit) && /(이내|안|내)에?$/.test(whole) && /^에?\s+(?:[가-힣]+(?:에게|께)\s+)?(?:(?:알림|문자|안내|메일|이메일|푸시|알림톡)[을를]?\s*(?:보낸다|보냅니다|보내야|발송한다|발송합니다)|(?:알린다|알립니다|연락한다|연락합니다|통보한다))/.test(after);
      out.push({ ...unitOnly, ...(promise && { perf: true, promise }), ...((negated || fires || shows) && { event: true }), ...(cap && { cap }), ...((beyond ?? otherwise ?? uncounted) && { beyond: beyond ?? otherwise ?? uncounted }), value, unit, kind, inclusive, step: step || 1, text: subject + name, conditional, duration: duration && !conditional, ...(reach && { reach, event: true }), ...(guarantee && { guarantee }), at });
    }
  }
  // "숫자 12자리": 하한과 상한이 같은 범위
  for (const m of text.matchAll(/(\d{1,3})\s*자리(?!\s*(?:이상|이하|이내|미만|초과|까지|수))/g)) {
    if (out.some((b) => b.at === m.index)) continue;
    const base = { value: Number(m[1]), unit: "자리", inclusive: true, step: 1, text: m[0], conditional: isCondition(text.slice(m.index + m[0].length)) };
    out.push({ ...base, kind: "min", at: m.index }, { ...base, kind: "max", at: m.index + 0.5 });
  }
  out.sort((a, b) => a.at - b.at);
  if (SYSTEM_WORK.test(text) && !USER_WORK.test(text))
    for (const b of out) if (b.kind === "max" && !b.conditional && /^(ms|밀리초|초|분)$/.test(b.unit) && /(이내|안에|내에|이하)/.test(b.text)) b.perf = true;
  // "30분 안에 확인하지 않으면 10분 간격으로 3번 더 알린다": 다 알린 뒤와, 도중에 확인했을 때
  const again = text.match(/(\d+)\s*(초|분|시간|일)\s*(?:간격으로|마다)\s*(?:최대 )?(\d+)\s*(번|회)\s*(?:더|까지|추가로|재)?\s*[^.]*?(알린|알림|보낸|발송|재시도|시도|울린|전화)/);
  if (again && out.length) {
    const [, gap, unit, times, count] = again;
    (out[0].more ??= []).push(
      { label: `${times}${count} 모두 반복된 뒤`, value: `아무것도 하지 않고 ${Number(gap) * (Number(times) + 1)}${unit} 더 기다린 상태`, expected: `${gap}${unit} 간격으로 ${times}${count}까지만 반복되고 더는 일어나지 않는다` },
      { label: "반복되는 도중에 처리", value: `첫 번째 반복 뒤에 확인하거나 처리한 상태`, expected: "남은 반복이 일어나지 않는다" },
    );
  }
  // "14세 미만은 보호자 동의가 있어야 가입할 수 있다": 동의가 없을 때와, 14세부터는 없어도 되는지
  const needs = text.match(/\d\S*\s*(?:미만|이하|이상|초과)(?:인 [가-힣]+)?[은는]\s+([^.,]{2,20}?)[이가] 있어야(?:만)?\s+([^.,]{1,20}?)(할|받을|볼|쓸|살) 수 있/);
  if (needs && out.length === 1) {
    const [b] = out;
    const [, need, act, verb] = needs;
    const v = b.kind === "max" ? (b.inclusive ? b.value : b.value - b.step) : b.inclusive ? b.value : b.value + b.step;
    b.conditional = true;
    b.beyond = `${need} 없이도 ${act}${verb} 수 있다`;
    (b.more ??= []).push({ label: `${need} 없이 시도`, value: `${v}${b.unit}, ${need} 없음`, expected: `${need}${(need.charCodeAt(need.length - 1) - 0xac00) % 28 ? "이" : "가"} 없어 ${act}${verb} 수 없다` });
  }
  const best = bestOf(text);
  if (best && out.length) (out[out.length - 1].more ??= []).push(best);
  // "최소 주문 금액은 15,000원이며, 쿠폰 할인 전 금액을 기준으로 한다"
  const basis = text.match(/(?:할인|쿠폰|적립금|포인트)[^.,]{0,8}\s*(전|후|뒤)\s*(?:의 )?(?:금액|가격|결제액)[을를]?\s*기준/)?.[1];
  const least = out.find((b) => b.kind === "min" && b.unit === "원" && b.inclusive);
  if (basis && least) {
    const won = `${least.value.toLocaleString("ko-KR")}원`;
    (least.more ??= []).push({ label: `할인 ${basis === "전" ? "전" : "후"} 금액 기준`, value: `할인 전 ${won}, 할인을 받아 낼 돈은 ${won} 미만`, expected: basis === "전" ? "할인 전 금액으로 판단해 허용된다" : "할인 후 금액으로 판단해 조건에 못 미친다" });
  }
  const tier = tierOf(text);
  const first = out.find((b) => b.kind === "max" && b.beyond);
  if (tier && first) first.tier = tier;
  // "120 미만, 80 미만이면"처럼 나열한 조건은 마지막에 붙은 "이면"을 함께 쓴다
  for (let i = out.length - 2; i >= 0; i--) {
    const between = text.slice(out[i].at, out[i + 1].at);
    if (out[i + 1].conditional && /(이상|이하|초과|미만)(,|이고|이며|이거나| 또는| 및)[^,.]*$/.test(between)) out[i].conditional = true;
    // "7일 이내이고 진도율이 10% 미만이면"
    if (out[i + 1].conditional && out[i].unit !== out[i + 1].unit && /이내(이고|이면서|이며)[^,.]*$/.test(between)) out[i].conditional = true;
  }
  // 조건 사이에 다른 말이 없으면 한 묶음
  const heads: { at: number; unit: string }[] = [];
  const groups = out.map((b, i) => {
    const prev = out[i - 1];
    const joined = prev && prev.unit === b.unit && !text.slice(prev.at, b.at).replace(prev.text, "").trim();
    if (!joined) heads.push({ at: b.at, unit: b.unit });
    return heads.length - 1;
  });
  // 1분의 직전은 0분이 아니라 59초다
  for (const b of out) {
    const small = ({ 분: "초", 시간: "분" } as Record<string, string>)[b.unit];
    if (small && b.value === 1 && b.step === 1 && !b.perf && !b.promise && !b.grain && !b.beyond && !b.more && !out.some((o) => o !== b && (o.unit === b.unit || o.unit === small))) Object.assign(b, { value: 60, unit: small });
  }
  // "mileage는 선택이며 0 이상 1,000,000 이하": 앞말을 떼고 값만 남긴다
  for (const b of out) b.text = b.text.replace(/^(?:(?:필수|선택)이[며고]|이상|이하|초과|미만)\s+(?=\d)/, "");
  return out.map(({ at, ...b }, i) => {
    const forked = out.some((o) => o.unit === b.unit && out.some((x) => isFork(x, o)));
    const twin = !forked && out.some((o) => o.at !== at && o.unit === b.unit && o.kind === b.kind);
    const subject = twin ? text.slice(0, at).match(/(?<![\d가-힣A-Za-z])([가-힣A-Za-z]*[^은는이가을를\d\s])\s+$/)?.[1] : undefined;
    if (subject && !/^(최대|최소|하루|또는|및|이상|이하|초과|미만|숫자)$/.test(subject)) Object.assign(b, { subject, text: `${subject} ${b.text}` });
    // "입찰 금액은 현재가보다 1,000원 이상 높아야 한다": 1,000원이 아니라 현재가와의 차이
    const than = text.slice(0, at).match(/([가-힣A-Za-z]+보다)\s+(?:최소 |최대 )?$/)?.[1];
    const way = than && text.slice(at).match(/^\d[\d,.]*\s*[^\s\d]+(?:\s*(?:이상|이하|초과|미만|넘게|까지))?\s*(?:더 )?(높|많|크|비싸|비싼|길|늦|무거|낮|적|작|싸|싼|짧|빠르|빨라|이르|일찍|가벼)/)?.[1];
    if (than && way) {
      const word = ({ 높: "높은", 많: "많은", 크: "큰", 비싸: "비싼", 비싼: "비싼", 길: "긴", 늦: "늦은", 무거: "무거운", 낮: "낮은", 적: "적은", 작: "작은", 싸: "싼", 싼: "싼", 짧: "짧은", 빠르: "빠른", 빨라: "빠른", 이르: "이른", 일찍: "이른", 가벼: "가벼운" } as Record<string, string>)[way];
      Object.assign(b, { subject: than, tail: `${word} 값`, text: `${than} ${b.text}` });
      const base = than.slice(0, -2);
      if (b.kind === "min" && !b.conditional) (b.more ??= []).push({ label: `${base} 그대로`, value: `${base}${(base.charCodeAt(base.length - 1) - 0xac00) % 28 ? "과" : "와"} 같은 값`, expected: "조건에 못 미쳐 허용되지 않는다" });
    }
    const head = heads[groups[i]];
    const next = heads.find((h) => h.at > head.at && h.unit === b.unit);
    // "최대 4명이며, 5명 이상이면 대형 택시를 안내한다": 바로 다음 값부터의 규칙
    const over = b.kind === "max" && b.inclusive && !b.conditional ? out.find((o) => o.unit === b.unit && o.kind === "min" && o.inclusive && o.conditional && o.value === b.value + b.step) : undefined;
    // "할증된다", "수수료를 부과한다": 벗어나면 붙지 않을 뿐이라 따로 묻지 않는다
    if (b.conditional && (/(할증|가산|부과|요금이 붙|더 받|더 낸|더 내)/.test(whole) || /(지나면|경과하면|되면|\d\S* 안)$/.test(b.text) || /에는?\s[^.]*\d\s*%[을를]?\s*(?:할인|적립|우대)/.test(whole) || /(?:이며|이고),?\s[^.]*\d\s*%[을를]?\s*(?:할인|적립|우대)/.test(whole) || /(후|뒤)에?$/.test(b.text) || /면\s[^.]*(알림|알린|경보|경고음)/.test(whole) || isNegative(whole))) b.event = true;
    // "2~8℃를 유지하고 10분 이상 벗어나면 경보를 울린다"
    const off = !b.conditional && text.slice(at).match(/(?:고|며|[,，])\s+((?:[^.,]*\s)?벗어나면[^.]*)/)?.[1];
    if (off) b.beyond = off;
    if (over) b.beyond = text.slice(over.at).replace(/[\s,.]+$/, "");
    return { ...b, group: groups[i], clause: text.slice(head.at, next?.at).replace(/[\s,.]+$/, "").replace(/하고$/, "함").replace(/되고$/, "됨").replace(/이고$/, "임") };
  });
}

const fits = (v: number, b: Bound) => (b.kind === "min" ? (b.inclusive ? v >= b.value : v > b.value) : b.inclusive ? v <= b.value : v < b.value);

const RECUR = new RegExp(`(매일|매주\\s*[월화수목금토일]요일|매월\\s*\\d{1,2}일)(?:\\s*마다)?\\s*${CLOCK}에(?=[^.]*(?:초기화|갱신|리셋|마감|시작|열|닫|바뀌|바뀐|지급|발송|오픈|종료|정산))`, "g");

const clock = (v: number) => `${String(Math.floor(v / 60) % 24).padStart(2, "0")}:${String(((v % 60) + 60) % 60).padStart(2, "0")}`;

// "1시간 전까지"를 막 넘긴 때는 0시간 전이 아니라 59분 전이다
export const formatValue = (v: number, b: Pick<Bound, "step" | "unit">) => v === 0 && /^시간\s*전$/.test(b.unit) ? "59분 전" : b.unit === "시간" && b.step < 1 && Math.abs(v * 60 - Math.round(v * 60)) < 1e-3 ? [Math.floor(v + 1e-6) && `${Math.floor(v + 1e-6)}시간`, Math.round(v * 60) % 60 && `${Math.round(v * 60) % 60}분`].filter(Boolean).join(" ") || "0분" : b.unit === TODAY ? (v ? (v < 0 ? "어제" : "내일") : "오늘") : b.unit === TIME ? clock(v) : b.unit === DAY || b.unit === MOMENT ? dateText(v, b.unit === MOMENT) : `${v.toLocaleString("ko-KR", { minimumFractionDigits: decimals(String(b.step)), maximumFractionDigits: 6 })}${b.unit}`;

/** 벗어났을 때의 동작을 물어야 하는 조건만 (갈림길은 양쪽 다 정의되어 있고, 지속 시간은 벗어나는 것이 정상) */
export const openLimits = (bounds: Bound[]) => bounds.filter((b) => !b.duration && !b.perf && !b.guarantee && !b.event && !b.cap && !b.beyond && !bounds.some((o) => isFork(o, b) || (o.beyond && o.unit === b.unit && b.value === o.value + o.step)));

/** "산 날부터 1년 안에": 0년과 2년이 아니라 하루 차이로 확인한다 */
const isSpan = (b: Bound) => !b.duration && b.kind === "max" && !b.conditional && /^(년|개월)$/.test(b.unit) && Number.isInteger(b.value) && /(안에|이내|내에)/.test(b.text);

/** 조건을 벗어나는 가장 가까운 값 */
export function outsideOf(b: Bound): string | undefined {
  if (isSpan(b)) return `${b.value}${b.unit}이 지난 다음 날`;
  const v = b.kind === "min" ? (b.inclusive ? b.value - b.step : b.value) : b.inclusive ? b.value + b.step : b.value;
  return impossible(v, b) ? undefined : withSubject(formatValue(round(v, b), b), b);
}

const withSubject = (value: string, b: Bound) => `${b.subject ? `${b.subject} ` : ""}${value}${b.tail ? ` ${b.tail}` : ""}`;

const round = (v: number, b: Bound) => Number(v.toFixed(Math.max(decimals(String(b.step)), decimals(String(b.value)))));

const COUNT = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열", "열한", "열두"];

const SMALL: Record<string, [string, number]> = { km: ["m", 1000], kg: ["g", 1000], 시간: ["분", 60] };

/** "2km까지 3,000원이고 이후 500m마다 500원": 구간이 바뀌는 곳의 요금을 계산한다 */
function tierOf(text: string): Extra[] | undefined {
  const m = text.match(/(\d[\d,.]*)\s*(km|m|kg|g|시간|분)\s*까지(?:는)?\s*([\d,]+)\s*원[^.]*?(?:이후|초과|넘으면|그 ?뒤)[^.\d]*(\d[\d,.]*)\s*(km|m|kg|g|시간|분)\s*(?:마다|당)\s*([\d,]+)\s*원/);
  if (!m) return undefined;
  const small = (n: string, u: string): [number, string] => [toNumber(n) * (SMALL[u]?.[1] ?? 1), SMALL[u]?.[0] ?? u];
  const [[base, unit], [step, unit2]] = [small(m[1], m[2]), small(m[4], m[5])];
  if (unit !== unit2 || !step) return undefined;
  const [fee, add] = [toNumber(m[3]), toNumber(m[6])];
  const at = (v: number) => `${Number(v.toFixed(3)).toLocaleString("ko-KR")}${unit}`;
  const won = (n: number) => `${(fee + add * n).toLocaleString("ko-KR")}원`;
  return [
    { label: "기본 구간 끝", value: at(base), expected: `${won(0)}이다` },
    { label: "기본 구간을 막 넘음", value: at(base + 1), expected: `${won(1)} 또는 ${won(0)}. ${at(step)}를 채우지 못했을 때의 규칙대로인지 본다(정해지지 않았으면 PM 확인)` },
    { label: "추가 1구간", value: at(base + step), expected: `${won(1)}이다` },
    { label: "추가 2구간", value: at(base + step * 2), expected: `${won(2)}이다` },
  ];
}

/** "가장 높은 점수를 반영한다": 순서를 섞어 세 번 해 보면 최고·최저·마지막이 서로 다르다 */
export function bestOf(text: string): Extra | undefined {
  const m = text.match(/(?:가장\s*(높은|좋은|낮은|최근)|(최고|최저|마지막))\s*(점수|점|성적|기록|결과)[을를만이가으로]*\s*(?:최종 (?:점수|성적|기록)[으]?로\s*)?(?:반영|적용|인정|남|저장|기록|한다|된다)/);
  if (!m) return undefined;
  const how = m[1] ?? m[2];
  const score = /높은|좋은|최고/.test(how) ? 90 : /낮은|최저/.test(how) ? 70 : 80;
  return { label: "여러 번 했을 때 남는 결과", value: "70점, 90점, 80점 순서로 세 번", expected: `${score}점이 남는다(${m[1] === "최근" || m[2] === "마지막" ? "마지막" : score === 90 ? "가장 높은" : "가장 낮은"} 결과)` };
}

/** 상한에 닿는 금액 앞뒤로 계산한 결과를 확인한다: 요금 16,600원 → 4,980원, 16,700원 → 5,000원 */
function capPoints(b: Bound, { name, base, rate, floor }: NonNullable<Bound["cap"]>): BoundPoint[] {
  const won = (v: number) => `${v.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}${b.unit}`;
  const at = rate ? (b.value * 100) / rate : b.value;
  const grid = rate ? 100 : 1;
  const exact = Number.isInteger(Number(at.toFixed(6)));
  const spots = [(Math.ceil(Number((at / grid).toFixed(6))) - 1) * grid, ...(exact ? [Math.round(at)] : []), (Math.floor(Number((at / grid).toFixed(6))) + 1) * grid];
  return spots.filter((v) => v > 0).map((v) => {
    const raw = rate ? (v * rate) / 100 : v;
    const over = raw > b.value;
    const subject = `${name}${(name.charCodeAt(name.length - 1) - 0xac00) % 28 ? "이" : "가"}`;
    const value = rate ? `${base} ${won(v)}` : `계산한 ${name} ${won(v)}`;
    if (floor) return { label: `${b.text} ${over ? "넘음" : raw === b.value ? "꼭 맞음" : "모자람"} (${value})`, value, inside: true, conditional: false, expected: `${subject} ${won(Math.max(raw, b.value))}이다 (${rate}%는 ${won(raw)}${raw < b.value ? `이지만 하한 ${won(b.value)}` : ""})` };
    return { label: `${b.text} ${over ? "넘음" : raw === b.value ? "꼭 맞음" : "모자람"} (${value})`, value, inside: !over, conditional: false, expected: `${subject} ${won(Math.min(raw, b.value))}이다${rate ? ` (${rate}%는 ${won(raw)}${over ? `이지만 상한 ${won(b.value)}` : ""})` : over ? " (상한만큼만 적용)" : ""}` };
  });
}

/** 경계마다 직전·경계·직후. 같은 값이 겹치면 한 번만 만든다. */
/** 같은 값을 "이상/미만", "초과/이하"로 나눈 두 조건 */
export const isFork = (a: Bound, b: Bound) => a.unit === b.unit && a.value === b.value && a.kind !== b.kind && a.inclusive !== b.inclusive;

export function boundPoints(bounds: Bound[]): BoundPoint[] {
  const out: BoundPoint[] = [];
  for (const b of bounds) {
    if (b.perf || b.guarantee) continue;
    if (b.tier) {
      out.push(...b.tier.map((x) => ({ ...x, inside: true, conditional: false })));
      continue;
    }
    if (b.cap) {
      out.push(...capPoints(b, b.cap));
      continue;
    }
    if (b.grain) {
      const odd = formatValue(b.value + (b.kind === "min" ? 1 : -1) * (b.step > 1 ? Math.floor(b.step / 2) : b.step / 2), b);
      out.push({ label: `${b.grain}에 맞지 않는 값 (${odd})`, value: odd, inside: false, conditional: false, expected: `고를 수 없거나 저장되지 않는다(${b.grain}만 가능)` });
    }
    if (b.weekday && !b.conditional) out.push({ label: `${b.days}이 아닌 날 (${b.weekday})`, value: b.weekday, inside: false, conditional: false, expected: b.days === "평일" ? "평일이 아니므로 시간 안이어도 접수·허용되지 않거나 다음 영업일로 넘어간다" : "주말이 아니므로 시간 안이어도 접수·허용되지 않는다" });
    const other = bounds.find((o) => isFork(o, b));
    // 같은 단위의 하한·상한이 짝을 이루면(하한 ≤ 상한) 한 범위로 보고 함께 판정한다
    const pair = bounds.find((o) => o !== b && o.unit === b.unit && o.kind !== b.kind && o.conditional === b.conditional && (b.kind === "min" ? b.value <= o.value : o.value <= b.value));
    // "1년 동안"의 직전은 0년이 아니라 하루 전이고, "6개월 동안"도 5개월이 아니라 하루 전이다
    if (b.duration && Number.isInteger(b.value) && b.value > 0 && /^(년|개월|주)$/.test(b.unit)) {
      const t = `${b.value}${b.unit}`;
      for (const [name, value, inside] of [["직전", `${t}이 되기 하루 전`, true], ["경계", `${t}이 되는 날`, true], ["직후", `${t}이 지난 다음 날`, false]] as const) out.push({ label: `${b.text} ${name} (${value.replace("주이", "주가")})`, value: value.replace("주이", "주가"), inside, conditional: b.conditional, duration: true });
      continue;
    }
    // "1년이 지나면"도 0년과 2년이 아니라 하루 차이로 확인한다
    if (b.kind === "min" && b.conditional && !b.duration && /^(년|개월)$/.test(b.unit) && Number.isInteger(b.value) && b.value > 0 && /(지나|경과)/.test(b.text)) {
      const t = `${b.value}${b.unit}이`;
      for (const [name, value, inside] of [["직전", `${t} 되기 하루 전`, false], ["경계", `${t} 되는 날`, true], ["직후", `${t} 지난 다음 날`, true]] as const) out.push({ label: `${b.text} ${name} (${value})`, value: withSubject(value, b), inside, conditional: true, beyond: b.beyond });
      continue;
    }
    if (isSpan(b)) {
      const t = `${b.value}${b.unit}이`;
      for (const [name, value, inside] of [["직전", `${t} 되기 하루 전`, true], ["경계", `${t} 되는 날`, true], ["직후", `${t} 지난 다음 날`, false]] as const) out.push({ label: `${b.text} ${name} (${value})`, value: withSubject(value, b), inside, conditional: false, beyond: b.beyond });
      continue;
    }
    for (const [d, name] of [[-1, "직전"], [0, "경계"], [1, "직후"]] as const) {
      const v = round(b.value + d * b.step, b);
      if (impossible(v, b) || (b.reach && d > 0)) continue;
      const value = withSubject(formatValue(v, b), b);
      if (out.some((p) => p.value === value)) continue;
      if (other) {
        // 구간표: 값이 모든 조건에 맞는 묶음을 찾는다
        const side = bounds.find((o) => o.unit === b.unit && bounds.every((x) => x.group !== o.group || fits(v, x)));
        const name = bounds.filter((x) => side && x.group === side.group).map((x) => x.text).join(" ");
        out.push({ label: `${name || "정해지지 않은 구간"} (${value})`, value, inside: true, conditional: true, branch: side?.clause ?? "기획서에 이 값의 규칙이 없음 — PM 확인 필요" });
      } else out.push({ label: `${b.text} ${name} (${value})`, value, inside: fits(v, b) && (!pair || fits(v, pair)), conditional: b.conditional, duration: b.duration, beyond: b.beyond });
    }
    for (const x of b.more ?? []) out.push({ ...x, inside: true, conditional: false });
  }
  return out;
}
