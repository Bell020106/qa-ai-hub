export type DiffLine = { kind: "same" | "add" | "del"; text: string };

/** 줄 단위 비교 (최장 공통 부분 수열). 빈 줄은 무시한다. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split("\n").map((l) => l.trimEnd()).filter(Boolean);
  const b = after.split("\n").map((l) => l.trimEnd()).filter(Boolean);
  const len = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { out.push({ kind: "same", text: a[i++] }); j++; }
    else if (i < a.length && (j >= b.length || len[i + 1][j] >= len[i][j + 1])) out.push({ kind: "del", text: a[i++] });
    else out.push({ kind: "add", text: b[j++] });
  }
  return out;
}
