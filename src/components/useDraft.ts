"use client";

import { useEffect, useRef, useState } from "react";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * 서버 값을 편집하는 초안. 실행 중에는 화면이 1.5초마다 새로고침되므로,
 * 새 값이 와도 QA가 고친 칸은 지키고 나머지만 새 값으로 바꾼다.
 * 저장할 때는 commit으로 감싸면 서버가 다듬은 값으로 맞춘다.
 * 다른 창에서 고친 칸을 덮어쓰지 않도록, 내가 고친 칸(patch)과 그 칸의 고치기 전 값(was)만 넘긴다.
 */
export function useDraft<T extends object>(value: T) {
  const base = useRef(value);
  // 고치는 사이에 다른 창이 바꾼 칸은, 내가 고치기 시작할 때 본 값. 저장할 때 이 값을 보내야 서버가 겹친 것을 안다
  const held = useRef<Partial<T>>({});
  // 겹쳤다고 알린 직후 새로 불러온 값은 QA가 본 것으로 친다
  const told = useRef(0);
  const [draft, setDraft] = useState(value);
  const key = JSON.stringify(value);
  useEffect(() => {
    const old = base.current;
    base.current = value;
    const known = Date.now() - told.current < 5000;
    setDraft((cur) => {
      const next = { ...value };
      for (const k of Object.keys({ ...old, ...cur }) as (keyof T)[]) {
        if (same(cur[k], old[k])) { delete held.current[k]; continue; }
        next[k] = cur[k];
        if (known) delete held.current[k];
        else if (!(k in held.current) && !same(old[k], value[k])) held.current[k] = old[k];
      }
      return next;
    });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = async (save: (patch: Partial<T>, was: Partial<T>) => Promise<boolean>) => {
    const before = base.current;
    const [patch, was]: Partial<T>[] = [{}, {}];
    for (const k of Object.keys(draft) as (keyof T)[]) if (!same(draft[k], before[k])) [patch[k], was[k]] = [draft[k], k in held.current ? held.current[k] : before[k]];
    base.current = draft;
    const ok = await save(patch, was);
    held.current = {};
    if (!ok) [base.current, told.current] = [before, Date.now()];
    return ok;
  };
  return [draft, setDraft, commit] as const;
}
