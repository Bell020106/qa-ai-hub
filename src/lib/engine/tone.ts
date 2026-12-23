// ─────────────────────────────────────────────────────────────
// 말투 맞추기: "합니다", "해요", "함"으로 쓴 기획서도 "한다"로 쓴 것과 똑같이 읽는다
// 규칙을 고르고 글을 견줄 때만 쓴다. 화면과 TC에는 기획서에 쓴 말을 그대로 보여 준다
// ─────────────────────────────────────────────────────────────

const [NONE, N, M, B, SS] = [0, 4, 16, 17, 20];
const finalOf = (c: string) => (c.charCodeAt(0) - 0xac00) % 28;
const withFinal = (c: string, to: number) => String.fromCharCode(c.charCodeAt(0) - finalOf(c) + to);

/** 상태를 말하는 말은 "크다", "없다"이고 움직임을 말하는 말은 "받는다"이다 */
const STATE = /(?:있|없|같|좋|작|많|적|높|낮|넓|좁|길|짧)$/;
const STATE_OPEN = /(?:필요하|가능하|동일하|불가하|유효하|안전하|비싸|싸|크|다르|빠르|느리|아니|이)$/;

/** 줄기 + "ㄴ다" 또는 "는다" */
function end(stem: string) {
  const last = stem.at(-1)!;
  if (finalOf(last) === SS || STATE.test(stem)) return `${stem}다`;
  // "보입니다"의 "이"는 "5개입니다"의 "이"와 달리 움직임을 말하는 말의 일부다
  if (/(?:보|모|쌓|붙|줄|높|움직|쓰|섞|놓|덮|속|끓|들|죽|기울)이$/.test(stem)) return `${stem.slice(0, -1)}인다`;
  if (finalOf(last) !== NONE) return `${stem}는다`;
  return STATE_OPEN.test(stem) ? `${stem}다` : `${stem.slice(0, -1)}${withFinal(last, N)}다`;
}

const CASUAL: Record<string, string> = { 있어요: "있다", 없어요: "없다", 해요: "한다", 돼요: "된다", 줘요: "준다", 보여요: "보인다", 받아요: "받는다", 않아요: "않는다", 나와요: "나온다", 바뀌어요: "바뀐다", 지워져요: "지워진다", 가능해요: "가능하다", 필요해요: "필요하다", 이에요: "이다", 예요: "이다" };
const CASUAL_END = new RegExp(`(?:${Object.keys(CASUAL).sort((a, b) => b.length - a.length).join("|")})(?![가-힣])`, "g");

const convert = (s: string) =>
  s
    .replace(/([가-힣]+)습니다(?![가-힣])/g, (_, stem: string) => end(stem))
    .replace(/([가-힣]*)([가-힣])니다(?![가-힣])/g, (all, head: string, c: string) => (finalOf(c) === B ? end(head + withFinal(c, NONE)) : all))
    .replace(CASUAL_END, (x) => CASUAL[x])
    // "알림", "이름"처럼 이름으로 쓰는 말은 건드리지 않는다
    .replace(/([있없않받])음(?=\s*(?:[.)"\n]|$))/g, (_, c: string) => end(c))
    .replace(/([가-힣]*)(?<!사물|보관|우편|편지|수납)([함됨줌짐뜸뀜임옴])(?=\s*(?:[.)"\n]|$))/g, (all, head: string, c: string) => (/^(?:함|됨|줌|뀜)$/.test(c) || /(?:[워아어려]짐|보임|나옴|뜸)$/.test(head + c) ? end(head + withFinal(c, finalOf(c) === M ? NONE : finalOf(c))) : all));

/** 두 글이 같은지 견줄 때: 따옴표 안까지 맞춘다 */
export const sameTone = convert;

/** 따옴표 안은 화면에 나올 문구라 그대로 둔다 */
export const plainTone = (text: string) => text.replace(/"[^"]*"|[^"]+/g, (s) => (s[0] === '"' ? s : convert(s)));
