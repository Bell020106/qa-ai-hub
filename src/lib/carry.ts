import { answerStatus } from "./answers";
import { extractBounds } from "./engine/bounds";
import { withoutLabel } from "./engine/situations";
import { sameTone } from "./engine/tone";
import { specChange } from "./specChange";
import type { Project, Question, Requirement, TestCase } from "./types";

// ─────────────────────────────────────────────────────────────
// 다시 만들 때 QA와 PM이 한 일을 이어받는다.
// 바뀌지 않은 요구사항의 답변·검수·수정·실행 액션은 그대로 두고, 바뀐 것만 새 초안으로 만든다.
// ─────────────────────────────────────────────────────────────

/** 띄어쓰기, 문장 끝 마침표, 말투("한다", "합니다")만 다른 글은 같은 글로 본다 */
export const plain = (s: string) => sameTone(s).replace(/이다(?![가-힣])/g, "다").replace(/\s+/g, "").replace(/[.。]+$/, "");

/** 요구사항 앞에 붙은 목록 제목을 글에서 모두 뺀다 */
const unlabeled = (s: string, req: string) => {
  const label = plain(req.slice(0, req.length - withoutLabel(req).length));
  return label ? s.split(label).join("") : s;
};

/** 이어 쓴 글에서 떼어 낸 한 문장인가 */
const isPart = (part: string, whole: string) => part.length >= 8 && plain(part) !== plain(whole) && plain(whole).includes(plain(part));

/** 이전 문의에 달린 답변을 새 문의로 옮긴다. 근거 요구사항까지 같을 때만 옮기고, 나머지는 다시 확인할 답변으로 남긴다. */
export function carryAnswers(prev: Question[], next: Question[], parked: Question[] = []) {
  const key = (q: Question) => `${plain(q.question)}\n${plain(q.basis ?? "")}`;
  const soft = (q: Question) => unlabeled(key(q), q.basis ?? "");
  const answered = [...prev, ...parked].filter((q) => q.answer);
  const used = new Set<Question>();
  // 문장은 그대로인데 앱이 값을 바르게 읽게 되어 물음 속의 값만 달라졌다: "30분까지"를 벗어나면 → "90분까지"를 벗어나면
  const asksBeyond = (o: Question) => !!o.basis && o.category === "경계값" && /^".+" 조건을 벗어나면/.test(o.question);
  const reread = (q: Question) => {
    const same = (list: Question[]) => list.filter((o) => asksBeyond(o) && plain(o.basis!) === plain(q.basis!));
    const old = asksBeyond(q) && same(next).length === 1 ? same(answered) : [];
    return old.length === 1 && !used.has(old[0]) ? old[0] : undefined;
  };
  for (const q of next) {
    const alike = answered.filter((o) => !used.has(o) && soft(o) === soft(q));
    const old = answered.find((o) => !used.has(o) && key(o) === key(q)) ?? (alike.length === 1 && next.filter((x) => soft(x) === soft(q)).length === 1 ? alike[0] : undefined)
      ?? answered.find((o) => !used.has(o) && plain(o.question) === plain(q.question) && isPart(q.basis ?? "", o.basis ?? ""))
      ?? reread(q);
    if (!old) continue;
    used.add(old);
    Object.assign(q, { answer: old.answer, answeredAt: old.answeredAt, status: answerStatus(q.question, old.answer) });
  }
  return answered.filter((o) => !used.has(o));
}

