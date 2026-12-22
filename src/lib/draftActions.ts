import type { Action, Requirement, TestCase } from "./types";

// 기획서 문장과 화면 요소만으로 실행 액션을 채운다. AI 키가 없어도 자동 실행할 수 있게 하기 위함이다.
// 짐작으로 채운 액션은 엉뚱한 FAIL이나 가짜 PASS를 만들므로, 문장의 모든 부분을 읽었고 요소가 하나로 정해질 때만 만든다.

interface Element { name: string; target: string; kind: "field" | "press" | "other" }
interface Screen { path: string; items: Element[] }

/** 화면 요소 정의를 화면별로 나눈다. "경로: /login" 줄이 새 화면의 시작이다 */
export function screensOf(screenMap: string): Screen[] {
  const out: Screen[] = [{ path: "/", items: [] }];
  for (const raw of screenMap.split("\n")) {
    const line = raw.trim();
    const path = line.match(/^경로:\s*(\S+)/)?.[1];
    if (path) { out.push({ path, items: [] }); continue; }
    if (!line || line.startsWith("#")) continue;
    const [target, ...rest] = line.split(/\s{2,}|\t/);
    const desc = rest.join(" ");
    const last = target.split(" >> ").pop()!;
    const role = last.match(/^role=(\w+):(.+)$/);
    const kind = role ? (/^(button|link|tab|menuitem)$/.test(role[1]) ? "press" : "other") : /^(label|placeholder)=/.test(last) ? (/입력란/.test(desc) && !/직접 입력 불가|\((date|time|month|week|datetime-local|number)\)/.test(desc) ? "field" : "other")
      : /—\s*(버튼|링크)/.test(desc) ? "press" : /—\s*입력란(?!\s*\()/.test(desc) ? "field" : "other";
    out.at(-1)!.items.push({ target, kind, name: plain(role?.[2] ?? last.match(/^(?:label|placeholder)=(.+)$/)?.[1] ?? desc.split(" — ")[0]) });
  }
  return out.filter((s) => s.items.length);
}

const plain = (s: string) => s.replace(/["“”'‘’\s*:]/g, "").toLowerCase();
const NUM: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10 };
const SUBMIT = /^(찾기|검색|조회|확인|저장|등록|보내기|전송|로그인|제출|신청|가입|추가|적용|완료)(하기)?$/;

/** 이름이 문장 조각의 끝과 똑같은 것. "아래의 찾기" → 찾기. 둘 이상이면 고르지 않는다 */
function named(items: Element[], phrase: string) {
  const words = phrase.replace(/\s*(?:버튼|링크|탭|메뉴|아이콘)$/, "").split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    const hits = items.filter((e) => e.name && e.name === plain(words.slice(i).join(" ")));
    if (hits.length) return hits.length === 1 ? hits[0] : undefined;
  }
}

/** 입력하는 조각에서 넣을 값. 무엇을 넣어야 할지 모르면 undefined */
function valueOf(part: string): string | undefined {
  if (/(비우|비운|비워|입력하지 않|아무것도)/.test(part)) return "";
  const quoted = part.match(/["“]([^"”]+)["”][을를]?\s*(?:입력|적|넣)/)?.[1];
  if (quoted) return quoted;
  const n = part.match(/(\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(?:글자|자)(?:만|를)?\s*(이상|이하|미만|초과|넘게|보다 적게)?(?:으로|만)?\s*(?:입력|적|넣)/);
  if (!n) return undefined;
  const at = NUM[n[1]] ?? Number(n[1]);
  const len = /미만|적게/.test(n[2] ?? "") ? at - 1 : /초과|넘게/.test(n[2] ?? "") ? at + 1 : at;
  return len >= 0 && len <= 5000 ? "가".repeat(len) : undefined;
}

function draftOn(screen: Screen, when: string, message: string): Action[] | undefined {
  const fields = screen.items.filter((e) => e.kind === "field");
  const buttons = screen.items.filter((e) => e.kind === "press");
  // 문구가 처음부터 화면에 있으면 눌러서 나온 것인지 알 수 없다
  if (screen.items.some((e) => e.name.includes(plain(message)))) return undefined;
  const actions: Action[] = [{ type: "goto", target: screen.path }, { type: "expectHidden", target: `text=${message}` }];
  let typed: Element | undefined;
  let pressed = false;
  const fill = (field: Element, value: string) => { actions.push({ type: "fill", target: field.target, value }); typed = field; };
  for (const part of when.split(/(?<=[가-힣])고\s+|\s(?:뒤|후|다음)에?\s+/).map((x) => x.trim()).filter(Boolean)) {
    const press = part.match(/^(.+?)[을를]\s*(?:누르|눌러|누른|클릭하|클릭한|탭하|탭한)면?$/);
    if (press) {
      const button = named(buttons, press[1]);
      if (!button) return undefined;
      actions.push({ type: "click", target: button.target });
      pressed = true;
    } else if (/^(?:찾는|검색한|검색하는|조회한)\s*\S+(?:\s\S+)?[이가]\s*(?:하나도\s*)?없으면$|^(?:검색\s*|조회\s*)?결과가\s*(?:하나도\s*)?없으면$/.test(part)) {
      if (fields.length !== 1) return undefined;
      fill(fields[0], "없는값zqx");
    } else if (/(입력|적|넣|비우|비운|비워)/.test(part)) {
      const value = valueOf(part);
      const hits = fields.filter((e) => e.name && plain(part).includes(e.name));
      const field = hits.length === 1 ? hits[0] : !hits.length && fields.length === 1 && !/^\S+[을를에]\s/.test(part) ? fields[0] : undefined;
      if (value === undefined || !field) return undefined;
      fill(field, value);
    } else return undefined;
  }
  if (typed && !pressed) {
    const submit = buttons.filter((e) => SUBMIT.test(e.name));
    if (submit.length > 1) return undefined;
    actions.push(submit.length ? { type: "click", target: submit[0].target } : { type: "press", target: typed.target, value: "Enter" });
  } else if (!pressed) return undefined;
  return [...actions, { type: "expectVisible", target: `text=${message}` }];
}

/** "새로고침을 누르면 "방금 갱신됨"이 나온다" → 열기, 클릭, 문구 확인 */
export function draftActions(tc: TestCase, reqs: Pick<Requirement, "id" | "description">[], screens: Screen[]): Action[] | undefined {
  if (tc.platform !== "Web" || tc.actions.length || tc.status === "deleted") return undefined;
  // "1글자" 같은 경계값 TC는 그 글자 수를 넣는다
  const letters = tc.testData.match(/^(\d+)(?:글자|자)$/)?.[1];
  if (!letters && !["기본 흐름", "UI"].includes(tc.depth3)) return undefined;
  const text = reqs.find((r) => r.id === tc.reqId)?.description.trim() ?? "";
  const m = text.match(/^(.+?면)[,\s]+(?:화면에\s*|바로\s*)?["“]([^"”]+)["”]\s*(?:문구|안내|메시지|안내 문구)?[이가을를라]?고?\s*(?:나온다|나타난다|보인다|표시된다|표시한다|뜬다|띄운다|보여 준다|안내한다|노출된다|노출한다)\.?$/);
  if (!m || !tc.expected.includes(`"${m[2]}"`)) return undefined;
  let when = m[1];
  if (letters) {
    // 문구가 안 나와야 하는 값은 채우지 않는다. 늦게 나오는 문구를 놓치면 가짜 PASS가 된다
    if (tc.expected.includes("문구 없이")) return undefined;
    when = when.replace(/(\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(?:글자|자)(?:만|를)?\s*(?:이상|이하|미만|초과|넘게|보다 적게)?(?:으로|만)?\s*(?=입력|적|넣)/, `${letters}글자 `);
    if (!when.includes(`${letters}글자 `)) return undefined;
  }
  const found = screens.flatMap((s) => draftOn(s, when, m[2]) ?? []);
  // 맞는 화면이 둘 이상이면 어느 화면인지 알 수 없다
  return found.filter((a) => a.type === "goto").length === 1 ? found : undefined;
}
