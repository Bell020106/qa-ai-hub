import type { Action } from "./types";

/**
 * 다른 TC의 액션을 이 TC의 테스트 데이터에 맞춘다. 검증(expect…)은 건드리지 않는다.
 * "101자"는 글자 수를, "1,000,000원"은 숫자를, "23:01"은 값 자체를 바꾼다.
 */
export function adaptActions(actions: Action[], from: string, to: string): { actions: Action[]; changed: number } {
  let changed = 0;
  const swap = swapper(from.trim(), to.trim());
  const out = actions.map((a) => {
    if (a.value === undefined || !["fill", "select"].includes(a.type)) return { ...a };
    const value = swap(a.value);
    if (value !== a.value) changed++;
    return { ...a, value };
  });
  return { actions: out, changed };
}

function swapper(from: string, to: string): (v: string) => string {
  const same = (v: string) => v;
  if (!from || !to || from === to) return same;
  const read = (s: string) => s.match(/^(-?\d[\d,]*(?:\.\d+)?)\s*(\D*)$/);
  const [a, b] = [read(from), read(to)];
  if (!a || !b || a[2] !== b[2]) return (v) => (v === from ? to : v);
  const [x, y] = [a[1], b[1]].map((s) => s.replace(/,/g, ""));
  if (/^(자|글자|자리)$/.test(a[2]))
    return (v) => ([...v].length === Number(x) ? resize([...v], Number(y)) : v);
  // 다른 숫자의 일부는 바꾸지 않는다 (10 → 11일 때 "100"은 그대로)
  return (v) => {
    for (const [old, next] of [[from, to], [a[1], b[1]], [x, y]])
      if (new RegExp(`(?<![\\d.,-])${old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\d]|[.,]\\d)`).test(v)) return v.replace(new RegExp(`(?<![\\d.,-])${old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\d]|[.,]\\d)`), next);
    return v;
  };
}

/** 앞부분을 살려 원하는 글자 수로 늘리거나 줄인다 */
const resize = (chars: string[], n: number) => (chars.length ? Array.from({ length: Math.max(0, n) }, (_, i) => chars[i % chars.length]).join("") : "가".repeat(n));
