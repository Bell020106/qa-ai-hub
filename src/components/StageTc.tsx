"use client";

import { useEffect, useState } from "react";
import { Badge, Empty, Gate, RunBtn, Stat, type StageProps, type View } from "./ui";
import type { TestCase } from "@/lib/types";

type Tc = View["project"]["tcs"][number];

export function TcStage({ view, act, busy, go }: StageProps) {
  const p = view.project;
  const m = view.metrics;
  const [sel, setSel] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [showDeleted, setShowDeleted] = useState(false);

  if (!p.design) return <Empty>먼저 ② 테스트 설계를 실행하세요.</Empty>;
  const openP0 = p.analysis?.questions.filter((x) => x.priority === "P0" && x.status === "open").length ?? 0;

  if (!p.tcs.length)
    return (
      <Empty>
        <p>설계 매트릭스의 각 행을 표준 16컬럼 TC로 펼칩니다. 다른 과제에서 <b>검수 완료된 TC</b>는 정답 예시로 함께 주입됩니다.</p>
        {openP0 > 0 && <p className="callout warn small" style={{ display: "inline-block" }}>미해결 P0 문의 {openP0}건 — 경고와 함께 진행합니다.</p>}
        {!p.design.gate.passed && <p className="callout err small" style={{ display: "inline-block" }}>설계 게이트 {p.design.gate.score}점 — 100점이 아니면 생성할 수 없습니다.</p>}
        <div className="row" style={{ justifyContent: "center" }}>
          <RunBtn busy={busy} id="generateTcs" disabled={!p.design.gate.passed} onClick={() => act({ type: "generateTcs" }, "TC 생성 완료")}>③ TC 생성</RunBtn>
          {!p.design.gate.passed && <button className="btn" onClick={() => act({ type: "generateTcs", force: true }, "게이트를 무시하고 생성했습니다")}>게이트 무시하고 생성</button>}
        </div>
      </Empty>
    );

  const rows = p.tcs.filter(
    (t) =>
      (showDeleted || t.status !== "deleted") &&
      (!type || t.type === type) &&
      (!q || [t.id, t.reqId, t.depth2, t.depth3, t.steps, t.expected].join(" ").toLowerCase().includes(q.toLowerCase())),
  );
  const selected = p.tcs.find((t) => t.id === sel) ?? null;
  const drafts = p.tcs.filter((t) => t.status === "draft").length;

  return (
    <div className="col">
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h2>테스트 케이스</h2>
        <RunBtn primary={false} busy={busy} id="generateTcs" onClick={() => confirm("다시 생성하면 검수·수정 내용이 사라집니다. 계속할까요?") && act({ type: "generateTcs", force: true }, "TC를 다시 생성했습니다")}>다시 생성</RunBtn>
        <a className="btn" href={`/api/projects/${p.id}/export?type=tc-csv`}>CSV 내보내기</a>
        <RunBtn busy={busy} id="x" onClick={() => go(4)}>다음: ④ 실행 →</RunBtn>
      </div>

      <div className="grid2">
        {p.tcGate && <Gate gate={p.tcGate} title="TC 품질 게이트 (스킬 준수 검사)" />}
        <div className="grid2" style={{ gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Stat k="AI 활용률" v={`${m.utilization}%`} d={`AI ${m.aiTotal}건 중 삭제 ${m.deleted}건`} />
          <Stat k="수정률" v={`${m.editRate}%`} d={`AI 초안 대비 QA가 바꾼 TC ${m.edited}건`} />
          <Stat k="검수 완료" v={`${m.reviewed}/${p.tcs.filter((t) => t.status !== "deleted").length}`} d="검수 완료 TC는 다음 과제의 정답 TC가 됨" />
          <Stat k="QA 직접 작성" v={m.manual} d="AI가 약한 권한 매트릭스·세부 상태 등" />
        </div>
      </div>

      <div className="panel">
        <div className="row mb">
          <input style={{ maxWidth: 280 }} placeholder="검색 (ID, REQ, 절차, 기대 결과)" value={q} onChange={(e) => setQ(e.target.value)} />
          <select style={{ width: 130 }} value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">모든 유형</option>
            {["기능", "UI", "예외", "경계값", "회귀"].map((x) => <option key={x}>{x}</option>)}
          </select>
          <label className="row small" style={{ gap: 4 }}><input type="checkbox" checked={showDeleted} onChange={(e) => setShowDeleted(e.target.checked)} /> 삭제된 TC 보기</label>
          <span className="grow" />
          <button className="btn sm" onClick={() => act({ type: "addTc" }, "TC를 추가했습니다")}>+ TC 추가</button>
          <button className="btn sm primary" disabled={!drafts} onClick={() => act({ type: "setTcStatus", tcId: "*", patch: { status: "reviewed" } }, "전체 검수 완료")}>초안 {drafts}건 일괄 검수 완료</button>
        </div>
        <div className="table-wrap" style={{ maxHeight: 620 }}>
          <table>
            <thead>
              <tr><th>TC-ID</th><th>REQ</th><th>분류</th><th>유형</th><th>우선</th><th>테스트 데이터</th><th style={{ width: "26%" }}>기대 결과</th><th>실행</th><th>상태</th></tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} className={`clickable ${t.status === "deleted" ? "deleted" : ""} ${sel === t.id ? "selected" : ""}`} onClick={() => setSel(t.id)}>
                  <td className="nowrap"><b>{t.id}</b></td>
                  <td className="nowrap small">{t.reqId}</td>
                  <td className="small">{t.depth1} › {t.depth2} › <b>{t.depth3}</b></td>
                  <td><Badge k={t.type === "경계값" || t.type === "예외" ? "P1" : ""}>{t.type}</Badge></td>
                  <td className="small">{t.priority}</td>
                  <td className="small">{t.testData}</td>
                  <td className="small">{t.expected}</td>
                  <td className="small nowrap">{t.actions.length ? `액션 ${t.actions.length}` : <span className="muted">자연어</span>}</td>
                  <td className="nowrap">
                    {t.status === "reviewed" ? <Badge k="ok">검수 완료</Badge> : t.status === "deleted" ? <Badge>삭제</Badge> : <Badge>초안</Badge>}
                    {t.edited && <Badge k="accent">수정됨</Badge>}
                    {t.origin === "manual" && <Badge k="accent">QA 작성</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {selected && <TcDrawer key={selected.id} tc={selected} act={act} onClose={() => setSel(null)} reqIds={p.design.requirements.map((r) => r.id)} />}
    </div>
  );
}

const FIELDS: [keyof TestCase, string, number][] = [
  ["depth1", "대분류", 1], ["depth2", "중분류", 1], ["depth3", "소분류", 1],
  ["precondition", "사전 조건", 2], ["testData", "테스트 데이터", 2], ["steps", "테스트 절차", 5], ["expected", "기대 결과", 3], ["note", "비고", 2],
];

function TcDrawer({ tc, act, onClose, reqIds }: { tc: Tc; act: StageProps["act"]; onClose: () => void; reqIds: string[] }) {
  const [f, setF] = useState<Tc>(tc);
  useEffect(() => setF(tc), [tc]);
  const dirty = FIELDS.some(([k]) => f[k] !== tc[k]) || f.type !== tc.type || f.priority !== tc.priority || f.reqId !== tc.reqId;
  const save = () =>
    act({ type: "updateTc", tcId: tc.id, patch: { depth1: f.depth1, depth2: f.depth2, depth3: f.depth3, precondition: f.precondition, testData: f.testData, steps: f.steps, expected: f.expected, note: f.note, type: f.type, priority: f.priority, reqId: f.reqId } }, "저장했습니다");

  let original: Record<string, string> | null = null;
  try { original = tc.aiSnapshot ? JSON.parse(tc.aiSnapshot) : null; } catch {}

  return (
    <div className="drawer">
      <div className="row mb">
        <h2 className="grow">{tc.id}</h2>
        <button className="btn sm ghost" onClick={onClose}>✕ 닫기</button>
      </div>
      <div className="col">
        <div className="grid2" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
          <label className="field">REQ<select value={f.reqId} onChange={(e) => setF({ ...f, reqId: e.target.value })}>{reqIds.map((r) => <option key={r}>{r}</option>)}</select></label>
          <label className="field">유형<select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as Tc["type"] })}>{["기능", "UI", "예외", "경계값", "회귀"].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="field">우선순위<select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as Tc["priority"] })}>{["High", "Medium", "Low"].map((x) => <option key={x}>{x}</option>)}</select></label>
        </div>
        {FIELDS.map(([k, label, rows]) => (
          <label key={k} className="field">
            {label}
            {rows === 1 ? (
              <input value={String(f[k] ?? "")} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
            ) : (
              <textarea rows={rows} value={String(f[k] ?? "")} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
            )}
          </label>
        ))}
        {tc.actions.length > 0 && (
          <div>
            <b>실행 액션</b> <span className="muted small">(워커가 결정적으로 실행)</span>
            <div className="logbox" style={{ marginTop: 6 }}>{tc.actions.map((a, i) => `${i + 1}. ${a.type} ${a.target ?? ""} ${a.value !== undefined ? `"${a.value}"` : ""}`).join("\n")}</div>
          </div>
        )}
        {tc.edited && original && (
          <div className="callout small">
            <b>AI 초안 대비 변경</b>
            {Object.entries(original).filter(([k, v]) => String(tc[k as keyof Tc]) !== v).map(([k, v]) => (
              <div key={k} style={{ marginTop: 4 }}><b>{k}</b>: <s>{v}</s></div>
            ))}
          </div>
        )}
        <div className="row">
          {tc.status !== "deleted" ? (
            <button className="btn danger" onClick={() => act({ type: "setTcStatus", tcId: tc.id, patch: { status: "deleted" } }, "삭제했습니다")}>삭제</button>
          ) : (
            <button className="btn" onClick={() => act({ type: "setTcStatus", tcId: tc.id, patch: { status: "draft" } }, "복구했습니다")}>복구</button>
          )}
          <span className="grow" />
          <button className="btn" disabled={!dirty} onClick={save}>저장</button>
          {tc.status === "draft" && <button className="btn primary" onClick={async () => { if (dirty) await save(); await act({ type: "setTcStatus", tcId: tc.id, patch: { status: "reviewed" } }, "검수 완료"); }}>검수 완료</button>}
        </div>
      </div>
    </div>
  );
}
