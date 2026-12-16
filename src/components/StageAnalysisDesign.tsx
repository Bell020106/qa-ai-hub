"use client";

import { useState } from "react";
import { Badge, Empty, Gate, RunBtn, type StageProps } from "./ui";
import type { Question } from "@/lib/types";

// ── 기획서 원문 + 실행 설정 ────────────────────────────────────
export function SpecStage({ view, act, busy }: StageProps) {
  const p = view.project;
  const [targetUrl, setTargetUrl] = useState(p.targetUrl);
  const [screenMap, setScreenMap] = useState(p.screenMap);
  return (
    <div className="col">
      <div className="grid2">
        <div className="panel">
          <div className="panel-head"><h3>기획서</h3></div>
          <pre style={{ whiteSpace: "pre-wrap", margin: 0, maxHeight: 460, overflow: "auto" }}>{p.spec}</pre>
        </div>
        <div className="panel">
          <div className="panel-head"><h3>도메인 마스터 정책</h3></div>
          <pre style={{ whiteSpace: "pre-wrap", margin: 0, maxHeight: 460, overflow: "auto" }}>{p.policy || "(등록된 정책 없음)"}</pre>
        </div>
      </div>
      <div className="panel col">
        <h3>실행 설정</h3>
        <label className="field">테스트 대상 URL<input value={targetUrl} onChange={(e) => setTargetUrl(e.target.value)} placeholder="https://staging.example.com" /></label>
        <label className="field">화면 요소 정의 <span className="hint">data-testid 목록. Claude 엔진이 TC를 만들 때 실행 액션까지 채우는 데 씁니다.</span>
          <textarea rows={6} value={screenMap} onChange={(e) => setScreenMap(e.target.value)} />
        </label>
        <div className="row"><span className="grow" /><RunBtn busy={busy} id="updateSettings" onClick={() => act({ type: "updateSettings", fields: { targetUrl, screenMap } }, "저장했습니다")}>저장</RunBtn></div>
      </div>
    </div>
  );
}

