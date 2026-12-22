/** 두 글자씩 겹치는 정도 (0~1) */
function alike(a: string, b: string) {
  const pairs = (s: string) => { const t = s.replace(/[\s.。]/g, ""); return Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2)); };
  const [x, y] = [pairs(a), pairs(b)];
  const left = [...y];
  const hits = x.filter((p) => { const i = left.indexOf(p); if (i >= 0) left.splice(i, 1); return i >= 0; }).length;
  return x.length + y.length ? (2 * hits) / (x.length + y.length) : 0;
}

/** 기획서를 고치기 전후의 요구사항을 견준다. "3번 틀리면"이 "5번 틀리면"이 된 것은 사라지고 생긴 것이 아니라 바뀐 것이다. */
export function specChange(was: string[], now: string[]) {
  const gone = was.filter((t) => !now.includes(t));
  const come = now.filter((t) => !was.includes(t));
  // 앞 문장이 그대로인 자리에서 바뀌었으면 "마치면 바꿀 수 없다"가 "마친 뒤에도 바꿀 수 있다"로 뒤집힌 것도 같은 규칙으로 본다
  const before = (list: string[], t: string) => list[list.indexOf(t) - 1];
  const near = (from: string, to: string) => (before(was, from) === before(now, to) ? 0.2 : 0);
  const pairs = gone.flatMap((from) => come.map((to) => ({ from, to, score: alike(from, to) + near(from, to) }))).filter((p) => p.score >= 0.5).sort((a, b) => b.score - a.score);
  const edited: { from: string; to: string }[] = [];
  for (const { from, to } of pairs) if (!edited.some((e) => e.from === from || e.to === to)) edited.push({ from, to });
  edited.sort((a, b) => now.indexOf(a.to) - now.indexOf(b.to));
  const fresh = come.filter((t) => !edited.some((e) => e.to === t));
  const lost = gone.filter((t) => !edited.some((e) => e.from === t));
  const parts = ([[edited.length, "바뀌고", "바뀝니다"], [fresh.length, "새로 생기고", "새로 생깁니다"], [lost.length, "사라지고", "사라집니다"]] as const).filter(([n]) => n);
  const same = `요구사항 ${now.length - come.length}개는 그대로`;
  const summary = parts.length ? `${same}, ${parts.map(([n, and, end], i) => `${n}개는 ${i === parts.length - 1 ? end : and}`).join(", ")}.` : `${same}입니다.`;
  return { summary, edited, come: fresh, gone: lost };
}