/** QA가 직접 넣은 문의, 바꾼 우선순위, 묻지 않기로 한 것을 다시 분석한 문의표로 옮긴다 */
export function carryChoices(prev: Question[], next: Question[], texts: string[], edited: { from: string; to: string }[] = []) {
  const key = (q: Question) => `${plain(q.question)}\n${plain(q.basis ?? "")}`;
  for (const old of prev) {
    if (old.manual) {
      const find = (s?: string) => texts.findIndex((t) => s !== undefined && plain(t) === plain(s));
      // "다섯 장"이 "일곱 장"으로 바뀐 규칙이면 바뀐 문장을 따라간다
      const at = find(old.basis) < 0 ? find(edited.find((e) => plain(e.from) === plain(old.basis ?? ""))?.to) : find(old.basis);
      const id = `Q-${String(Math.max(0, ...next.map((q) => Number(q.id.replace(/\D/g, "")) || 0)) + 1).padStart(2, "0")}`;
      next.push({ ...old, id, basis: texts[at] ?? old.basis, reqRef: at < 0 ? undefined : `REQ-${String(at + 1).padStart(3, "0")}` });
      continue;
    }
    const kept = old.sentAt && next.find((q) => key(q) === key(old));
    if (kept) kept.sentAt = old.sentAt;
    const same = (old.picked || old.status === "dropped") && next.find((q) => key(q) === key(old));
    if (!same) continue;
    if (old.picked) same.priority = same.picked = old.picked;
    if (old.status === "dropped" && !same.answer) same.status = "dropped";
  }
}

/** 앱이 기획서를 더 자세히 읽게 되면 번호가 밀린다. 문의가 근거로 적어 둔 문장을 찾아 번호를 다시 맞춘다 */
export function alignRefs(questions: Question[], texts: string[]): Question[] {
  return questions.map((q) => {
    if (!q.basis || !q.reqRef) return q;
    const same = (t?: string) => t !== undefined && plain(t) === plain(q.basis!);
    if (same(texts[Number(q.reqRef.replace(/\D/g, "")) - 1])) return q;
    // 한 규칙으로 읽던 글을 문장마다 나눴으면, 물어본 값이 들어 있는 문장을 찾는다
    const parts = texts.filter((t) => isPart(t, q.basis!));
    const part = parts.find((t) => extractBounds(t).some((b) => q.question.includes(b.text))) ?? parts[0];
    const at = texts.some(same) ? texts.findIndex(same) : part ? texts.indexOf(part) : -1;
    return at < 0 ? q : { ...q, reqRef: `REQ-${String(at + 1).padStart(3, "0")}` };
  });
}

/**
 * QA가 정한 범위와 리스크를 고친 기획서의 문장으로 옮긴다. 말투나 띄어쓰기만 바뀌었으면 그대로 두고,
 * 내용이 바뀌었으면 리스크만 옮긴다. 바뀐 규칙이 말없이 시험에서 빠지면 안 되므로 범위는 다시 정하게 한다
 */
export function carryDecisions(decisions: Project["decisions"], was: string[], now: string[]): Project["decisions"] {
  const { edited } = specChange(was, now);
  return decisions && Object.fromEntries(Object.entries(decisions).flatMap(([text, d]) => {
    const same = now.find((t) => t.trim() === text) ?? now.find((t) => plain(t) === plain(text));
    if (same) return [[same.trim(), d]];
    const to = edited.find((e) => e.from.trim() === text)?.to;
    if (!to) return [[text, d]];
    return d.risk ? [[to.trim(), { risk: d.risk }]] : [];
  }));
}

/** "최대 5개" → "최대 6개"처럼 숫자만 바뀐, 아직 답이 없는 문의 */
export function sameButNumbers(old: Question, list: Question[]) {
  const bare = (s: string) => s.replace(/\d[\d,.]*/g, "#");
  const hits = list.filter((q) => !q.answer && bare(q.question) === bare(old.question) && bare(q.basis ?? "") === bare(old.basis ?? ""));
  return hits.length === 1 ? hits[0] : undefined;
}

export type CarrySource = { tcs: TestCase[]; reqs: Pick<Requirement, "id" | "title" | "description">[] };

/** 아직 이어받지 않은 이전 TC. 설계를 다시 하면 목록에서 비우고 여기로 옮겨 둔다. */
export function stashTcs(p: Project) {
  if (p.tcs.length) p.carry = { tcs: p.tcs, reqs: (p.design?.requirements ?? []).map(({ id, title, description }) => ({ id, title, description })) };
}

