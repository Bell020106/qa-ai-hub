// ─────────────────────────────────────────────────────────────
// 말투 맞추기: "합니다", "해요", "함"으로 쓴 기획서도 "한다"로 쓴 것과 똑같이 읽는다
// 규칙을 고르고 글을 견줄 때만 쓴다. 화면과 TC에는 기획서에 쓴 말을 그대로 보여 준다
// ─────────────────────────────────────────────────────────────

const [NONE, N, L, M, B, SS] = [0, 4, 8, 16, 17, 20];
const finalOf = (c: string) => (c.charCodeAt(0) - 0xac00) % 28;
const withFinal = (c: string, to: number) => String.fromCharCode(c.charCodeAt(0) - finalOf(c) + to);

/** 상태를 말하는 말은 "크다", "없다"이고 움직임을 말하는 말은 "받는다"이다 */
const STATE = /(?:있|없|같|좋|작|많|적|높|낮|넓|좁|길|짧)$|(?:겁|렵|깝|춥|맵|쉽|볍|롭|섭|덥|둡)$/;
const STATE_OPEN = /(?:필요하|가능하|동일하|불가하|유효하|안전하|비싸|싸|크|다르|아프|나쁘|바쁘|예쁘|고프|빠르|느리|아니|이)$/;

/** 줄기 + "ㄴ다" 또는 "는다" */
function end(stem: string) {
  const last = stem.at(-1)!;
  if (finalOf(last) === SS || STATE.test(stem)) return `${stem}다`;
  // "보입니다"의 "이"는 "5개입니다"의 "이"와 달리 움직임을 말하는 말의 일부다
  if (/(?:보|모|쌓|붙|줄|높|움직|쓰|섞|놓|덮|속|끓|들|죽|기울)이$/.test(stem)) return `${stem.slice(0, -1)}인다`;
  if (finalOf(last) !== NONE) return `${stem}는다`;
  return STATE_OPEN.test(stem) ? `${stem}다` : `${stem.slice(0, -1)}${withFinal(last, N)}다`;
}

/** "~요"로 끝나는 말 가운데 이름이거나 묻는 말, 높이는 말이라 바꾸지 않는 것 */
const NOT_CASUAL = /^(?:개|가|노래|아래|모래|어제)요$|(?:[하있없되]나|[을를까죠지세게군네데래대])요$/;
/** 줄기의 끝이 바뀌어 셈으로 되돌릴 수 없는 말 */
const IRREGULAR: Record<string, string> = { 이에: "이", 예: "이", 아니에: "아니", 켜: "켜", 펴: "펴", 모아: "모으", 담가: "담그", 잠가: "잠그", 따라: "따르", 치러: "치르", 들러: "들르", 지어: "짓", 이어: "잇", 나아: "낫", 돼: "되" };
/** "뜨거워요 → 뜨겁다": ㅂ이 사라진 말 */
const LOST_B = /(?:거|려|까|추|매|쉬|벼|로|두려|무서|더|어두)워$/;
const VOWEL: Record<number, number> = { 9: 8, 14: 13, 6: 20 }; // ㅘ→ㅗ, ㅝ→ㅜ, ㅕ→ㅣ

/** "받아요 → 받", "보여요 → 보이", "골라요 → 고르"의 줄기. 알 수 없으면 undefined */
function casualStem(word: string) {
  const known = Object.keys(IRREGULAR).filter((k) => word.endsWith(k)).sort((a, b) => b.length - a.length)[0];
  if (known) return word.slice(0, -known.length) + IRREGULAR[known];
  const [last, head] = [word.at(-1)!, word.slice(0, -1)];
  const before = head.at(-1);
  if (finalOf(last) !== NONE) return undefined;
  if (last === "해") return `${head}하`;
  if (LOST_B.test(word)) return `${head.slice(0, -1)}${withFinal(before!, B)}`;
  if (/[라러]/.test(last) && before && finalOf(before) === L) return `${head.slice(0, -1)}${withFinal(before, NONE)}르`;
  if (/[아어]/.test(last) && before) return finalOf(before) === L ? `${head.slice(0, -1)}${withFinal(before, NONE)}` : head;
  if (/[써꺼떠커]/.test(last)) return head + String.fromCharCode(last.charCodeAt(0) + (18 - 4) * 28);
  const code = last.charCodeAt(0) - 0xac00;
  const vowel = Math.floor(code / 28) % 21;
  if (VOWEL[vowel] !== undefined) return head + String.fromCharCode(last.charCodeAt(0) + (VOWEL[vowel] - vowel) * 28);
  return [0, 1, 4].includes(vowel) ? word : undefined; // 가요, 내요, 서요
}
const casual = (all: string, word: string) => {
  if (NOT_CASUAL.test(all) && !/(?:끝|만|떠|빛|일어|지)나요$/.test(all)) return all;
  const stem = casualStem(word);
  return stem ? end(stem) : all;
};

const convert = (s: string) =>
  s
    .replace(/([가-힣]+)습니다(?![가-힣])/g, (_, stem: string) => end(stem))
    .replace(/([가-힣]*)([가-힣])니다(?![가-힣])/g, (all, head: string, c: string) => (finalOf(c) === B ? end(head + withFinal(c, NONE)) : all))
    .replace(/([가-힣]+)요(?![가-힣?])/g, casual)
    // "알림", "이름"처럼 이름으로 쓰는 말은 건드리지 않는다
    .replace(/([있없않받])음(?=\s*(?:[.)"\n]|$))/g, (_, c: string) => end(c))
    .replace(/([가-힣]*)(?<!사물|보관|우편|편지|수납)([함됨줌짐뜸뀜임옴])(?=\s*(?:[.)"\n]|$))/g, (all, head: string, c: string) => (/^(?:함|됨|줌|뀜)$/.test(c) || /(?:[워아어려]짐|보임|나옴|뜸)$/.test(head + c) ? end(head + withFinal(c, finalOf(c) === M ? NONE : finalOf(c))) : all));

/** 두 글이 같은지 견줄 때: 따옴표 안까지 맞춘다 */
export const sameTone = convert;

/** 따옴표 안은 화면에 나올 문구라 그대로 둔다 */
export const plainTone = (text: string) => text.replace(/"[^"]*"|[^"]+/g, (s) => (s[0] === '"' ? s : convert(s)));