// ── ① 요구사항 분석 / PM 문의표 ─────────────────────────────────
export function AnalysisStage({ view, act, busy, go }: StageProps) {
  const p = view.project;
  const a = p.analysis;
  const [filter, setFilter] = useState<"all" | "open">("all");

  if (!a)
    return (
      <Empty>
        <p>기획서와 도메인 정책을 대조해 <b>정책 갭</b>과 <b>PM 문의표(P0/P1/P2)</b>를 만듭니다.</p>
        <RunBtn busy={busy} id="analyze" onClick={() => act({ type: "analyze" }, "요구사항 분석 완료")}>① 요구사항 분석 실행</RunBtn>
      </Empty>
    );

  const qs = a.questions.filter((q) => filter === "all" || q.status === "open");
  const count = (pr: string) => a.questions.filter((q) => q.priority === pr).length;
  const openP0 = a.questions.filter((q) => q.priority === "P0" && q.status === "open").length;

  return (
    <div className="col">
      <div className="panel">
        <div className="panel-head">
          <h2>요구사항 분석 결과</h2>
          <RunBtn primary={false} busy={busy} id="analyze" onClick={() => confirm("다시 분석하면 설계·TC가 초기화됩니다. 계속할까요?") && act({ type: "analyze" }, "다시 분석했습니다")}>다시 분석</RunBtn>
          <RunBtn busy={busy} id="design" onClick={() => go(2)}>다음: ② 테스트 설계 →</RunBtn>
        </div>
        <p style={{ marginTop: 0 }}>{a.summary}</p>
        <div className="grid2">
          <div>
            <h3 className="mb" style={{ marginBottom: 6 }}>핵심 요구사항</h3>
            <ul style={{ margin: 0, paddingLeft: 18 }}>{a.keyRequirements.map((k) => <li key={k}>{k}</li>)}</ul>
          </div>
          <div>
            <h3 style={{ marginBottom: 6 }}>정책 대조 갭 <Badge k="P1">{a.policyGaps.length}</Badge></h3>
            <ul style={{ margin: 0, paddingLeft: 18 }}>{a.policyGaps.length ? a.policyGaps.map((g) => <li key={g}>{g}</li>) : <li className="muted">없음</li>}</ul>
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>PM 문의표</h2>
          <Badge k="P0">P0 {count("P0")}</Badge><Badge k="P1">P1 {count("P1")}</Badge><Badge k="P2">P2 {count("P2")}</Badge>
          <select style={{ width: 130 }} value={filter} onChange={(e) => setFilter(e.target.value as "all" | "open")}>
            <option value="all">전체</option><option value="open">미답변만</option>
          </select>
          <a className="btn sm" href={`/api/projects/${p.id}/export?type=questions-csv`}>CSV 내보내기</a>
        </div>
        {openP0 > 0 && <div className="callout warn small mb">P0 문의 {openP0}건이 미해결입니다. 답변 없이 TC를 생성하면 해당 REQ는 '보류'로 설계되고 경고와 함께 넘어갑니다.</div>}
        <div className="table-wrap">
          <table>
            <thead><tr><th>ID</th><th>우선</th><th>분류</th><th>REQ</th><th style={{ width: "34%" }}>문의</th><th>근거</th><th style={{ width: "22%" }}>PM 답변</th></tr></thead>
            <tbody>{qs.map((q) => <QuestionRow key={q.id} q={q} act={act} />)}</tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function QuestionRow({ q, act }: { q: Question; act: StageProps["act"] }) {
  const [v, setV] = useState(q.answer ?? "");
  const dirty = v !== (q.answer ?? "");
  return (
    <tr>
      <td className="nowrap">{q.id}</td>
      <td><Badge k={q.priority}>{q.priority}</Badge></td>
      <td className="nowrap small">{q.category}</td>
      <td className="nowrap small">{q.reqRef ?? "-"}</td>
      <td><b>{q.question}</b></td>
      <td className="small muted">{q.reason}</td>
      <td>
        <textarea rows={2} value={v} onChange={(e) => setV(e.target.value)} placeholder="답변 기록" />
        <div className="row" style={{ marginTop: 4 }}>
          {q.status === "answered" ? <Badge k="ok">답변 완료</Badge> : <Badge>미답변</Badge>}
          <span className="grow" />
          {dirty && <button className="btn sm primary" onClick={() => act({ type: "answerQuestion", qid: q.id, answer: v }, "답변 저장")}>저장</button>}
        </div>
      </td>
    </tr>
  );
}

// ── ② 테스트 설계 ────────────────────────────────────────────
export function DesignStage({ view, act, busy, go }: StageProps) {
  const p = view.project;
  const d = p.design;
  if (!p.analysis) return <Empty>먼저 ① 요구사항 분석을 실행하세요.</Empty>;
  if (!d)
    return (
      <Empty>
        <p>기획서만으로 TC를 쓰면 UI 상태 조합·경계값이 빠집니다.<br />먼저 <b>요구사항 인벤토리 → TC 설계 매트릭스 → 수량 예산</b>을 만들고 자동 검사합니다.</p>
        <RunBtn busy={busy} id="design" onClick={() => act({ type: "design" }, "테스트 설계 완료")}>② 테스트 설계 실행</RunBtn>
      </Empty>
    );
  const planned = d.matrix.reduce((s, m) => s + m.planned, 0);
  return (
    <div className="col">
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h2>테스트 설계</h2>
        <RunBtn primary={false} busy={busy} id="design" onClick={() => confirm("다시 설계하면 TC가 초기화됩니다. 계속할까요?") && act({ type: "design" }, "다시 설계했습니다")}>다시 설계 (PM 답변 반영)</RunBtn>
        <RunBtn busy={busy} id="x" disabled={!d.gate.passed} onClick={() => go(3)}>다음: ③ TC 생성 →</RunBtn>
      </div>
      <Gate gate={d.gate} title="설계 게이트 (통과해야 TC 생성 가능)" />

      <div className="panel">
        <div className="panel-head"><h3>요구사항 인벤토리</h3><span className="muted small">{d.requirements.length}개 REQ</span></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>REQ-ID</th><th>제목</th><th>범위</th><th>리스크</th><th>조건</th><th>기대 결과</th></tr></thead>
            <tbody>
              {d.requirements.map((r) => (
                <tr key={r.id} style={r.scope === "보류" || r.scope === "제외" ? { opacity: 0.6 } : undefined}>
                  <td className="nowrap">{r.id}</td>
                  <td><b>{r.title}</b><div className="small muted">{r.description}</div></td>
                  <td><Badge k={r.scope === "진행" ? "accent" : r.scope === "회귀" ? "ok" : ""}>{r.scope}</Badge></td>
                  <td><Badge k={r.risk}>{r.risk}</Badge></td>
                  <td className="small">{r.conditions.join(" · ")}</td>
                  <td className="small">{r.expected}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid2">
        <div className="panel">
          <div className="panel-head"><h3>TC 설계 매트릭스</h3><span className="muted small">REQ × 축 × 플랫폼 · 계획 {planned}건</span></div>
          <div className="table-wrap" style={{ maxHeight: 420 }}>
            <table>
              <thead><tr><th>REQ</th><th>축</th><th>플랫폼</th><th>TC</th><th>비고</th></tr></thead>
              <tbody>
                {d.matrix.map((m, i) => (
                  <tr key={i}><td className="nowrap">{m.reqId}</td><td><Badge k={m.axis === "경계값" || m.axis === "예외" ? "P1" : ""}>{m.axis}</Badge></td><td>{m.platform}</td><td>{m.planned}</td><td className="small">{m.note}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="panel">
          <div className="panel-head"><h3>TC 수량 예산</h3></div>
          {d.budget.map((b) => (
            <div key={b.platform} className="mb">
              <div className="row"><b>{b.platform}</b><span className="grow" /><span>계획 {d.matrix.filter((m) => m.platform === b.platform).reduce((s, m) => s + m.planned, 0)} / 예상 {b.estimated} / 상한 {b.cap}</span></div>
              <div className="bar" style={{ margin: "6px 0" }}><span style={{ width: `${Math.min(100, (b.estimated / b.cap) * 100)}%`, background: "var(--accent)" }} /></div>
              <div className="small muted">{b.rationale}</div>
            </div>
          ))}
          <h3 style={{ marginTop: 16, marginBottom: 6 }}>리스크 등급</h3>
          <div className="small muted">R1 금액·결제·권한 / R2 상태·제한 조건 / R3 일반 기능 / R4 UI 노출. R1은 경계값·예외 축이 반드시 있어야 게이트를 통과합니다.</div>
        </div>
      </div>
    </div>
  );
}