export function carryTcs(source: CarrySource, next: TestCase[], reqs: Requirement[], isEdited: (t: TestCase) => boolean) {
  const textOf = (list: CarrySource["reqs"], id: string) => list.find((r) => r.id === id)?.description ?? "";
  const key = (t: TestCase, list: CarrySource["reqs"]) => [textOf(list, t.reqId), t.platform, t.depth3, t.aiSnapshot ?? ""].map(plain).join("\n");
  // 제목은 글자 수에 맞춰 잘려 말투에 따라 달라지므로, 절차를 빼고 견준다
  const loose = (t: TestCase, list: CarrySource["reqs"]) => {
    const { testData, expected, precondition, type } = JSON.parse(t.aiSnapshot || "{}") as Partial<TestCase>;
    return [textOf(list, t.reqId), t.platform, t.depth3, testData, expected, precondition, type].map((x) => plain(x ?? "")).join("\n");
  };
  const bared = (t: TestCase, list: CarrySource["reqs"]) => unlabeled(loose(t, list), textOf(list, t.reqId));
  const rest = [...source.tcs];
  /** 이전 TC 번호 → 새 번호. 결함이 같은 TC를 계속 가리키게 한다 */
  const moved: Record<string, string> = {};
  // 문장이 그대로면 TC만 달라진 것이고(예: PM 답변 반영), 아니면 고치기 전 문장이나 새 규칙이다
  const { edited } = specChange(source.reqs.map((r) => r.description), reqs.map((r) => r.description));
  const beforeOf = (id: string) => {
    const text = textOf(reqs, id);
    return source.reqs.some((r) => plain(r.description) === plain(text)) ? undefined : edited.find((e) => e.to === text)?.from ?? "";
  };
  let reviewed = 0;
  let kept = 0;

  const tcs: TestCase[] = next.map((n) => {
    let i = rest.findIndex((o) => o.origin === "ai" && key(o, source.reqs) === key(n, reqs));
    if (i < 0) i = rest.findIndex((o) => o.origin === "ai" && loose(o, source.reqs) === loose(n, reqs));
    // "- 입장권은 …"을 "1. 입장" 아래로 옮기면 "입장: 입장권은 …"이 된다. 어느 것인지 분명할 때만 잇는다
    if (i < 0) {
      const mine = bared(n, reqs);
      const hits = rest.flatMap((o, at) => (o.origin === "ai" && bared(o, source.reqs) === mine ? [at] : []));
      if (hits.length === 1 && next.filter((x) => bared(x, reqs) === mine).length === 1) i = hits[0];
    }
    if (i < 0) return { ...n, changed: true, before: beforeOf(n.reqId) };
    const [o] = rest.splice(i, 1);
    kept++;
    moved[o.id] = n.id;
    if (o.status === "reviewed") reviewed++;
    // QA가 다른 REQ로 옮긴 것이 아니라면 번호만 새 설계에 맞춘다
    return { ...o, id: n.id, reqId: n.reqId };
  });

  // QA가 직접 쓴 TC는 같은 요구사항이 남아 있으면 이어 붙이고, 없으면 삭제 목록에 보관한다.
  // AI 초안이라도 QA가 고쳤거나 메모·실행 액션을 넣은 것은 보관해 옮겨 적을 수 있게 한다.
  let parked = 0;
  let num = tcs.length;
  const add = (t: TestCase) => {
    const id = `TC-${String(++num).padStart(3, "0")}`;
    if (t.status !== "deleted") moved[t.id] = id;
    tcs.push({ ...t, id });
  };
  for (const o of rest) {
    const old = source.reqs.find((r) => r.id === o.reqId);
    const same = old && reqs.find((r) => plain(r.description) === plain(old.description));
    if (o.origin === "manual" && same) add({ ...o, reqId: same.id });
    else if (o.origin === "manual" || (o.status !== "deleted" && (isEdited(o) || o.actions.length || (o.aiNote !== undefined && o.note !== o.aiNote)))) {
      if (o.status !== "deleted") parked++;
      const from = `이전 기획서의 ${o.id}${old ? ` (${old.title})` : ""}에서 보관`;
      add({ ...o, origin: "manual", status: "deleted", reqId: same?.id ?? "", aiSnapshot: undefined, note: o.note.includes("에서 보관") ? o.note : [from, o.note].filter(Boolean).join("\n") });
    }
  }
  return { tcs, moved, summary: { kept, reviewed, changed: next.length - kept, parked, refilled: 0 } };
}
