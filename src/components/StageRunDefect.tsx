"use client";

import { useEffect, useState } from "react";
import { Badge, Empty, RunBtn, Stat, type StageProps } from "./ui";
import { fmtTime } from "./api";
import type { Defect, RunResult } from "@/lib/types";

const VERDICT: Record<string, string> = {
  confirmed: "QA 확인",
  "false-fail": "오판 (결함 아님)",
  "reclassified-pass": "재분류 → PASS",
  "reclassified-fail": "재분류 → FAIL",
};

// ── ④ 실행 ──────────────────────────────────────────────────
export function RunStage({ view, act, busy, go }: StageProps) {
  const p = view.project;
  const [runId, setRunId] = useState<string | null>(null);
  const [selTc, setSelTc] = useState<string | null>(null);
  const run = p.runs.find((r) => r.id === runId) ?? p.runs[0];
  useEffect(() => setSelTc(null), [run?.id]);

  if (!p.tcs.length) return <Empty>먼저 ③ TC를 생성하세요.</Empty>;
  const live = p.tcs.filter((t) => t.status !== "deleted");
  const withActions = live.filter((t) => t.actions.length).length;
  const active = p.runs.some((r) => r.status === "queued" || r.status === "running");

  return (
    <div className="col">
      <div className="panel">
        <div className="panel-head">
          <h2>테스트 실행</h2>
          <RunBtn busy={busy} id="startRun" disabled={active} onClick={() => act({ type: "startRun" }, "실행을 요청했습니다 — 워커가 가져갑니다")}>
            ▶ TC {live.length}건 실행
          </RunBtn>
        </div>
        <div className="row small">
          <span>대상: <b>{p.targetUrl || "(미설정 — 기획서 탭에서 입력)"}</b></span>
          <span className="muted">· 결정적 액션 {withActions}건 / 자연어 {live.length - withActions}건 {view.env.claude ? "(AI 에이전트가 실행)" : "(API 키가 없으면 BLOCKED)"}</span>
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>
          실행은 QA PC의 워커(<code>npm run worker</code>)가 서버에서 잡을 가져가 Playwright로 수행합니다. <code>npm run dev</code>는 서버와 워커를 함께 띄웁니다.
        </p>
      </div>

      {!run ? (
        <Empty>아직 실행 기록이 없습니다.</Empty>
      ) : (
        <>
          <div className="row">
            <b>실행 기록</b>
            <select style={{ width: 300 }} value={run.id} onChange={(e) => setRunId(e.target.value)}>
              {p.runs.map((r) => <option key={r.id} value={r.id}>{fmtTime(r.createdAt)} · {r.status} · {r.results.length}/{r.tcIds.length}</option>)}
            </select>
            {run.workerId && <span className="muted small">워커 {run.workerId}</span>}
          </div>
          <RunSummary results={run.results} total={run.tcIds.length} status={run.status} error={run.error} startedAt={run.startedAt} finishedAt={run.finishedAt} />
          <div className="grid2" style={{ gridTemplateColumns: "1.3fr 1fr", alignItems: "start" }}>
            <div className="table-wrap">
              <table>
                <thead><tr><th>TC</th><th>결과</th><th>원인</th><th>QA 판정</th></tr></thead>
                <tbody>
                  {run.tcIds.map((id) => {
                    const r = run.results.find((x) => x.tcId === id);
                    return (
                      <tr key={id} className={`clickable ${selTc === id ? "selected" : ""}`} onClick={() => r && setSelTc(id)}>
                        <td className="nowrap"><b>{id}</b><div className="small muted">{p.tcs.find((t) => t.id === id)?.depth3}</div></td>
                        <td>{r ? <Badge k={r.status}>{r.status}</Badge> : run.status === "running" ? <span className="spin" /> : <span className="muted">대기</span>}</td>
                        <td className="small">{r?.status === "PASS" ? <span className="muted">{(r.durationMs / 1000).toFixed(1)}초</span> : r?.message}</td>
                        <td className="nowrap small">{r?.verdict ? <Badge k="accent">{VERDICT[r.verdict]}</Badge> : r && r.status !== "PASS" ? <span className="muted">판정 필요</span> : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ResultDetail key={selTc ?? "none"} r={run.results.find((x) => x.tcId === selTc)} runId={run.id} act={act} />
          </div>
          {run.status === "done" && run.results.some((r) => r.status === "FAIL") && (
            <div className="row"><span className="grow" /><button className="btn primary" onClick={() => go(5)}>⑤ 결함 리포트 검토 →</button></div>
          )}
        </>
      )}
    </div>
  );
}

function RunSummary({ results, total, status, error, startedAt, finishedAt }: { results: RunResult[]; total: number; status: string; error?: string; startedAt?: string; finishedAt?: string }) {
  const c = (s: string) => results.filter((r) => r.status === s).length;
  const pct = (n: number) => `${(n / Math.max(1, total)) * 100}%`;
  const secs = startedAt && finishedAt ? ((+new Date(finishedAt) - +new Date(startedAt)) / 1000).toFixed(1) : null;
  const executed = results.filter((r) => r.status !== "BLOCKED").length;
  return (
    <div className="col">
      {status === "queued" && <div className="callout warn small">워커를 기다리는 중입니다. 워커가 꺼져 있다면 터미널에서 <code>npm run worker</code>를 실행하세요.</div>}
      {status === "error" && <div className="callout err small">실행 오류: {error}</div>}
      <div className="bar">
        <span style={{ width: pct(c("PASS")), background: "var(--pass)" }} />
        <span style={{ width: pct(c("FAIL")), background: "var(--fail)" }} />
        <span style={{ width: pct(c("BLOCKED")), background: "var(--block)" }} />
      </div>
      <div className="grid4">
        <Stat k="PASS" v={<span style={{ color: "var(--pass)" }}>{c("PASS")}</span>} d={`전체 ${total}건`} />
        <Stat k="FAIL" v={<span style={{ color: "var(--fail)" }}>{c("FAIL")}</span>} d="결함 초안 자동 생성" />
        <Stat k="BLOCKED" v={<span style={{ color: "var(--block)" }}>{c("BLOCKED")}</span>} d="QA가 재분류" />
        <Stat k="순수행률" v={`${results.length ? Math.round((executed / results.length) * 100) : 0}%`} d={secs ? `소요 ${secs}초 · TC당 ${(Number(secs) / Math.max(1, results.length)).toFixed(1)}초` : "BLOCKED 제외 비율"} />
      </div>
    </div>
  );
}

function ResultDetail({ r, runId, act }: { r?: RunResult; runId: string; act: StageProps["act"] }) {
  if (!r) return <div className="panel empty small">왼쪽에서 결과를 선택하면 증적(스크린샷·로그)을 볼 수 있어요.</div>;
  const options: RunResult["verdict"][] = r.status === "FAIL" ? ["confirmed", "false-fail"] : r.status === "BLOCKED" ? ["reclassified-pass", "reclassified-fail"] : [];
  return (
    <div className="panel col">
      <div className="row"><h3 className="grow">{r.tcId}</h3><Badge k={r.status}>{r.status}</Badge><span className="small muted">{r.mode === "agent" ? "AI 에이전트 실행" : r.mode === "actions" ? "결정적 액션 실행" : "실행 안 됨"}</span></div>
      <div className="small">{r.message}</div>
      {options.length > 0 && (
        <div className="row">
          <b className="small">QA 판정</b>
          {options.map((v) => (
            <button key={v} className={`btn sm ${r.verdict === v ? "primary" : ""}`} onClick={() => act({ type: "judge", runId, tcId: r.tcId, verdict: v }, "판정을 기록했습니다")}>{VERDICT[v!]}</button>
          ))}
        </div>
      )}
      {r.logs.length > 0 && <div className="logbox">{r.logs.join("\n")}</div>}
      {r.screenshot && <a href={r.screenshot} target="_blank"><img className="screenshot" src={r.screenshot} alt={`${r.tcId} 스크린샷`} /></a>}
    </div>
  );
}

// ── ⑤ 결함 ──────────────────────────────────────────────────
export function DefectStage({ view, act, busy }: StageProps) {
  const p = view.project;
  const [showDismissed, setShowDismissed] = useState(false);
  const list = p.defects.filter((d) => showDismissed || d.status !== "dismissed");
  if (!p.defects.length) return <Empty>실행 결과에 FAIL이 생기면 결함 리포트 초안이 여기에 자동으로 만들어집니다.</Empty>;
  return (
    <div className="col">
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h2>결함 리포트</h2>
        <label className="row small" style={{ gap: 4 }}><input type="checkbox" checked={showDismissed} onChange={(e) => setShowDismissed(e.target.checked)} /> 기각된 결함 보기</label>
        <a className="btn" href={`/api/projects/${p.id}/export?type=defects-md`}>전체 Markdown 내보내기</a>
      </div>
      {!view.env.jira && <div className="callout small">Jira가 연결되지 않았습니다. <code>.env</code>에 JIRA_BASE_URL·JIRA_EMAIL·JIRA_API_TOKEN을 넣으면 [Jira 등록]이 실제 이슈를 만듭니다. 지금은 Jira 형식 JSON과 Markdown으로 내보낼 수 있어요.</div>}
      {list.map((d) => <DefectCard key={d.id} d={d} act={act} busy={busy} jira={view.env.jira} projectId={p.id} />)}
    </div>
  );
}

function DefectCard({ d, act, busy, jira, projectId }: { d: Defect; act: StageProps["act"]; busy: string | null; jira: boolean; projectId: string }) {
  const [f, setF] = useState(d);
  useEffect(() => setF(d), [d]);
  const dirty = JSON.stringify(f) !== JSON.stringify(d);
  const set = (k: keyof Defect) => (e: { target: { value: string } }) => setF({ ...f, [k]: k === "steps" ? e.target.value.split("\n") : e.target.value });
  return (
    <div className="panel" style={d.status === "dismissed" ? { opacity: 0.55 } : undefined}>
      <div className="row mb">
        <Badge k={d.severity === "Critical" || d.severity === "Major" ? "FAIL" : "P1"}>{d.severity}</Badge>
        <input className="grow" style={{ fontWeight: 700 }} value={f.title} onChange={set("title")} />
        {d.status === "registered" ? <Badge k="ok">Jira {d.jiraKey}</Badge> : d.status === "dismissed" ? <Badge>기각</Badge> : <Badge k="accent">초안</Badge>}
      </div>
      <div className="grid2" style={{ gridTemplateColumns: "1.4fr 1fr" }}>
        <div className="col">
          <div className="row small muted">추적: {d.reqId} · {d.tcId} · 실행 {d.runId}</div>
          <div className="grid2">
            <label className="field">심각도<select value={f.severity} onChange={set("severity")}>{["Critical", "Major", "Minor", "Trivial"].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="field">우선순위<select value={f.priority} onChange={set("priority")}>{["Highest", "High", "Medium", "Low"].map((x) => <option key={x}>{x}</option>)}</select></label>
          </div>
          <label className="field">환경<input value={f.environment} onChange={set("environment")} /></label>
          <label className="field">사전 조건<input value={f.precondition} onChange={set("precondition")} /></label>
          <label className="field">재현 절차 <span className="hint">한 줄에 한 단계</span><textarea rows={4} value={f.steps.join("\n")} onChange={set("steps")} /></label>
          <label className="field">기대 결과<textarea rows={2} value={f.expected} onChange={set("expected")} /></label>
          <label className="field">실제 결과<textarea rows={2} value={f.actual} onChange={set("actual")} /></label>
        </div>
        <div className="col">
          {d.screenshot ? <a href={d.screenshot} target="_blank"><img className="screenshot" src={d.screenshot} alt="증적 스크린샷" /></a> : <div className="empty small">스크린샷 없음</div>}
        </div>
      </div>
      <div className="row mt">
        {d.status !== "dismissed" ? (
          <button className="btn danger" onClick={() => act({ type: "updateDefect", defectId: d.id, patch: { status: "dismissed" } }, "기각했습니다")}>기각</button>
        ) : (
          <button className="btn" onClick={() => act({ type: "updateDefect", defectId: d.id, patch: { status: "draft" } }, "복구했습니다")}>복구</button>
        )}
        <span className="grow" />
        <a className="btn sm" href={`/api/projects/${projectId}/export?type=jira-json&defectId=${d.id}`} target="_blank">Jira JSON</a>
        <button className="btn sm" onClick={async () => {
          const md = `## ${f.title}\n\n- 심각도/우선순위: ${f.severity} / ${f.priority}\n- 추적: ${d.reqId} · ${d.tcId}\n- 환경: ${f.environment}\n- 사전 조건: ${f.precondition}\n\n**재현 절차**\n${f.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\n**기대 결과**: ${f.expected}\n\n**실제 결과**: ${f.actual}\n`;
          await navigator.clipboard.writeText(md);
          alert("Markdown을 복사했습니다.");
        }}>Markdown 복사</button>
        <button className="btn" disabled={!dirty} onClick={() => act({ type: "updateDefect", defectId: d.id, patch: f }, "저장했습니다")}>저장</button>
        {d.status === "draft" && (
          <RunBtn busy={busy} id="registerDefect" disabled={!jira || dirty} onClick={() => act({ type: "registerDefect", defectId: d.id }, "Jira에 등록했습니다")}>Jira 등록</RunBtn>
        )}
      </div>
    </div>
  );
}
