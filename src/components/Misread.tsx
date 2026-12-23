"use client";

import { useMemo } from "react";
import { misread } from "@/lib/reqs";
import type { StageProps } from "./ui";

/** 예전 버전이 시각이나 금액을 잘못 읽어 만든 과제를 열면, 어느 단계에서든 알리고 다시 분석하게 한다 */
export default function Misread({ view, act, busy, go }: StageProps) {
  const p = view.project;
  const list = useMemo(() => misread(p), [p]);
  if (!list.length) return null;
  return (
    <details className="callout err small mb" role="note" aria-label="잘못 읽은 값">
      <summary>예전 버전이 기획서의 값을 잘못 읽은 요구사항이 <b>{list.length}개</b> 있습니다. 이 과제의 TC에 틀린 값이 남아 있을 수 있습니다.</summary>
      <ul style={{ margin: "8px 0", paddingLeft: 18 }}>
        {list.map(({ req, was, now }) => (
          <li key={req.id}>{req.id} {req.description}<br /><span className="muted">예전: {was.join(", ").replace("기본 조건", "읽지 못함")} → 지금: <b>{now.join(", ")}</b></span></li>
        ))}
      </ul>
      <div className="row">
        <button className="btn sm primary" disabled={!!busy} onClick={async () => { if (confirm("다시 분석하면 설계와 TC도 다시 만들어야 합니다. 바뀌지 않은 부분의 답변·검수·수정 내용은 이어받습니다. 계속할까요?") && await act({ type: "analyze" }, "다시 분석했습니다. 이어서 설계와 TC를 다시 만드세요")) go(1); }}>바르게 다시 분석</button>
        <span>그다음 ② 테스트 설계와 ③ TC를 차례로 다시 만들면 바뀝니다.</span>
      </div>
    </details>
  );
}
