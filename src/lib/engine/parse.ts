import { extractBounds } from "./bounds";

// ─────────────────────────────────────────────────────────────
// 기획서 읽기: 노션·컨플루언스·워드에서 붙여넣은 문서에서 요구사항 문장만 뽑는다
// ─────────────────────────────────────────────────────────────

export type ParsedSpec = {
  /** 요구사항 문장. 순서가 곧 REQ 번호 */
  reqs: string[];
  /** 요구사항마다 들어 있던 절의 이름. 절이 없으면 빈 글자 */
  areas: string[];
  /** 결론 없이 남아 있는 질문·논의 → PM 문의로 올린다 */
  open: string[];
  /** 배경·일정 같은 설명이거나 규칙으로 보기 어려워 읽지 않은 줄 → 등록 화면에서 알려 준다 */
  skipped: string[];
  /** 그 가운데 설명하는 절에 있던 것이 아니라 끝맺음이 규칙 같지 않아 넘긴 줄 */
  loose: string[];
};

const EMOJI = /[\p{Extended_Pictographic}\uFE0F\u200D]/gu;

/** 서식 기호를 걷어 낸다. 취소선으로 지운 내용은 함께 지운다. */
export const plain = (s: string) =>
  s.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\((?:https?:|\/|#|mailto:)[^)]*\)/g, "$1")
    .replace(/~~.*?~~|<(del|s)>.*?<\/\1>/g, "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/?(b|i|u|em|strong|span|mark|code)(\s[^>]*)?>/gi, "")
    .replace(/`+|\*\*|__/g, "")
    .replace(/(^|[^\w*])\*([^\s*][^*]*)\*(?!\w)/g, "$1$2")
    .replace(EMOJI, "")
    .replace(/[ \u00a0]{2,}/g, " ")
    .trim();

// 요구사항이 아니라 설명이 들어가는 절
// "일정 관리", "대여 이력 조회", "담당 강사", "배경 음악", "목적지 검색"처럼 기능 이름에 든 말은 해당하지 않는다
const PROSE = new RegExp([
  "(?:^|\\s|추진|기획|사업|도입)(?:배경|목적|개요|용어)(?:$|\\s?(?:및|과|와|[·/,(:]|정의|설명|정리|소개))",
  "참고",
  "^(?:(?:개발|추진|오픈|출시|배포|진행|프로젝트|사업|전체|예상|주요|작업|릴리스|QA|테스트|운영) ?)?일정(?:$|\\s?(?:표$|안$|및|과|[·/,(:]))",
  "(?:변경|수정|개정|문서|버전|작성|업데이트|배포) ?(?:이력|히스토리)|^(?:이력|히스토리)$",
  "^담당$|^(?:\\S+ )?담당(?:자| ?부서| ?조직| ?팀)(?:$|\\s?(?:및|정보|연락처|[·/,(:]))",
  "기대 ?효과|화면 경로|^화면$|^목차$",
].join("|"));
const EXCLUDED = /^(제외$|제외 ?(범위|사항|항목)|범위 ?(외|밖|제외)|이번.*제외|미포함|(하지|다루지) 않는|다음 (버전|분기)|차기|out of scope|non-?goals?)/i;
const OPEN = /(^질문(?: ?사항)?(?=$|[\s/·,])|^미결|^미정|논의|확인 ?필요|결정 ?필요|오픈 이슈|open questions?|^TBD)/i;
const UNDECIDED = /(미정|협의|논의 ?(중|필요|예정)|TBD|검토 ?(중|예정)|확인 ?필요)/i;

const BULLET = /^(?:\(?\d+[.)]\s|\d{1,2}-\d{1,2}[.)]\s|[ⅰ-ⅹ][.)]\s|[-–—→⇒➔+*•·‧∙ㆍ◦○●■□◆◇▶▷▪※☐☑✓✔ㅇㅁo]\s|[①-⑳]|[가-하][.)]\s|\[[A-Za-z]+-?\d+\])\s*(.+)$/;
/** "1.1 주차는 …" */
const DOTTED = /^\d{1,2}(?:[.-]\d{1,2}){1,3}[.)]?\s+(?=[가-힣"])(.+)$/;
const SENTENCE = /(다|요|함|됨|음|불가|가능|금지|필수|제공|노출|표시|이동|처리|제한|적용|확인)\.?$/;
const LOOKS_LIKE_RULE = /(다\.?$|(?<!나|가|이에|예|세)요\.?$|다\. |제공|노출|가능|불가|해야)/;

/** "환불은 없다.", "주차 불가", "1인 1매"처럼 짧아도 그 자체로 규칙인 글 */
const isShortRule = (t: string) => (t.length >= 5 && /(?:^|\s).+(?:없다|있다|한다|된다|이다|료다|않는다|[가-힣]+\s[가-힣]+다)\.?$/.test(t)) || /[가-힣] ?(?:없음|있음|불가|금지|필수|무료|유료)\.?$/.test(t) || /^(?:1인|하루|한 번에|최대|최소) ?\d+ ?[가-힣]{1,2}$/.test(t);

/** "욕설", "광고"처럼 혼자서는 요구사항이 아닌 나열 항목 */
const isItem = (t: string) => t.length <= 14 && !isShortRule(t) && !SENTENCE.test(t) && !/"/.test(t) && !extractBounds(t).length;
/** "신고 사유"처럼 아래 항목을 묶는 이름 */
const isLabel = (t: string) => t.length <= 20 && !SENTENCE.test(t) && !extractBounds(t).length;

const GENERIC_HEADER = /^(항목|구분|분류|동작|기준|규칙|내용|설명|비고|조건|값|정책|기능|상세|요구 ?사항|세부 내용)$/;

/** 기능과 관계없는 관리용 열 */
const NOISE_HEADER = /^(담당자?|작성자|우선 ?순위|(진행 ?)?상태|일정|완료 ?(일|예정일)?|날짜|버전|No\.?|번호)$/i;

const NUMBER = /^[-+]?\d[\d,.]*$/;
const CLOCK = /^\d{1,2}:\d{2}$/;

/** "최저 온도(℃) | 최고 온도(℃)" 열의 15, 28 → "온도 15℃ 이상 / 온도 28℃ 이하". "관수 시작 | 관수 종료"는 한 구간으로 잇는다 */
function limitCells(row: string[], header: string[]) {
  const [cells, heads] = [[...row], [...header]];
  heads.forEach((h, i) => {
    const unit = h?.match(/^(.*?)\s*\(([^)\d]{1,5})\)$/);
    if (unit && NUMBER.test(cells[i] ?? "")) [heads[i], cells[i]] = [unit[1], cells[i] + unit[2]];
    const m = heads[i]?.match(/^(최소|최저|하한|최대|최고|상한)(?:값|\s+(.+))?$/);
    if (m && /^[-+]?\d[\d,.]*\s*[^\d\s]{0,4}$/.test(cells[i] ?? "")) [heads[i], cells[i]] = [m[2] ?? "", `${cells[i]} ${/소|저|하/.test(m[1]) ? "이상" : "이하"}`];
  });
  heads.forEach((h, i) => {
    const name = h?.match(/^(.*?)\s*(?:시작|개시)(?: ?시[각간])?$/)?.[1];
    if (name === undefined || !CLOCK.test(cells[i] ?? "") || !CLOCK.test(cells[i + 1] ?? "") || !new RegExp(`^${name.replace(/[^가-힣\w ]/g, ".")}\\s*(종료|마감|끝)( ?시[각간])?$`).test(heads[i + 1] ?? "")) return;
    [heads[i], cells[i], cells[i + 1]] = [name, `${cells[i]}부터 ${cells[i + 1]}까지`, ""];
  });
  return [cells, heads] as const;
}

/** Given·When·Then으로 나눠 쓴 인수 조건은 합쳐야 한 규칙이 된다 */
function scenarios(lines: string[]): string[] {
  const out: string[] = [];
  let held: string[] = [];
  let [cond, then]: string[][] = [[], []];
  const join = (l: string[]) => l.reduce((a, b) => (a ? `${a}${/(?:때|면|서|고|후|뒤)$/.test(a) ? "" : ","} ${b}` : b), "");
  const flush = () => {
    out.push(...(cond.length && then.length ? [`- ${join([...cond, ...then])}`] : held));
    [held, cond, then] = [[], [], []];
  };
  for (const l of lines) {
    const m = l.match(/^\s*(?:[-*]\s+)?(?:\*\*)?(Given|When|Then|And|But)(?:\*\*)?\s*[:：]?\s+(\S.*)$/);
    if (!m || (!held.length && !/Given|When/.test(m[1])) || (then.length && /Given|When/.test(m[1]))) flush();
    if (!m || (!held.length && !/Given|When/.test(m[1]))) {
      out.push(l);
      continue;
    }
    held.push(l);
    (m[1] === "Then" || then.length ? then : cond).push(m[2].trim());
  }
  flush();
  return out;
}

/** 인사말. "감사합니다" 문구를 보여 준다는 규칙은 해당하지 않는다 */
const GREETING = /^(?:안녕하세요|안녕하십니까|감사합니다|고맙습니다|수고하세요|수고하십니다)[.!~\s]*$|^.{0,20}(?:공유|전달|송부) ?드립니다[.!]?$|^.{0,20}(?:확인|검토|참고) ?(?:부탁 ?드립니다|부탁드려요|바랍니다)[.!]?$/;
/** 앞 문장에 이어지는 말. 떼어 놓으면 무엇에 대한 규칙인지 알 수 없다 */
const FOLLOWS = /^(?:단|다만|이때|이 때|그때|이 경우|그 경우|그러면|그래서|그리고|또|또한|하지만|그러나|이후|그 ?후|이는|이를|이것|그것|여기서|왜냐하면|예를 들어)(?=[\s,])/;

/** 목록으로 나누지 않고 이어 쓴 글을 문장마다 나눈다. 따옴표나 괄호 안에서는 나누지 않는다 */
function sentences(l: string): string[] {
  const t = l.trim();
  if (!t || /^[#|>]|^\d{1,2}[.)-]|\t/.test(t) || BULLET.test(t)) return [l];
  const cut = t.split(/(?<=[다요][.!])\s+(?=[가-힣A-Za-z0-9"“])/);
  const closed = (s: string) => (s.match(/"/g)?.length ?? 0) % 2 === 0 && s.split("(").length === s.split(")").length && s.split("“").length === s.split("”").length;
  const parts = cut.reduce<string[]>((out, s) => (out.length && (FOLLOWS.test(s) || !closed(out.at(-1)!)) ? [...out.slice(0, -1), `${out.at(-1)} ${s}`] : [...out, s]), []);
  const kept = parts.filter((s) => !GREETING.test(s));
  return kept.length === 1 && kept[0] === t ? [l] : kept;
}

/** 표 한 줄 → "새싹: 하루 댓글 수 10개 / 가입 7일 이내" */
function rowText(raw: string[], names: string[]) {
  const [row, header] = limitCells(raw, names);
  // 첫 칸이 번호뿐이면 다음 칸을 이름으로 쓴다
  const skip = row.length > 1 && row[1] && /^(\d+(?:\.\d+)*|[A-Za-z]+-?\d+)?$/.test(row[0]) ? 1 : 0;
  // API 목록: "POST /v1/alerts: 알림을 등록한다"
  if (/^(GET|POST|PUT|PATCH|DELETE)$/i.test(row[skip]) && row[skip + 1]?.startsWith("/")) return `${row[skip].toUpperCase()} ${row[skip + 1]}: ${row.slice(skip + 2).filter(Boolean).join(" / ") || "호출"}`;
  const rest = row.slice(skip + 1).map((c, i) => {
    const h = header[skip + 1 + i];
    return c && c !== "-" && !NOISE_HEADER.test(h ?? "") ? (h && !GENERIC_HEADER.test(h) && !c.includes(h) ? `${h} ${c}` : c) : "";
  }).filter(Boolean);
  // "번호 | 요구사항 | 비고"처럼 첫 칸이 이미 문장이면 그대로 쓰고 나머지는 덧붙인다
  if (row[skip].length >= 8 && (SENTENCE.test(row[skip]) || !rest.length)) return row[skip] + (rest.length ? ` (${rest.join(", ")})` : "");
  return row[skip] && rest.length ? `${row[skip]}: ${rest.join(" / ")}` : "";
}

const isDivider = (l?: string) => /^\|[\s:|-]+\|?$/.test(l?.trim() ?? "") && /-/.test(l ?? "");
const cellsOf = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map(plain);

/** 엑셀·노션에서 복사한 표는 탭으로 나뉜다. 두 줄 이상 이어지면 | 표로 바꿔 같은 방법으로 읽는다. */
function tabsToTable(lines: string[]) {
  const isRow = (l?: string) => (l?.trim().split("\t").length ?? 0) > 1 && !BULLET.test(l!.trim());
  return lines.flatMap((l, i) => {
    if (!isRow(l) || (!isRow(lines[i - 1]) && !isRow(lines[i + 1]))) return [l];
    const row = `|${l.trimEnd().split("\t").join("|")}|`;
    return isRow(lines[i - 1]) ? [row] : [row, "|---|"];
  });
}

/** "문서 상태: 검토 중", "작성자: 기획팀": 문서를 관리하는 정보 */
const META = /^(?:문서 ?(?:상태|번호|버전)|작성자|작성일|검토자|승인자|기획자|(?:최종 ?)?(?:수정|변경|업데이트)일|버전)\s*[:：]/;

/** 문서가 무엇인지, 사업 목표가 무엇인지 적은 줄은 요구사항이 아니다. "목표: 하루 만 보를 채우면 …"은 기능이다 */
const ABOUT = /^(?:본|이) (?:문서|기획서|페이지)[은는] .*(?:정의한다|설명한다|다룬다|기술한다|정리한다|문서다|문서이다|목적으로 한다)\.?$|^(?:목표|목적|배경|기대 ?효과|성공 ?지표|KPI)\s*[:：](?!.*(?:면\s|수 있)).*(?:늘린다|줄인다|높인다|낮춘다|개선|달성|올린다|만든다|늘리기|줄이기|높이기)/i;

type Head = { level: number; title: string };
type Node = { text: string; indent: number; kind: "bullet" | "line" | "heading"; kids: string[]; hidden?: boolean; prefixed?: boolean; /** 짧아도 읽는다: 표의 한 줄이거나, 묶어 줄 윗줄이 없는 항목 */ keep?: boolean; path: Head[]; section: "rule" | "excluded" };

export function parseSpec(spec: string): ParsedSpec {
  const first = read(spec, true);
  return first.reqs.length ? first : read(spec, false);
}

/** 정책서를 기획서와 같은 방법으로 읽는다. 적어 둔 정책이 말없이 빠지지 않게, 규칙 같지 않은 줄도 남긴다 */
export function policyLines(policy: string): string[] {
  // "[ORD-01] 할인은 …"의 정책 번호는 문의에 그대로 보여야 하므로 목록 기호를 붙여 지킨다
  const { reqs, open, loose } = parseSpec(policy.replace(/^\s*(?=\[[^\]]+\])/gm, "- "));
  return [...reqs, ...open, ...loose].filter((l) => l.length >= 4);
}

function read(spec: string, skipProse: boolean): ParsedSpec {
  const nodes: Node[] = [];
  const open: string[] = [];
  const skipped: string[] = [];
  const loose: string[] = [];
  const lines = tabsToTable(scenarios(spec.split(/\r?\n/))).flatMap(sentences);
  // "1.5 배속으로 …"를 번호로 읽지 않도록, 같은 꼴이 두 줄 이상일 때만 번호로 본다
  const dotted = lines.filter((l) => DOTTED.test(l.trim())).length > 1;
  let section: "rule" | "excluded" | "prose" | "open" = "rule";
  // "배경"처럼 기호 없이 한 줄로 쓴 제목이 연 절인가
  let bare = false;
  let parents: Node[] = [];
  // 지금 줄이 들어 있는 절: 큰 제목부터
  let path: Head[] = [];
  const heads: Head[] = [];
  const enter = (level: number, title: string) => {
    const head = { level, title };
    heads.push(head);
    path = [...path.filter((x) => x.level < level), head];
  };
  let header: string[] = [];
  const put = (n: Omit<Node, "kids" | "section" | "path">) => {
    const node: Node = { ...n, kids: [], path, section: section === "excluded" ? "excluded" : "rule" };
    nodes.push(node);
    return node;
  };

  lines.forEach((raw, i) => {
    const l = raw.trim().replace(/^>\s?/, "").replace(/^(?:\p{Extended_Pictographic}\uFE0F?\s*)+(?=\S)/u, "");
    // 마크다운 제목, 또는 "■ 보상"처럼 기호로 시작하고 문장이 아닌 줄
    const h = l.match(/^#+\s*(.+)$/) ?? l.match(/^[■□ㅁ◆◇▶▣●]\s*(.{1,24}[^다.\s])$/)
      ?? l.match(/^(?:[Ⅰ-Ⅻ]+[.)]?|[IVX]{1,4}\.|제\s?\d{1,2}\s?장\.?)\s*(.{1,24}[^다.\s])$/);
    if (h) {
      const title = plain(h[1]).replace(/^\d+(\.\d+)*[.)]?\s*/, "").trim();
      section = PROSE.test(title) ? "prose" : EXCLUDED.test(title) ? "excluded" : OPEN.test(title) && !/자주/.test(title) ? "open" : "rule";
      enter(l.match(/^#+/)?.[0].length ?? (/^[■□ㅁ◆◇▶▣●]/.test(l) ? 5 : 2), title);
      parents = [put({ text: title, indent: -1, kind: "heading" })];
      bare = false;
      return;
    }
    // "2. 예약", "2.1 인원"처럼 번호를 붙인 제목. 이어지는 줄이 같은 번호 목록이거나 들여쓴 항목이면 제목이 아니라 목록이다
    const no = raw.search(/\S/) === 0 ? l.match(/^(\d{1,2}(?:\.\d{1,2}){0,2})[.)]?\s+(.{1,20})$/) : null;
    const after = no && lines.slice(i + 1).find((x) => x.trim());
    const deep = (s = "") => s.match(/^\d{1,2}((?:\.\d{1,2}){0,2})[.)]?\s/)?.[1].split(".").length;
    if (no && after && !/^\s/.test(after) && isLabel(plain(no[2])) && !/[|:：]/.test(no[2]) && (deep(after) ?? 9) > no[1].split(".").length) {
      const title = plain(no[2]);
      section = PROSE.test(title) ? "prose" : EXCLUDED.test(title) ? "excluded" : OPEN.test(title) && !/자주/.test(title) ? "open" : "rule";
      enter(6 + no[1].split(".").length, title);
      parents = [put({ text: title, indent: -1, kind: "heading" })];
      bare = false;
      return;
    }
    // 기호 없는 짧은 줄 바로 아래에 목록이 오면 제목으로 본다
    if (l.length <= 14 && isLabel(l) && !BULLET.test(l) && !/[|:：]/.test(l) && BULLET.test(lines.slice(i + 1).find((x) => x.trim())?.trim() ?? "")) {
      const kind = PROSE.test(l) ? "prose" : EXCLUDED.test(l) ? "excluded" : OPEN.test(l) ? "open" : "rule";
      if (kind !== "rule") [section, bare] = [kind, true];
      else if (bare) [section, bare] = ["rule", false];
      if (kind !== "rule") return;
    }
    // "2026. 12. 23.(수) / 서비스기획팀": 작성일과 부서
    if (/^\d{4}\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*(?:\d{1,2}\s*[.일]?)?\s*(?:\([월화수목금토일]\))?\s*(?:[/|,·]?\s*[가-힣A-Za-z ]{1,14}(?:팀|부|실|과|처|국|센터|본부|그룹))?$/.test(l)) return;
    if (!l) return;
    if (section === "prose" && skipProse) {
      const text = plain(l.match(BULLET)?.[1] ?? l);
      if (text && !isDivider(l)) skipped.push(text);
      return;
    }
    if (l.startsWith("|")) {
      if (isDivider(l)) return;
      if (isDivider(lines[i + 1])) return void (header = cellsOf(l));
      const text = rowText(cellsOf(l), header);
      if (text) put({ text, indent: 0, kind: "bullet", keep: true });
      return;
    }
    header = [];
    const m = l.match(BULLET) ?? (dotted ? l.match(DOTTED) : null);
    const text = plain((m ? m[1] : l).replace(/^\[[ xX✓]?\]\s*/, ""));
    if (!text) return;
    if (ABOUT.test(text) || (!m && META.test(text) && !/(?:해야|없|있|한)다\.?$/.test(text))) return;
    // 결론이 없는 줄은 요구사항으로 만들지 않고 물어본다
    const asked = text.replace(/^(?:Q\d*[.:)]|(?:TODO|FIXME)\s*[:：)]?|(?:정할 것|결정할 것|물어볼 것)\s*[:：])\s*/i, "");
    if (section !== "open" && asked.length >= 6 && (asked !== text || /\?\s*\([^)]*\)$/.test(text) || (!m && UNDECIDED.test(text) && !LOOKS_LIKE_RULE.test(text)))) return void open.push(asked);
    if (section === "open" || (/\?$/.test(text) && text.length >= 6) || (raw.trim().startsWith(">") && UNDECIDED.test(text))) {
      if (text.length >= 4) open.push(text);
      return;
    }
    if (!m) {
      const node = put({ text, indent: -1, kind: "line" });
      parents = /[:：]$/.test(text) ? [node] : [];
      return;
    }
    const indent = raw.replace(/\t/g, "    ").search(/\S/);
    parents = parents.filter((p) => p.indent < indent);
    const parent = parents.at(-1);
    const node = put({ text, indent, kind: "bullet" });
    parents.push(node);
    // "QR 입장"처럼 짧아도 묶어 줄 윗줄이 없으면 그 자체로 읽는다
    if (!parent) return void (node.keep = text.length >= 4 && /\s/.test(text));
    // 제목 바로 아래에서는 아주 짧은 것만 묶는다 ("- 회원 가입 기능"은 그 자체로 요구사항)
    if (isItem(text) && (parent.kind !== "heading" || text.length < 8)) {
      parent.kids.push(text);
      node.hidden = true;
    } else if (parent.kind !== "heading" && SENTENCE.test(parent.text) && !SENTENCE.test(text) && !/[:："]/.test(text) && extractBounds(text).length) {
      // "정해진 인원만 예약할 수 있다" 아래의 "2명 이상 6명 이하"는 윗줄의 조건이다
      parent.kids.push(text);
      node.hidden = true;
    } else if (parent.kind !== "heading" && isLabel(parent.text)) {
      // "주차" 아래의 "주차는 두 시간까지 무료다"에는 제목을 또 붙이지 않는다
      const label = parent.text.replace(/[:：]$/, "");
      if (!text.startsWith(label)) node.text = `${label}: ${text}`;
      parent.prefixed = true;
    }
  });

  // 맨 위 제목이 하나뿐이면 문서 이름이지 절이 아니다
  const top = Math.min(...heads.map((x) => x.level));
  const name = heads.length > 1 && heads[0].level === top && heads.filter((x) => x.level === top).length === 1 ? heads[0] : undefined;
  const areas: string[] = [];
  const reqs = nodes.flatMap((n) => {
    if (n.hidden && !n.kids.length) return [];
    const base = n.text.replace(/[:：]$/, "");
    let text = "";
    if (n.kind === "heading") {
      // 아래에 제 항목이 딸린 것은 따로 읽으므로 여기서 또 적지 않는다
      const own = n.kids.filter((k) => !nodes.some((x) => x.hidden && x.path === n.path && x.text === k && (x.kids.length || x.prefixed)));
      text = own.length ? `${base}: ${own.join(", ")}` : "";
    }
    else if (n.kids.length) text = isLabel(base) ? `${base}: ${n.kids.join(", ")}` : `${base.replace(/\.$/, "")} (${n.kids.join(", ")})`;
    else if (!n.prefixed && (n.text.length >= 8 || n.keep || (n.kind === "bullet" && isShortRule(n.text))) && (n.kind === "bullet" || LOOKS_LIKE_RULE.test(n.text))) text = n.text;
    if (!text) {
      // 맨 위의 문서 이름과, 아래 항목에 이름을 붙여 준 줄은 빠진 것이 아니다
      if (n.kind !== "heading" && !n.prefixed && !(n === nodes[0] && n.kind === "line") && !/[:：]$/.test(n.text)) [skipped, loose].forEach((l) => l.push(n.text));
      return [];
    }
    areas.push(n.path.find((x) => x !== name)?.title ?? "");
    return n.section === "excluded" && !/제외/.test(text) ? [`제외 범위: ${text}`] : [text];
  });
  return { reqs, areas, open, skipped, loose };
}
