"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import TopBar from "./TopBar";
import { call, fmtTime } from "./api";
import { Badge, type View } from "./ui";
import { SpecStage, AnalysisStage, DesignStage } from "./StageAnalysisDesign";
import { TcStage } from "./StageTc";
import { RunStage, DefectStage } from "./StageRunDefect";

const ENGINE: Record<string, string> = { claude: "Claude", demo: "데모 엔진 (사전 생성 결과)", rules: "규칙 엔진" };

export default function ProjectView({ id }: { id: string }) {
  const router = useRouter();
  const [view, setView] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; err?: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const notify = (msg: string, isErr = false) => {
    setToast({ msg, err: isErr });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), isErr ? 6000 : 2500);
  };

  const load = useCallback(async () => {
    try {
      setView(await call<View>(`/api/projects/${id}`));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  // 실행 중이면 진행 상황을 폴링
  const running = view?.project.runs.some((r) => r.status === "queued" || r.status === "running");
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, [running, load]);

  const act = useCallback(async (body: Record<string, unknown>, okMsg?: string) => {
    setBusy(String(body.type));
    try {
      setView(await call<View>(`/api/projects/${id}`, body));
      if (okMsg) notify(okMsg);
      return true;
    } catch (e) {
      notify((e as Error).message, true);
      return false;
    } finally {
      setBusy(null);
    }
  }, [id]);

  if (err) return (<><TopBar /><div className="container"><div className="callout err">{err}</div></div></>);
  if (!view) return (<><TopBar /><div className="container empty"><span className="spin" /></div></>);

  const p = view.project;
  const openP0 = p.analysis?.questions.filter((q) => q.priority === "P0" && q.status === "open").length ?? 0;
  const lastRun = p.runs[0];
  const liveDefects = p.defects.filter((d) => d.status !== "dismissed");
  const steps = [
    { t: "기획서", s: `${p.spec.split("\n").length}줄 · 정책 ${p.policy ? "있음" : "없음"}`, done: true },
    { t: "① 요구사항 분석", s: p.analysis ? `문의 ${p.analysis.questions.length}건${openP0 ? ` · P0 미해결 ${openP0}` : ""}` : "PM 문의표 생성", done: !!p.analysis },
    { t: "② 테스트 설계", s: p.design ? `REQ ${p.design.requirements.length} · 게이트 ${p.design.gate.score}점` : "인벤토리 · 매트릭스", done: !!p.design },
    { t: "③ TC 생성", s: p.tcs.length ? `${p.tcs.filter((t) => t.status !== "deleted").length}건 · 게이트 ${p.tcGate?.score ?? "-"}점` : "표준 16컬럼", done: p.tcs.length > 0 },
    { t: "④ 실행", s: lastRun ? (lastRun.status === "done" ? `P ${lastRun.results.filter((r) => r.status === "PASS").length} / F ${lastRun.results.filter((r) => r.status === "FAIL").length} / B ${lastRun.results.filter((r) => r.status === "BLOCKED").length}` : lastRun.status === "error" ? "오류" : `실행 중 ${lastRun.results.length}/${lastRun.tcIds.length}`) : "워커가 브라우저 실행", done: lastRun?.status === "done" },
    { t: "⑤ 결함", s: liveDefects.length ? `${liveDefects.length}건 (등록 ${liveDefects.filter((d) => d.status === "registered").length})` : "FAIL → 리포트", done: liveDefects.length > 0 },
  ];
  const nextTab = steps.findIndex((s) => !s.done);
  // 처음 열었을 때만 '다음 할 단계'로 이동하고, 이후에는 사용자가 고른 탭을 유지
  const current = tab ?? (nextTab === -1 ? 5 : Math.max(1, nextTab));
  if (tab === null) queueMicrotask(() => setTab(current));
  const props = { view, act, busy, go: setTab };

  return (
    <>
      <TopBar>
        <span className="small muted">
          엔진: <b>{ENGINE[p.engine] ?? p.engine}</b>
          {view.env.claude ? ` · ${view.env.model}` : " · API 키 없음"}
        </span>
      </TopBar>
      <div className="container">
        <div className="row">
          <h1 className="grow">{p.name}</h1>
          <span className="muted small">최근 변경 {fmtTime(p.updatedAt)}</span>
          <button className="btn sm danger" onClick={async () => { if (confirm("이 과제를 삭제할까요? 되돌릴 수 없습니다.")) { await call(`/api/projects/${id}`, undefined, "DELETE"); router.push("/"); } }}>삭제</button>
        </div>
        {!view.env.claude && (
          <div className="callout mt small">
            {p.engine === "demo"
              ? "API 키 없이 시연 중입니다. ①~③은 미리 만들어 둔 AI 결과를 쓰고, 게이트 검사·실행·결함 등록은 실제로 동작합니다."
              : "API 키가 없어 규칙 엔진으로 동작합니다. .env에 ANTHROPIC_API_KEY를 넣으면 Claude가 문맥을 이해해 분석·설계·TC를 생성합니다."}
          </div>
        )}

        <div className="stepper" style={{ gridTemplateColumns: "repeat(6, 1fr)" }}>
          {steps.map((s, i) => (
            <button key={s.t} className={`step ${s.done ? "done" : ""} ${current === i ? "active" : ""}`} onClick={() => setTab(i)}>
              <div className="n">{s.done ? "✓ 완료" : i === nextTab ? "다음 단계" : "대기"}</div>
              <div className="t">{s.t}</div>
              <div className="s">{s.s}</div>
            </button>
          ))}
        </div>

        {current === 0 && <SpecStage {...props} />}
        {current === 1 && <AnalysisStage {...props} />}
        {current === 2 && <DesignStage {...props} />}
        {current === 3 && <TcStage {...props} />}
        {current === 4 && <RunStage {...props} />}
        {current === 5 && <DefectStage {...props} />}

        <div className="panel mt">
          <div className="panel-head"><h3>활동 로그</h3></div>
          <ul className="events">
            {p.events.slice(0, 12).map((e, i) => (
              <li key={i}><time>{fmtTime(e.at)}</time>{e.message}</li>
            ))}
          </ul>
        </div>
      </div>
      {toast && <div className={`toast ${toast.err ? "err" : ""}`}>{toast.msg}</div>}
      {busy && ["analyze", "design", "generateTcs"].includes(busy) && view.env.claude && (
        <div className="toast"><span className="spin" /> Claude가 작성 중입니다… (1~3분 걸릴 수 있어요)</div>
      )}
    </>
  );
}

export { Badge };
