"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge, Empty, RunBtn, Stat, unsaved, WorkerWait, type StageProps } from "./ui";
import { fmtTime } from "./api";
import { useDraft } from "./useDraft";
import { readTable } from "@/lib/readFile";
import { planResults } from "@/lib/runImport";
import { compareRuns } from "@/lib/runs";
import { finalStatus, VERDICT } from "@/lib/trace";
import { byUrgency, DIRECT, isOpenDefect } from "@/lib/types";
import type { Defect, Run, RunResult, RunStatus, TestCase } from "@/lib/types";

type Memos = Record<string, Record<string, string>>;

/** 고르거나 붙여 넣은 이미지를 PNG로 바꾼다. 큰 화면은 글자를 읽을 수 있을 만큼만 줄인다 */
async function toPng(file: Blob): Promise<string> {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 2400 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  [c.width, c.height] = [Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k))];
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/png");
}

// ── ④ 실행 ──────────────────────────────────────────────────
export function RunStage({ view, act, busy, go }: StageProps) {
  const p = view.project;
  const [runId, setRunId] = useState<string | null>(null);
  const [selTc, setSelTc] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const run = p.runs.find((r) => r.id === runId) ?? p.runs[0];
  useEffect(() => setSelTc(null), [run?.id]);
  // 수동 실행에서 적다가 아직 기록하지 않은 내용 (실행 → TC → 글)
  const [memos, setMemos] = useState<Memos>({});
  const stored = useRef(true);
  // 붙였지만 아직 기록하지 않은 화면 ("실행/TC" → 이미지, null은 빼기)
  const [shots, setShots] = useState<Record<string, string | null>>({});
  const setShot = (key: string, x?: string | null) => setShots((s) => { const n = { ...s }; if (x === undefined) delete n[key]; else n[key] = x; return n; });
  // 새로고침하거나 앱을 껐다 켜도 남게 이 PC에 저장한다. 다른 창의 글을 지우지 않도록 고친 칸만 바꾼다
  const memoKey = `qa-hub:memo:${p.id}`;
  const storeMemos = (change: (all: Memos) => void) => {
    try {
      const all = JSON.parse(localStorage.getItem(memoKey) ?? "{}") as Memos;
      change(all);
      for (const id of Object.keys(all)) if (!Object.values(all[id]).some((x) => x.trim())) delete all[id];
      if (Object.keys(all).length) localStorage.setItem(memoKey, JSON.stringify(all));
      else localStorage.removeItem(memoKey);
      return all;
    } catch { stored.current = false; return undefined; } // 저장소를 쓸 수 없으면 화면에만 둔다
  };
  useEffect(() => {
    const all = storeMemos((m) => { for (const id of Object.keys(m)) if (!p.runs.some((r) => r.id === id)) delete m[id]; });
    if (all) setMemos(all);
  }, [memoKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const setMemo = (run: string, tc: string, text?: string) => {
    const put = (all: Memos) => { const m = { ...all[run] }; if (text === undefined) delete m[tc]; else m[tc] = text; all[run] = m; };
    setMemos((m) => { const next = { ...m }; put(next); return next; });
    storeMemos(put);
  };
  const dropFinished = () => {
    const drop = (all: Memos) => { for (const r of p.runs) if (r.status !== "running") delete all[r.id]; };
    setMemos((m) => { const next = { ...m }; drop(next); return next; });
    storeMemos(drop);
  };
  // 저장해 둔 글은 다른 단계로 가도 남으므로, 저장하지 못했을 때만 떠나기 전에 묻는다
  const pending = (!stored.current && Object.values(memos).some((m) => Object.values(m).some((x) => x.trim()))) || Object.keys(shots).some((k) => p.runs.some((r) => r.status === "running" && k.startsWith(`${r.id}/`)));
  const [talking, setTalking] = useState(false);
  useEffect(() => { unsaved.current = pending || talking; return () => { unsaved.current = false; }; }, [pending, talking]);
  const lost = p.runs.filter((r) => r.status !== "running").flatMap((r) => Object.entries(memos[r.id] ?? {}).filter(([, x]) => x.trim()));

  if (!p.tcs.length) return <Empty>먼저 ③ TC를 생성하세요.</Empty>;
  const live = p.tcs.filter((t) => t.status !== "deleted");
  const web = live.filter((t) => t.platform === "Web");
  const withActions = web.filter((t) => t.actions.length).length;
  // 자동으로 할 수 없는 TC: Web이 아니거나, 액션도 AI 키도 없는 것
  const manualOnly = live.filter((t) => t.platform !== "Web" || (!t.actions.length && !view.env.claude));
  // 액션도 AI 키도 없는 TC를 돌리면 BLOCKED만 쌓이므로 자동 실행에서 뺀다
  const doable = web.filter((t) => t.actions.length || view.env.claude);
  const active = p.runs.some((r) => r.kind !== "manual" && (r.status === "queued" || r.status === "running"));
  const manualActive = p.runs.some((r) => r.kind === "manual" && r.status === "running");
  // 가장 최근 결과가 통과가 아닌 Web TC만 다시 실행
  const lastResult = (id: string) => p.runs.filter((r) => r.tcVersion === p.tcVersion).flatMap((r) => r.results).find((x) => x.tcId === id);
  const lastStatus = (id: string) => { const r = lastResult(id); return r && finalStatus(r); };
  const retry = web.filter((t) => ["FAIL", "BLOCKED"].includes(lastStatus(t.id) ?? "")).map((t) => t.id);
  // 기획서를 고친 뒤 새로 생기거나 내용이 바뀐 TC 가운데 아직 해 보지 않은 것
  const fresh = live.filter((t) => t.changed && !lastStatus(t.id));
  const freshAuto = fresh.filter((t) => t.platform === "Web" && (t.actions.length || view.env.claude)).map((t) => t.id);
  const freshManual = fresh.filter((t) => !freshAuto.includes(t.id)).map((t) => t.id);
  // 앱·기기·API에서 실패한 것은 고친 뒤 직접 다시 해 본다
  const retryManual = live.filter((t) => !web.includes(t) && ["FAIL", "BLOCKED"].includes(lastStatus(t.id) ?? "")).map((t) => t.id);
  const failed = run?.results.filter((r) => finalStatus(r) !== "PASS").map((r) => r.tcId) ?? [];
  const onlyBad = bad && failed.length > 0;
  const diff = run && compareRuns(run, p.runs);
  // 좁은 창에서는 기록 칸이 지표와 목록 아래에 있어, 다른 단계를 보고 돌아오면 바로 갈 길이 필요하다
  const going = p.runs.find((r) => r.kind === "manual" && r.status === "running");
  const resume = () => { setRunId(going!.id); setTimeout(() => document.getElementById("record")?.scrollIntoView({ block: "start" }), 100); };
  const startManual = async (ids: string[]) => {
    setRunId(null);
    if (!(await act({ type: "startManualRun", tcIds: ids }, "수동 실행을 시작했습니다"))) return;
    // 좁은 화면에서는 TC가 지표와 목록 아래에 있어, 시작하면 바로 첫 TC로 간다
    if (window.matchMedia("(max-width: 760px)").matches) setTimeout(() => document.getElementById("record")?.scrollIntoView({ block: "start" }), 100);
  };

  return (
    <div className="col">
      <div className="panel">
        <div className="panel-head">
          <h2>테스트 실행</h2>
          {/* Web TC가 하나도 없는 앱·API 과제에는 누를 수 없는 버튼을 보여 주지 않는다 */}
          {web.length > 0 && <RunBtn busy={busy} id="startRun" disabled={active || !p.targetUrl || !doable.length} onClick={() => { setRunId(null); act({ type: "startRun", tcIds: doable.map((t) => t.id) }, "실행을 요청했습니다 — 워커가 가져갑니다"); }}>
            ▶ Web TC {doable.length}건 자동 실행
          </RunBtn>}
          {retry.length > 0 && retry.length < web.length && <button className="btn" disabled={!!busy || active} onClick={() => { setRunId(null); act({ type: "startRun", tcIds: retry }, "실패·보류한 TC만 다시 실행합니다"); }}>↻ 실패·BLOCKED {retry.length}건만</button>}
          {retryManual.length > 0 && retryManual.length < manualOnly.length && <button className="btn" disabled={!!busy || manualActive} onClick={() => startManual(retryManual)}>✍ 실패·BLOCKED {retryManual.length}건만 다시</button>}
          <button className={`btn ${web.length ? "" : "primary"}`} disabled={!!busy || manualActive} onClick={() => startManual((manualOnly.length ? manualOnly : live).map((t) => t.id))}>✍ {manualOnly.length ? `자동 불가 TC ${manualOnly.length}건` : `TC ${live.length}건`} 수동 실행</button>
        </div>
        {going && <button className="btn primary narrow-only mb" onClick={resume}>↓ 이어서 기록 (남은 {going.tcIds.length - going.results.length}건)</button>}
        <div className="row small">
          {web.length > 0 && <span>대상: <b>{p.targetUrl || "(미설정 — 기획서 탭에서 입력하면 자동 실행할 수 있습니다)"}</b></span>}
          <span className="muted">{!web.length ? `앱·기기·API TC ${live.length}건` : <>· 결정적 액션 {withActions}건 / 자연어 {web.length - withActions}건 {web.length > withActions && (view.env.claude ? "(AI 에이전트가 실행)" : <>(자동 실행에서 빠집니다. <button className="btn sm" onClick={() => go(3)}>③에서 액션 넣기</button>)</>)}{live.length > web.length && ` / 앱·기기·API ${live.length - web.length}건 (수동 실행)`}</>}</span>
        </div>
        {fresh.length > 0 && fresh.length < live.length && <div className="callout small row">
          <span className="grow">기획서를 고친 뒤 바뀐 TC가 {fresh.length}건 있습니다. 나머지는 내용이 그대로입니다.</span>
          {freshAuto.length > 0 && <button className="btn sm" disabled={!!busy || active || !p.targetUrl} onClick={() => { setRunId(null); act({ type: "startRun", tcIds: freshAuto }, "바뀐 TC만 실행합니다"); }}>▶ 바뀐 {freshAuto.length}건 자동으로</button>}
          {freshManual.length > 0 && <button className="btn sm" disabled={!!busy || manualActive} onClick={() => startManual(freshManual)}>✍ 바뀐 {freshManual.length}건 직접</button>}
        </div>}
        <p className="small muted" style={{ marginBottom: 0 }}>
          자동 실행은 QA PC의 워커가 브라우저로 수행합니다. 앱·기기·API처럼 브라우저로 할 수 없는 TC는 직접 해 보고 결과를 기록하면, 지표와 결함 리포트가 똑같이 만들어집니다.
        </p>
      </div>

      {lost.length > 0 && <div className="callout err" role="alert">
        <div className="row"><b className="grow">다른 창에서 수동 실행을 마무리해, 적던 내용 {lost.length}건은 기록되지 않았습니다.</b><button className="btn sm" onClick={dropFinished}>확인했습니다</button></div>
        {lost.map(([id, x]) => <div key={id} className="small" style={{ whiteSpace: "pre-wrap" }}><b>{id}</b> {x}</div>)}
      </div>}

      {!run ? (
        <Empty>아직 실행 기록이 없습니다.</Empty>
      ) : (
        <>
          <div className="row">
            <b>실행 기록</b>
            <select style={{ width: 300 }} aria-label="실행 기록 고르기" value={run.id} onChange={(e) => setRunId(e.target.value)}>
              {p.runs.map((r) => <option key={r.id} value={r.id}>{fmtTime(r.createdAt)} · {r.kind === "manual" ? "수동" : "자동"} · {{ queued: "대기", running: "실행 중", done: "완료", error: "오류", canceled: "중단" }[r.status]} · {r.results.length}/{r.tcIds.length}</option>)}
            </select>
            <a className="btn sm" href={`/api/projects/${p.id}/export?type=report-html&runId=${run.id}`}>결과 리포트 (HTML)</a>
            {run.kind !== "manual" && (run.status === "queued" || run.status === "running") && <button className="btn sm danger" disabled={!!busy} onClick={() => confirm(`실행을 중단할까요? ${run.results.length ? `끝난 ${run.results.length}건의 결과는 남습니다.` : ""}`) && act({ type: "cancelRun", runId: run.id }, "실행을 중단했습니다")}>■ 실행 중단</button>}
            {run.workerId && <span className="muted small">워커 {run.workerId}</span>}
          </div>
          <RunComment key={`say-${run.id}`} run={run} onDirty={setTalking} act={act} busy={busy} />
          {run.status === "queued" && <WorkerWait env={view.env} />}
          <RunSummary results={run.results} total={run.tcIds.length} status={run.status} error={run.error} startedAt={run.startedAt} finishedAt={run.finishedAt} />
          {run.tcVersion !== p.tcVersion && <div className="callout small">TC를 다시 만들기 전의 실행 기록입니다. 지금 TC와 번호가 같아도 내용이 다를 수 있습니다.</div>}
          {diff?.compared && run.status === "done" && (
            <div className={`callout small ${diff.broken.length ? "err" : ""}`}>
              <b>지난 결과와 비교</b> · 새로 실패 {diff.broken.length ? <b>{diff.broken.join(", ")}</b> : "없음"} · 고쳐짐 {diff.fixed.join(", ") || "없음"} · 계속 실패 {diff.still.join(", ") || "없음"}
            </div>
          )}
          {run.kind === "manual" && run.status === "running" ? <ManualRun key={run.id} reqs={p.design?.requirements ?? []} questions={p.analysis?.questions ?? []} run={run} projectId={p.id} tcs={p.tcs} act={act} notes={memos[run.id] ?? {}} setNote={(id, x) => setMemo(run.id, id, x)} shotOf={(id) => shots[`${run.id}/${id}`]} setShot={(id, x) => setShot(`${run.id}/${id}`, x)} /> : (
          <div className="grid2" style={{ gridTemplateColumns: "1.3fr 1fr", alignItems: "start" }}>
            <div className="col" style={{ gap: 8 }}>
            {failed.length > 0 && failed.length < run.tcIds.length && <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={bad} onChange={(e) => setBad(e.target.checked)} /> 실패·BLOCKED {failed.length}건만 보기</label>}
            <div className="table-wrap">
              <table>
                <thead><tr><th>TC</th><th>결과</th><th>원인</th><th>QA 판정</th></tr></thead>
                <tbody>
                  {run.tcIds.filter((id) => !onlyBad || failed.includes(id)).map((id) => {
                    const r = run.results.find((x) => x.tcId === id);
                    return (
                      <tr key={id} tabIndex={0} aria-label={`${id} 열기`} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.currentTarget.click(); } }} className={`clickable ${selTc === id ? "selected" : ""}`} onClick={() => r && setSelTc(id)}>
                        <td className="nowrap"><b>{id}</b><div className="small muted">{run.tcVersion === p.tcVersion && p.tcs.find((t) => t.id === id)?.depth3}</div></td>
                        <td>{r ? <Badge k={r.status}>{r.status}</Badge> : run.status === "running" ? <span className="spin" /> : <span className="muted">{run.status === "queued" ? "대기" : "미실행"}</span>}</td>
                        <td className="small">{r?.status === "PASS" ? <span className="muted">{r.mode === "manual" ? r.message : `${(r.durationMs / 1000).toFixed(1)}초`}</span> : r?.message}</td>
                        <td className="nowrap small">{r?.verdict ? <Badge k="accent">{VERDICT[r.verdict]}</Badge> : r && r.status !== "PASS" ? <span className="muted">판정 필요</span> : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </div>
            <ResultDetail key={selTc ?? "none"} r={run.results.find((x) => x.tcId === selTc)} runId={run.id} old={run.tcVersion !== p.tcVersion} act={act} />
          </div>
          )}
          {run.status === "done" && run.results.some((r) => finalStatus(r) === "FAIL") && (
            <div className="row"><span className="grow" /><button className="btn primary" onClick={() => go(5)}>⑤ 결함 리포트 검토 →</button></div>
          )}
        </>
      )}
    </div>
  );
}

/** 결과 리포트를 받는 사람에게 할 말. 숫자만으로 알 수 없는 배포 의견이나 못 해 본 것을 적는다 */
function RunComment({ run, onDirty, act, busy }: { run: Run; onDirty: (x: boolean) => void; act: StageProps["act"]; busy: string | null }) {
  const [{ v }, setDraft, commit] = useDraft({ v: run.comment ?? "" });
  const setV = (x: string) => setDraft({ v: x });
  const [open, setOpen] = useState(false);
  const dirty = v !== (run.comment ?? "");
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  if (!open) return <div className="row small">{run.comment && <span className="grow" style={{ whiteSpace: "pre-wrap" }}><b>리포트에 싣는 말</b> {run.comment}</span>}<button className="btn sm ghost" onClick={() => setOpen(true)}>{run.comment ? "고치기" : "+ 리포트에 실을 말 적기"}</button></div>;
  return (
    <form className="col" style={{ gap: 6 }} onSubmit={async (e) => { e.preventDefault(); if (await commit((_, was) => act({ type: "commentRun", runId: run.id, message: v, was: { message: was.v } }, "리포트에 실을 말을 저장했습니다"))) setOpen(false); }}>
      <label className="field">리포트에 실을 말 <span className="hint">결과 리포트 맨 위에 나옵니다. 배포해도 되는지, 해 보지 못한 것은 무엇인지 적어 주세요.</span>
        <textarea autoFocus rows={2} maxLength={1000} placeholder="예: 요금 계산을 고친 뒤 배포하는 것이 좋겠습니다. 정전 시험은 하지 못했습니다." value={v} onChange={(e) => setV(e.target.value)} />
      </label>
      <div className="row"><button className="btn sm primary" disabled={!!busy || v.trim() === (run.comment ?? "")}>저장</button><button type="button" className="btn sm" onClick={() => { setV(run.comment ?? ""); setOpen(false); }}>취소</button></div>
    </form>
  );
}

/** 수동 실행: TC를 하나씩 보며 결과를 기록한다 */
function ManualRun({ reqs, questions, run, projectId, tcs, act, notes, setNote, shotOf, setShot }: { reqs: { id: string; description: string }[]; questions: { id: string; reqRef?: string; question: string; answer?: string; status: string }[]; run: Run; projectId: string; tcs: TestCase[]; act: StageProps["act"]; notes: Record<string, string>; setNote: (id: string, text?: string) => void; shotOf: (id: string) => string | null | undefined; setShot: (id: string, x?: string | null) => void }) {
  // 글자를 칠 때마다 목록을 다시 그리므로, TC가 천 건이어도 밀리지 않게 번호로 바로 찾는다
  const tcById = useMemo(() => new Map(tcs.map((t) => [t.id, t])), [tcs]);
  const resultOf = useMemo(() => new Map(run.results.map((r) => [r.tcId, r])), [run.results]);
  const tcOf = (id: string) => tcById.get(id);
  // 기기를 번갈아 들지 않도록 플랫폼별로 묶고, 하나만 골라 볼 수 있게 한다
  const platforms = [...new Set(run.tcIds.map((id) => tcOf(id)?.platform).filter((x) => !!x))];
  const rank = (id: string) => platforms.findIndex((x) => x === tcOf(id)?.platform);
  const order = [...run.tcIds].sort((a, b) => rank(a) - rank(b));
  const [only, setOnly] = useState<string | null>(null);
  const [rest, setRest] = useState(false);
  const [q, setQ] = useState("");
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (t?: TestCase) => words.every((w) => [t?.id, t?.reqId, t?.platform, t?.type, t?.depth1, t?.depth2, t?.depth3, t?.testData, t?.expected].join(" ").toLowerCase().includes(w));
  // 찾은 것만 이어서 기록하고 한꺼번에 BLOCKED로 두도록, 목록에 보이는 것을 기준으로 한다
  const shown = order.filter((id) => (!only || tcOf(id)?.platform === only) && hit(tcOf(id)));
  const nextOf = (done: string[], ids = shown) => ids.find((id) => !done.includes(id)) ?? ids[0];
  // 새로고침해도 적던 TC로 돌아온다. 새로 시작한 실행은 처음부터 보게 실행 번호도 담는다
  const [cur, setCur] = useState(() => { const [, of, id] = window.location.hash.split("/"); return of === run.id && run.tcIds.includes(id) ? id : nextOf(run.results.map((r) => r.tcId)); });
  useEffect(() => { window.history.replaceState(null, "", `#run/${run.id}/${cur}`); }, [run.id, cur]);
  // 이 창에서 기록한 것. 아닌 것을 바꿀 때는 한 번 묻는다
  const mine = useRef(new Set<string>());
  // 실제 결과를 비운 채 FAIL·BLOCKED를 누른 TC
  const [need, setNeed] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // 다른 창에서 이 TC를 지웠으면 다음 TC로 간다
  const dropped = !!cur && !run.tcIds.includes(cur);
  useEffect(() => { if (dropped) setCur(nextOf(run.results.map((r) => r.tcId))); });
  const tc = tcOf(cur);
  const prev = run.results.find((r) => r.tcId === cur);
  // 기대 결과가 맞는지 헷갈릴 때 기획서를 따로 열지 않게 한다
  const req = reqs.find((r) => r.id === tc?.reqId);
  const said = questions.filter((q) => q.reqRef === tc?.reqId && q.answer && q.status !== "dropped");
  const note = notes[cur] ?? (prev && prev.status !== "PASS" ? prev.message : "");
  const doneIds = [...resultOf.keys()];
  const added = shotOf(cur);
  const loose = run.tcIds.filter((id) => shotOf(id) !== undefined);
  const shot = added === undefined ? prev?.screenshot : added;
  const pick = useRef<HTMLInputElement>(null);
  const [shotErr, setShotErr] = useState("");
  async function attach(file?: File | null) {
    if (!file) return;
    const id = cur; // 바꾸는 사이에 다른 TC를 열어도 붙이려던 TC에 남는다
    setShotErr("");
    try { setShot(id, await toPng(file)); } catch { setShotErr("이미지를 읽지 못했습니다. PNG나 JPG 파일을 골라 주세요."); }
  }
  const left = run.tcIds.length - run.results.length;

  // 기기는 플랫폼마다 다르고 이 PC에서 확인하는 사람의 것이라, 다음 실행에도 쓰게 이 PC에 저장한다
  const deviceKey = `qa-hub:device:${projectId}`;
  const [devices, setDevices] = useState<Record<string, string>>({});
  useEffect(() => { try { setDevices(JSON.parse(localStorage.getItem(deviceKey) ?? "{}")); } catch {} }, [deviceKey]);
  const device = devices[tc?.platform ?? ""] ?? "";
  const setDevice = (x: string) => {
    const next = { ...devices, [tc?.platform ?? ""]: x };
    setDevices(next);
    try { localStorage.setItem(deviceKey, JSON.stringify(next)); } catch {}
  };

  // 휴대폰에서는 판정 버튼 줄이 아래를 가리므로, 적을 칸과 안내를 화면 가운데로 옮긴다
  function askNote() {
    setNeed(cur);
    box.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView({ block: "center" });
  }

  async function record(status: RunStatus) {
    if (!tc) return;
    if (status !== "PASS" && !note.trim()) return askNote();
    setNeed(null);
    if (prev && prev.status !== status && !mine.current.has(cur) && !confirm(`${cur}은(는) 이미 ${prev.status}로 기록돼 있습니다.${prev.status === "PASS" ? "" : `\n"${prev.message.slice(0, 100)}"`}\n${status}로 바꿀까요?`)) return;
    // 앞서 적힌 실패 내용이 PASS의 설명으로 남지 않게, PASS에는 새로 적은 것만 보낸다
    const message = status === "PASS" ? notes[cur] ?? "" : note;
    if (!(await act({ type: "recordManual", runId: run.id, tcId: cur, status, message, device, shot: added, was: { status: prev?.status, message: prev?.message } }, `${cur} ${status} 기록`))) return;
    mine.current.add(cur);
    setNote(cur, undefined);
    setShot(cur, undefined);
    const done = [...doneIds, cur];
    if (shown.some((id) => !done.includes(id))) setCur(nextOf(done));
  }

  // 좁은 화면에서는 목록과 TC가 위아래로 놓인다. TC를 바꾸면 그 TC의 처음부터 보이게 한다
  const card = useRef<HTMLDivElement>(null);
  const shownAt = useRef(cur);
  useEffect(() => {
    if (shownAt.current === cur) return;
    shownAt.current = cur;
    if (window.matchMedia("(max-width: 900px)").matches) card.current?.scrollIntoView({ block: "start" });
  }, [cur]);

  const waiting = shown.filter((id) => !doneIds.includes(id));
  // 같은 이유로 둔 BLOCKED
  const held = prev?.status === "BLOCKED" ? run.results.filter((r) => r.status === "BLOCKED" && r.message === prev.message) : [];
  async function holdRest() {
    if (!note.trim()) return askNote();
    // 다른 TC에 적던 내용은 지우지 않고 알린다
    const typed = waiting.filter((id) => id !== cur && (notes[id]?.trim() || shotOf(id)));
    const ids = waiting.filter((id) => !typed.includes(id));
    if (!ids.length || !confirm(`남은 ${only ? `${only} ` : ""}TC ${ids.length}건을 모두 BLOCKED로 기록할까요?\n이유: ${note.trim().slice(0, 100)}${typed.length ? `\n적던 내용이 있는 ${typed.join(", ")}은(는) 그대로 둡니다.` : ""}`)) return;
    if (!(await act({ type: "holdRest", runId: run.id, tcIds: ids, message: note }, `${ids.length}건을 BLOCKED로 기록했습니다`))) return;
    ids.forEach((id) => mine.current.add(id));
    if (ids.includes(cur) && !shotOf(cur)) setNote(cur, undefined);
    setNeed(null);
  }
  // 앱 없이 확인한 사람이 엑셀에 채워 온 결과를 넣는다
  const file = useRef<HTMLInputElement>(null);
  async function bring(picked?: File) {
    if (!picked) return;
    let rows: string[][];
    try { rows = await readTable(picked, "결과"); } catch (e) { return alert((e as Error).message); }
    const { filled, errors } = planResults(rows, run);
    if (errors.length) return alert(`가져오지 않았습니다. 파일에서 ${errors.length}곳을 고쳐 주세요.\n\n${errors.slice(0, 8).join("\n")}${errors.length > 8 ? `\n… 외 ${errors.length - 8}곳` : ""}`);
    if (!filled.length) return alert("새로 넣을 결과가 없습니다. 결과 칸을 채운 뒤 저장했는지 확인해 주세요.");
    const n = (s: RunStatus) => filled.filter((x) => x.status === s).length;
    const over = filled.filter((x) => x.was);
    if (!confirm(`결과 ${filled.length}건을 넣을까요? (PASS ${n("PASS")}, FAIL ${n("FAIL")}, BLOCKED ${n("BLOCKED")})${over.length ? `\n이미 기록한 ${over.map((x) => x.tcId).slice(0, 8).join(", ")}${over.length > 8 ? ` 외 ${over.length - 8}건` : ""}은(는) 파일의 결과로 바뀝니다.` : ""}`)) return;
    await act({ type: "recordMany", runId: run.id, adds: filled }, `결과 ${filled.length}건을 넣었습니다`);
  }
  // TC가 많아도 지금 보는 줄이 목록 밖으로 나가지 않게 한다. 화면 전체는 움직이지 않는다
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const at = list.current, row = at?.querySelector<HTMLElement>("tr[aria-current]");
    if (!at || !row) return;
    const a = at.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (r.bottom > a.bottom || r.top < a.top + 40) at.scrollTop += r.top - a.top - a.height / 3;
  }, [cur, only, rest]);
  // 기기를 든 채 마우스를 오가지 않도록 Alt+1·2·3으로 기록한다
  const press = useRef(record);
  press.current = record;
  const saving = useRef(false);
  useEffect(() => {
    const key = async (e: KeyboardEvent) => {
      const i = ["Digit1", "Digit2", "Digit3"].indexOf(e.code);
      if (i < 0 || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      if (e.repeat || saving.current) return;
      saving.current = true;
      try { await press.current((["PASS", "FAIL", "BLOCKED"] as const)[i]); } finally { saving.current = false; }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return (
    <div className="grid2" style={{ gridTemplateColumns: "1fr 1.4fr", alignItems: "start" }}>
      <div className="col">
      {platforms.length > 1 && <div className="row" role="group" aria-label="플랫폼 고르기">
        {[null, ...platforms].map((f) => {
          const ids = order.filter((id) => !f || tcOf(id)?.platform === f);
          return <button key={f ?? "all"} className={`btn sm ${only === f ? "primary" : ""}`} aria-pressed={only === f} onClick={() => { setOnly(f); if (!ids.includes(cur)) setCur(nextOf(doneIds, ids)); }}>{f ?? "전체"} {ids.filter((id) => doneIds.includes(id)).length}/{ids.length}</button>;
        })}
      </div>}
      <div className="row">
        <a className="btn sm" title="이 앱이 없는 사람에게 주어 결과를 적어 오게 하는 파일입니다" href={`/api/projects/${projectId}/export?type=run-xlsx&runId=${run.id}${only || words.length ? `&ids=${shown.join(",")}` : ""}`}>{words.length ? `찾은 ${shown.length}건 ` : only ? `${only} ` : ""}결과 적을 엑셀 받기</a>
        <input ref={file} type="file" accept=".xlsx,.csv,.tsv,.txt" hidden aria-label="결과를 적은 파일" onChange={(e) => { bring(e.target.files?.[0]); e.target.value = ""; }} />
        <button className="btn sm" onClick={() => file.current?.click()}>결과 가져오기</button>
      </div>
      {doneIds.length > 0 && left > 0 && <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={rest} onChange={(e) => setRest(e.target.checked)} /> 남은 TC만 보기</label>}
      {order.length > 20 && <div className="row">
        <input className="grow" aria-label="실행할 TC 찾기" placeholder="번호·REQ·내용으로 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
        {q.trim() && <span className="muted small" role="status">{order.length}건 중 {shown.length}건</span>}
      </div>}
      <div ref={list} className="table-wrap fit" style={{ maxHeight: 520 }}>
        <table>
          <thead><tr><th>TC</th><th>결과</th></tr></thead>
          <tbody>
            {!shown.length && <tr><td colSpan={2}><div className="empty small">찾는 TC가 없습니다. <button className="btn sm" onClick={() => setQ("")}>전체 보기</button></div></td></tr>}
            {shown.filter((id) => !rest || id === cur || !doneIds.includes(id)).map((id) => {
              const r = resultOf.get(id);
              const t = tcOf(id);
              return (
                <tr key={id} tabIndex={0} aria-label={`${id} 열기`} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.currentTarget.click(); } }} aria-current={cur === id || undefined} className={`clickable ${cur === id ? "selected" : ""}`} onClick={() => setCur(id)}>
                  <td><b>{id}</b> <span className="small muted">{t?.platform} · {t?.depth2} › {t?.depth3}</span></td>
                  <td>{r ? <Badge k={r.status}>{r.status}</Badge> : <span className="muted small">대기</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </div>
      <div ref={card} id="record" className="panel col">
        {tc ? (
          <>
            <div className="row"><h3 className="grow">{tc.id} · {tc.depth2} › {tc.depth3}</h3><Badge k={tc.risk}>{tc.risk}</Badge><Badge>{tc.platform}</Badge></div>
            <div><b className="small">사전 조건</b><div>{tc.precondition || "-"}</div></div>
            <div><b className="small">테스트 데이터</b><div>{tc.testData || "-"}</div></div>
            <div><b className="small">절차</b><div style={{ whiteSpace: "pre-wrap" }}>{tc.steps}</div></div>
            <div className="callout"><b className="small">기대 결과</b><div>{tc.expected}</div></div>
            {req && <div className="small muted" aria-label="근거"><b>기획서 {req.id}</b> {req.description}{said.map((q) => <div key={q.id}>PM 답변 {q.id}: {q.answer}</div>)}</div>}
            <label className="field">확인한 기기·버전 <span className="hint">{tc.platform} TC에 이어서 쓰고, 결함의 “환경”과 리포트에 들어갑니다.</span>
              <input value={device} maxLength={100} placeholder={tc.platform === "Web" ? "예: Windows 11, Chrome 143" : tc.platform === "API" ? "예: 스테이징 서버 2.3.1" : tc.platform === "iOS" ? "예: iPhone 16, iOS 26, 앱 2.3.1" : tc.platform === "Android" ? "예: Galaxy S25, Android 16, 앱 2.3.1" : "예: 모델 이름, 버전 2.3.1"} onChange={(e) => setDevice(e.target.value)} />
            </label>
            <label className="field">실제 결과 <span className="hint">FAIL·BLOCKED는 필수. 결함 리포트의 “실제 결과”가 됩니다.</span>
              <textarea ref={box} rows={3} value={note} aria-invalid={need === cur && !note.trim()} onChange={(e) => setNote(cur, e.target.value)} onPaste={(e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/")); if (f && !e.clipboardData.getData("text/plain")) { e.preventDefault(); attach(f); } }} />
              {need === cur && !note.trim() && <span className="small" role="alert" style={{ color: "var(--fail)" }}>무엇이 달랐는지, 왜 진행하지 못했는지 적고 다시 눌러 주세요.</span>}
            </label>
            <div className="row">
              <input ref={pick} type="file" accept="image/*" hidden aria-label="화면 이미지" onChange={(e) => { attach(e.target.files?.[0]); e.target.value = ""; }} />
              <button className="btn sm" onClick={() => pick.current?.click()}>{shot ? "화면 바꾸기" : "화면 붙이기"}</button>
              {shot ? <button className="btn sm ghost" onClick={() => setShot(cur, prev?.screenshot ? null : undefined)}>화면 빼기</button> : <span className="small muted keys">실제 결과 칸에 Ctrl+V로 붙여도 됩니다.</span>}
              {added !== undefined && <span className="small muted">아래에서 결과를 눌러야 저장됩니다.</span>}
            </div>
            {shotErr && <span className="small" role="alert" style={{ color: "var(--fail)" }}>{shotErr}</span>}
            {shot && <img className="screenshot" style={{ maxHeight: 260, width: "auto", maxWidth: "100%", objectFit: "contain", alignSelf: "flex-start" }} src={shot} alt={`${cur}에 붙인 화면`} />}
            <div className="row verdict">
              {(["PASS", "FAIL", "BLOCKED"] as const).map((s, i) => <button key={s} className="btn" title={`Alt+${i + 1}`} style={{ color: `var(--${s === "PASS" ? "pass" : s === "FAIL" ? "fail" : "block"})` }} onClick={() => record(s)}>{s}</button>)}
              {!prev && <span className="small muted keys">Alt+1·2·3으로도 기록합니다.</span>}
              {prev && <><span className="small muted">이미 {prev.status}로 기록됨. 다시 누르면 고칩니다.</span><button className="btn sm ghost" onClick={() => confirm(`${cur}의 기록을 지우고 아직 확인하지 않은 것으로 둘까요?${prev.screenshot ? " 붙인 화면도 지워집니다." : ""}`) && act({ type: "clearManual", runId: run.id, tcId: cur, was: { status: prev.status, message: prev.message } }, `${cur} 기록을 지웠습니다`)}>기록 지우기</button>{held.length > 1 && <button className="btn sm ghost" title="막혔던 이유가 풀렸을 때, 같은 이유로 둔 BLOCKED를 모두 아직 확인하지 않은 것으로 되돌립니다" onClick={() => confirm(`같은 이유로 BLOCKED로 둔 ${held.length}건의 기록을 지우고 아직 확인하지 않은 것으로 둘까요?\n이유: ${prev.message.slice(0, 100)}`) && act({ type: "unholdRest", runId: run.id, message: prev.message }, `${held.length}건을 다시 할 일로 돌렸습니다`)}>같은 이유 {held.length}건 모두 되돌리기</button>}</>}
            </div>
          </>
        ) : <div className="empty small">삭제된 TC입니다.</div>}
        <div className="row"><span className="grow small muted">남은 TC {left}건{only && left > 0 && ` · ${only} ${shown.filter((id) => !doneIds.includes(id)).length}건`}</span>{!prev && waiting.length > 1 && <button className="btn" title="서버가 내려가는 등 같은 이유로 더 할 수 없을 때, 실제 결과에 적은 이유로 한 번에 기록합니다" onClick={holdRest}>남은 {waiting.length}건 모두 BLOCKED</button>}<button className={`btn ${left ? "" : "primary"}`} onClick={() => (!(left || loose.length) || confirm([left && `${left}건이 남았습니다. 기록하지 않고 마무리할까요?`, loose.length && `${loose.join(", ")}에 붙이거나 뺀 화면은 결과를 누르지 않아 저장되지 않습니다.`].filter(Boolean).join("\n"))) && act({ type: "finishManualRun", runId: run.id }, "수동 실행을 마무리했습니다")}>수동 실행 마무리</button></div>
      </div>
    </div>
  );
}

function RunSummary({ results, total, status, error, startedAt, finishedAt }: { results: RunResult[]; total: number; status: string; error?: string; startedAt?: string; finishedAt?: string }) {
  const c = (s: string) => results.filter((r) => finalStatus(r) === s).length;
  const pct = (n: number) => `${(n / Math.max(1, total)) * 100}%`;
  const secs = startedAt && finishedAt ? ((+new Date(finishedAt) - +new Date(startedAt)) / 1000).toFixed(1) : null;
  const executed = results.length - c("BLOCKED");
  return (
    <div className="col">
      {status === "canceled" && <div className="callout small">QA가 중단한 실행입니다. {results.length}/{total}건까지 확인했습니다.</div>}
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

function ResultDetail({ r, runId, old, act }: { r?: RunResult; runId: string; old: boolean; act: StageProps["act"] }) {
  if (!r) return <div className="panel empty small">왼쪽에서 결과를 선택하면 증적(스크린샷·로그)을 볼 수 있어요.</div>;
  const options: RunResult["verdict"][] = old ? [] : r.status === "FAIL" ? ["confirmed", "false-fail"] : r.status === "BLOCKED" ? ["reclassified-pass", "reclassified-fail"] : [];
  return (
    <div className="panel col">
      <div className="row"><h3 className="grow">{r.tcId}</h3><Badge k={r.status}>{r.status}</Badge><span className="small muted">{r.mode === "manual" ? "QA 수동 실행" : r.mode === "agent" ? "AI 에이전트 실행" : r.mode === "actions" ? "결정적 액션 실행" : "실행 안 됨"}{r.device && ` · ${r.device}`}</span></div>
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
export function DefectStage({ view, act, busy, go }: StageProps) {
  const p = view.project;
  const [showDismissed, setShowDismissed] = useState(false);
  // 저장하지 않은 카드가 하나라도 있으면 단계를 옮기기 전에 묻는다
  const edited = useRef(new Set<string>());
  const onDirty = useCallback((id: string, dirty: boolean) => {
    if (dirty) edited.current.add(id);
    else edited.current.delete(id);
    unsaved.current = edited.current.size > 0;
  }, []);
  const SEVERITY = ["Critical", "Major", "Minor", "Trivial"];
  // 심각한 것부터. 같은 심각도에서는 최근에 나온 것이 먼저
  const list = byUrgency(p.defects.filter((d) => showDismissed || isOpenDefect(d)));
  const opened = p.defects.filter(isOpenDefect);
  const [q, setQ] = useState("");
  const [level, setLevel] = useState("");
  const many = p.defects.length > 5;
  const words = (many ? q : "").toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (d: Defect) => (!many || !level || d.severity === level) && words.every((w) => `${d.title} ${d.actual} ${d.tcId} ${d.reqId} ${d.environment} ${d.jiraKey ?? ""} ${d.note ?? ""}`.toLowerCase().includes(w));
  const hits = list.filter(hit).length;
  // 고쳤다는 답을 받은 뒤, 열린 결함과 거기에 묶은 결함의 TC만 다시 확인한다
  const again = new Set(p.defects.filter((d) => d.tcVersion === p.tcVersion && opened.some((o) => o.id === d.id || o.id === d.duplicateOf)).map((d) => d.tcId));
  // 묶은 결함의 TC가 아직 실패하면 고쳐진 것이 아니다
  const lastOf = (id: string) => { for (const r of p.runs) { const x = r.tcVersion === p.tcVersion && r.status === "done" && r.results.find((y) => y.tcId === id); if (x) return x; } };
  const failing = (id: string) => { const r = lastOf(id); return !!r && finalStatus(r) === "FAIL"; };
  const fixed = opened.filter((d) => d.passedRunId && !p.defects.some((x) => x.duplicateOf === d.id && x.tcId !== DIRECT && failing(x.tcId)));
  const live = p.tcs.filter((t) => t.status !== "deleted" && again.has(t.id));
  const auto = p.targetUrl ? live.filter((t) => t.platform === "Web") : [];
  const hand = live.filter((t) => !auto.includes(t));
  const ongoing = (kind: "auto" | "manual") => p.runs.some((r) => (r.kind === "manual") === (kind === "manual") && (r.status === "queued" || r.status === "running"));
  const retest = async (type: string, ids: string[], msg: string) => {
    if (unsaved.current && !confirm("저장하지 않은 수정이 있습니다. 버리고 다시 확인할까요?")) return;
    if (await act({ type, tcIds: ids }, msg)) go(4);
  };
  if (!p.defects.length) return <div className="col"><Empty>실행 결과에 FAIL이 생기면 결함 리포트 초안이 여기에 자동으로 만들어집니다.</Empty><NewDefect reqs={p.design?.requirements ?? []} act={act} busy={busy} /></div>;
  return (
    <div className="col">
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h2>결함 리포트 <span className="small muted">열림 {opened.length}건{SEVERITY.filter((s) => opened.some((d) => d.severity === s)).map((s) => ` · ${s} ${opened.filter((d) => d.severity === s).length}`)}</span></h2>
        <label className="row small" style={{ gap: 4 }}><input type="checkbox" checked={showDismissed} onChange={(e) => setShowDismissed(e.target.checked)} /> 닫은 결함도 보기 (기각·해결)</label>
        <a className="btn" href={`/api/projects/${p.id}/export?type=defects-md`}>전체 Markdown 내보내기</a>
        <a className="btn" href={`/api/projects/${p.id}/export?type=defects-csv`}>CSV (엑셀)</a>
      </div>
      {!view.env.jira && <div className="callout small">Jira가 연결되지 않았습니다. <code>.env</code>에 JIRA_BASE_URL·JIRA_EMAIL·JIRA_API_TOKEN을 넣으면 [Jira 등록]이 실제 이슈를 만듭니다. 지금은 Jira 형식 JSON과 Markdown으로 내보낼 수 있어요.</div>}
      <NewDefect reqs={p.design?.requirements ?? []} act={act} busy={busy} />
      {fixed.length > 0 && <div className="callout small row">
        <span className="grow">다시 확인했을 때 통과한 결함이 {fixed.length}건 있습니다: {fixed.map((d) => d.tcId).join(", ")}</span>
        <button className="btn sm primary" disabled={!!busy} onClick={() => confirm(`${fixed.length}건을 해결로 닫을까요? 다시 실패하면 자동으로 다시 열립니다.`) && act({ type: "closePassed", tcIds: fixed.map((d) => d.tcId) }, `${fixed.length}건을 해결로 닫았습니다`)}>모두 해결로 닫기</button>
      </div>}
      {live.length > 0 && <div className="row">
        {auto.length > 0 && <button className="btn" disabled={!!busy || ongoing("auto")} onClick={() => retest("startRun", auto.map((t) => t.id), "열린 결함의 TC만 다시 실행합니다")}>↻ 열린 결함의 TC {auto.length}건 다시 실행</button>}
        {hand.length > 0 && <button className="btn" disabled={!!busy || ongoing("manual")} onClick={() => retest("startManualRun", hand.map((t) => t.id), "열린 결함의 TC를 다시 확인합니다")}>✍ 열린 결함의 TC {hand.length}건 직접 다시 확인</button>}
        <span className="small muted">개발자가 고쳤다고 하면 이것만 다시 확인하세요. 통과한 결함은 여기에 표시됩니다.</span>
      </div>}
      {many && <div className="row">
        <input className="grow" aria-label="결함 검색" placeholder="제목·실제 결과·TC·REQ·메모로 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
        <select style={{ width: 150 }} aria-label="심각도로 거르기" value={level} onChange={(e) => setLevel(e.target.value)}><option value="">모든 심각도</option>{SEVERITY.map((s) => <option key={s}>{s}</option>)}</select>
        {(words.length > 0 || level) && <span className="small muted">{hits}/{list.length}건</span>}
      </div>}
      {list.length > 0 && !hits && <Empty>찾는 결함이 없습니다.{!showDismissed && p.defects.some((d) => !isOpenDefect(d) && hit(d)) && " 닫은 결함에는 있으니 [닫은 결함도 보기]를 켜 보세요."}</Empty>}
      {!list.length && <Empty>열린 결함이 없습니다. 닫은 {p.defects.length}건은 [닫은 결함도 보기]를 켜면 볼 수 있습니다.</Empty>}
      {/* 거르는 동안에도 고치던 카드의 내용이 사라지지 않게 숨기기만 한다 */}
      {list.map((d, i) => <div key={d.id} hidden={!hit(d)}><DefectCard others={opened.filter((x) => x.id !== d.id)} merged={p.defects.filter((x) => x.duplicateOf === d.id)} into={p.defects.find((x) => x.id === d.duplicateOf)} basis={d.tcId !== DIRECT && d.outdated ? undefined : p.design?.requirements.find((r) => r.id === d.reqId)?.description} d={d} waived={p.defects.filter((x) => x.id === d.waivedId)} lost={p.tcs.find((t) => t.id === d.tcId)?.status === "deleted" && !d.outdated} startOpen={list.length <= 3 || i === 0} onDirty={onDirty} act={act} busy={busy} jira={view.env.jira} projectId={p.id} /></div>)}
    </div>
  );
}

/** TC에 없는 동작을 써 보다가 찾은 결함을 적는다 */
function NewDefect({ reqs, act, busy }: { reqs: { id: string; title: string }[]; act: StageProps["act"]; busy: string | null }) {
  const blank = { title: "", reqId: "", steps: "", expected: "", actual: "" };
  const [f, setF] = useState(blank);
  const [open, setOpen] = useState(false);
  const written = Object.values(f).some((x) => x.trim());
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  if (!open) return <div className="row"><button className="btn" onClick={() => setOpen(true)}>+ 직접 찾은 결함 적기</button><span className="small muted">TC에 없는 동작을 써 보다가 찾은 결함도 함께 관리합니다.</span></div>;
  return (
    <form className="panel col" onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "addDefect", patch: { ...f, steps: f.steps.split("\n") } }, "결함을 추가했습니다")) { setF(blank); setOpen(false); } }}>
      <h3>직접 찾은 결함</h3>
      <label className="field">제목<input autoFocus value={f.title} onChange={set("title")} placeholder="예: 사진을 돌리면 화면이 멈춤" /></label>
      <label className="field">관련 요구사항 <span className="hint">없으면 비워 두세요</span><select value={f.reqId} onChange={set("reqId")}><option value="">없음</option>{reqs.map((r) => <option key={r.id} value={r.id}>{r.id} {r.title.slice(0, 50)}</option>)}</select></label>
      <label className="field">재현 절차 <span className="hint">한 줄에 한 단계</span><textarea rows={3} value={f.steps} onChange={set("steps")} /></label>
      <label className="field">기대 결과<textarea rows={2} value={f.expected} onChange={set("expected")} /></label>
      <label className="field">실제 결과<textarea rows={2} value={f.actual} onChange={set("actual")} /></label>
      <div className="row"><span className="grow" /><button type="button" className="btn" onClick={() => { if (!written || confirm("적던 결함을 버릴까요?")) { setF(blank); setOpen(false); } }}>취소</button><button className="btn primary" disabled={!!busy || !f.title.trim() || !f.actual.trim()}>추가</button></div>
    </form>
  );
}

function DefectCard({ d, basis, others, merged, into, waived, lost, startOpen, onDirty, act, busy, jira, projectId }: { d: Defect; basis?: string; others: Defect[]; merged: Defect[]; into?: Defect; waived: Defect[]; lost: boolean; startOpen: boolean; onDirty: (id: string, dirty: boolean) => void; act: StageProps["act"]; busy: string | null; jira: boolean; projectId: string }) {
  const [f, setF, commit] = useDraft(d);
  const [open, setOpen] = useState(startOpen);
  const [said, setSaid] = useState("");
  const pick = useRef<HTMLInputElement>(null);
  async function attach(file: File) {
    let shot: string;
    try { shot = await toPng(file); } catch { alert("이미지를 읽지 못했습니다. PNG나 JPG 파일을 골라 주세요."); return; }
    await act({ type: "shotDefect", defectId: d.id, shot }, "화면을 붙였습니다");
  }
  const dirty = JSON.stringify(f) !== JSON.stringify(d);
  const twins = others.filter((x) => x.actual.trim() && x.actual.trim() === d.actual.trim());
  useEffect(() => { onDirty(d.id, dirty); return () => onDirty(d.id, false); }, [d.id, dirty, onDirty]);
  // 닫을 때 고치던 내용도 함께 저장한다
  const close = (status: Defect["status"], msg: string) => commit((patch, was) => act({ type: "updateDefect", defectId: d.id, was, patch: { ...patch, status } }, msg));
  const set = (k: keyof Defect) => (e: { target: { value: string } }) => setF({ ...f, [k]: k === "steps" ? e.target.value.split("\n") : e.target.value });
  return (
    <div className="panel" style={!isOpenDefect(d) ? { opacity: 0.55 } : undefined}>
      <div className="row mb">
        <Badge k={d.severity === "Critical" || d.severity === "Major" ? "FAIL" : "P1"}>{d.severity}</Badge>
        <input className="grow" aria-label={`${d.id} 결함 제목`} style={{ fontWeight: 700 }} value={f.title} onChange={set("title")} />
        {d.status === "registered" ? <Badge k="ok">Jira {d.jiraKey}</Badge> : d.duplicateOf ? <Badge>중복</Badge> : d.status === "dismissed" ? <Badge>기각</Badge> : d.status === "resolved" ? <Badge k="ok">해결</Badge> : <Badge k="accent">초안</Badge>}
        {d.reopenedRunId && isOpenDefect(d) && <Badge k="FAIL">다시 발생</Badge>}
        {!open && dirty && <Badge k="P1">저장 안 됨</Badge>}
        <button className="btn sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "접기" : "펼치기"}</button>
      </div>
      {!open && <div className="small muted">{d.reqId} · {d.tcId}{(d.seen ?? 1) > 1 && ` · ${d.seen}회 재현`}{isOpenDefect(d) && twins.length > 0 && ` · 실제 결과가 똑같은 결함 ${twins.length}건`}{d.passedRunId && isOpenDefect(d) && " · 다시 실행했을 때 통과"}{d.note && ` · 메모: ${d.note.slice(0, 60)}`}{d.outdated && isOpenDefect(d) && " · 기획서가 바뀜, 확인 필요"} · {d.actual.split("\n")[0].slice(0, 90)}</div>}
      {open && <>
      <div className="grid2" style={{ gridTemplateColumns: "1.4fr 1fr" }}>
        <div className="col">
          {lost && isOpenDefect(d) && <div className="callout small">이 결함이 나온 {d.tcId}을(를) 지워 다시 확인할 수 없습니다. ③ TC에서 되살리거나, 다른 결함으로 묶거나, 더 볼 필요가 없으면 기각하세요.</div>}
          {d.outdated && isOpenDefect(d) && <div className="callout small">기획서가 바뀌어 이 결함의 근거가 된 {d.tcId === DIRECT ? "규칙" : "TC"}{d.tcId === DIRECT ? "이" : "가"} 없어졌거나 내용이 달라졌습니다. 바뀐 기획서로도 결함인지 확인한 뒤, 아니면 기각하세요.{d.nowRule !== undefined && <div><b>{d.nowRule ? `지금 기획서: ${d.nowRule}` : "지금 기획서에는 이 규칙이 없습니다."}</b></div>}</div>}
          {d.waivedId && isOpenDefect(d) && (() => {
            const old = waived.find((x) => x.id === d.waivedId);
            return old && <div className="callout small">같은 TC의 결함을 전에 기각했습니다. {old.actual === d.actual ? "실제 결과도 그때와 같습니다. 여전히 결함이 아니라면 다시 기각하고, 되풀이되지 않게 TC의 기대 결과를 고치세요." : `실제 결과는 그때와 다릅니다. 그때: ${old.actual.split("\n")[0].slice(0, 120)}`}{old.note && <div><b>그때 남긴 메모</b>: {old.note}</div>}</div>;
          })()}
          {d.reopenedRunId && isOpenDefect(d) && <div className="callout err small">해결로 닫았던 결함이 다시 실패했습니다. 고친 내용이 빠졌거나 다른 수정으로 되살아났는지 확인하세요.</div>}
          {d.passedRunId && isOpenDefect(d) && <div className="callout small">다시 실행했을 때 통과했습니다. 고쳐진 것을 확인했다면 [해결로 닫기]를 누르세요. 다시 실패하면 자동으로 다시 열립니다.</div>}
          <div className="row small muted">{(d.seen ?? 1) > 1 && <Badge k="FAIL">{d.seen}회 재현</Badge>}{d.tcId === DIRECT ? `추적: ${d.reqId} · QA가 직접 발견` : `추적: ${d.reqId} · ${d.tcId} · 실행 ${d.runId}`}</div>
          {basis && <div className="small muted" aria-label="근거"><b>기획서 {d.reqId}</b> {basis}</div>}
          {isOpenDefect(d) && twins.length > 0 && !dirty && <div className="callout small row"><span className="grow">실제 결과가 똑같은 결함이 {twins.length}건 더 있습니다: {twins.map((x) => x.tcId === DIRECT ? x.title : x.tcId).join(", ")}. 원인도 같다면 이 결함 하나로 묶으세요.</span><button className="btn sm" disabled={!!busy} onClick={async () => { if (confirm(`${twins.length}건을 닫고 "${d.title}" 하나로 묶을까요?`)) for (const x of twins) if (!(await act({ type: "mergeDefect", defectId: x.id, into: d.id }, "하나로 묶었습니다"))) break; }}>하나로 묶기</button></div>}
          {into && <div className="callout small">원인이 같아 <b>{into.title}</b>{into.jiraKey ? ` (Jira ${into.jiraKey})` : ""} 결함으로 묶었습니다. 이 TC가 다시 실패하면 그 결함이 되풀이된 것으로 셉니다.</div>}
          {merged.length > 0 && <div className="callout small"><b>같은 원인으로 묶은 결함 {merged.length}건</b>: {merged.map((x) => x.tcId === DIRECT ? x.title : x.tcId).join(", ")}. 고친 뒤 이 TC들도 함께 다시 확인하세요.</div>}
          <div className="grid2">
            <label className="field">심각도<select value={f.severity} onChange={set("severity")}>{["Critical", "Major", "Minor", "Trivial"].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="field">우선순위<select value={f.priority} onChange={set("priority")}>{["Highest", "High", "Medium", "Low"].map((x) => <option key={x}>{x}</option>)}</select></label>
          </div>
          <label className="field">환경<input value={f.environment} onChange={set("environment")} /></label>
          <label className="field">사전 조건<input value={f.precondition} onChange={set("precondition")} /></label>
          <label className="field">재현 절차 <span className="hint">한 줄에 한 단계</span><textarea rows={4} value={f.steps.join("\n")} onChange={set("steps")} /></label>
          <label className="field">기대 결과<textarea rows={2} value={f.expected} onChange={set("expected")} /></label>
          <label className="field">실제 결과<textarea rows={2} value={f.actual} onChange={set("actual")} /></label>
          <label className="field">메모 <span className="hint">기각한 이유나 고친 버전. 같은 결함이 다시 나오면 보여 줍니다.</span><input value={f.note ?? ""} onChange={set("note")} /></label>
        </div>
        <div className="col">
          {d.screenshot ? <a href={d.screenshot} target="_blank"><img className="screenshot" src={d.screenshot} alt="증적 스크린샷" /></a> : <div className="empty small">스크린샷 없음</div>}
          <div className="row">
            <input ref={pick} type="file" accept="image/*" hidden aria-label={`${d.title} 화면 이미지`} onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; if (x) attach(x); }} />
            <button className="btn sm" disabled={!!busy} onClick={() => pick.current?.click()}>{d.screenshot ? "화면 바꾸기" : "화면 붙이기"}</button>
            {d.screenshot && <button className="btn sm ghost" disabled={!!busy} onClick={() => confirm("이 결함에서 화면을 뺄까요?") && act({ type: "shotDefect", defectId: d.id, shot: null }, "화면을 뺐습니다")}>화면 빼기</button>}
          </div>
        </div>
      </div>
      <div className="row mt">
        {isOpenDefect(d) ? (<>
          <button className="btn danger" onClick={() => close("dismissed", "기각했습니다")}>기각</button>
          {others.length > 0 && <select style={{ width: 190 }} aria-label="같은 결함으로 묶기" value="" disabled={!!busy || dirty} title={dirty ? "고치던 내용을 먼저 저장하세요" : "원인이 같은 결함을 하나만 남깁니다. 이 결함은 중복으로 닫힙니다"} onChange={(e) => { const to = others.find((x) => x.id === e.target.value); if (to && confirm(`"${d.title}"을(를) 닫고 "${to.title}" 하나로 묶을까요?`)) act({ type: "mergeDefect", defectId: d.id, into: to.id }, "하나로 묶었습니다"); }}><option value="">같은 결함으로 묶기…</option>{others.map((x) => <option key={x.id} value={x.id}>{x.tcId === DIRECT ? "" : `${x.tcId} · `}{x.title.slice(0, 60)}</option>)}</select>}
          <button className={`btn ${d.passedRunId ? "primary" : ""}`} onClick={() => close("resolved", "해결로 닫았습니다")}>해결로 닫기</button>
        </>) : (
          <button className="btn" onClick={() => act({ type: "updateDefect", defectId: d.id, patch: { status: "draft" } }, "복구했습니다")}>복구</button>
        )}
        <span className="grow" />
        <a className="btn sm" href={`/api/projects/${projectId}/export?type=jira-json&defectId=${d.id}`} target="_blank">Jira JSON</a>
        <button className="btn sm" onClick={async () => {
          const md = `## ${f.title}\n\n- 심각도/우선순위: ${f.severity} / ${f.priority}\n- 추적: ${d.reqId} · ${d.tcId}\n- 환경: ${f.environment}\n- 사전 조건: ${f.precondition}\n\n**재현 절차**\n${f.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\n**기대 결과**: ${f.expected}\n\n**실제 결과**: ${f.actual}\n`;
          try { await navigator.clipboard.writeText(md); setSaid("복사했습니다"); } catch { setSaid("복사하지 못함"); }
          setTimeout(() => setSaid(""), 2500);
        }}><span aria-live="polite">{said || "Markdown 복사"}</span></button>
        <button className="btn" disabled={!dirty} onClick={() => commit((patch, was) => act({ type: "updateDefect", defectId: d.id, was, patch }, "저장했습니다"))}>저장</button>
        {d.status === "draft" && (
          <RunBtn busy={busy} id="registerDefect" disabled={!jira || dirty} onClick={() => act({ type: "registerDefect", defectId: d.id }, "Jira에 등록했습니다")}>Jira 등록</RunBtn>
        )}
      </div>
      </>}
    </div>
  );
}
