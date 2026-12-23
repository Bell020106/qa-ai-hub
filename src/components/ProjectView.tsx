"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import TopBar from "./TopBar";
import { ApiError, call, fmtTime } from "./api";
import { unsaved, Badge, type View } from "./ui";
import { SpecStage, AnalysisStage, DesignStage } from "./StageAnalysisDesign";
import Misread from "./Misread";
import { finalStatus } from "@/lib/trace";
import { isOpenDefect } from "@/lib/types";
import { TcStage } from "./StageTc";
import { RunStage, DefectStage } from "./StageRunDefect";

const ENGINE: Record<string, string> = { claude: "Claude", demo: "데모 엔진 (사전 생성 결과)", rules: "규칙 엔진" };

/** 화면이 보고 있는 문의표·설계·TC가 언제 만든 것인가. 다시 만들면 번호가 같아도 내용이 다르다. */
const seenOf = ({ project: p }: View) => ({ analysis: p.analysis?.createdAt ?? "", design: p.design?.createdAt ?? "", tc: p.tcVersion ?? 0 });
/** 단계마다 주소를 두어 뒤로 가기, 새로고침, 즐겨찾기가 보던 단계로 가게 한다 */
const HASH = ["spec", "analysis", "design", "tc", "run", "defect"];
const stepAt = () => HASH.indexOf(window.location.hash.slice(1).split("/")[0]);
const LEAVE = "저장하지 않은 수정이 있습니다. 버리고 이동할까요?";
const STALE = "다른 창에서 기획서나 TC를 다시 만들었습니다.";

export default function ProjectView({ id }: { id: string }) {
  const router = useRouter();
  const [view, setView] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; err?: boolean } | null>(null);
  const [allLog, setAllLog] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const notify = (msg: string, isErr = false) => {
    setToast({ msg, err: isErr });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), isErr ? 6000 : 2500);
  };

  const seen = useRef<View | null>(null);
  const [stale, setStale] = useState(false);
  const acts = useRef(0);
  const [epoch, setEpoch] = useState(0);
  const show = useCallback((v: View) => { seen.current = v; setView(v); }, []);

  const load = useCallback(async () => {
    const at = acts.current;
    try {
      const v = await call<View>(`/api/projects/${id}`);
      if (at !== acts.current) return; // 읽는 사이에 저장했으면 옛 내용이다
      const rebuilt = seen.current && JSON.stringify(seenOf(seen.current)) !== JSON.stringify(seenOf(v));
      // 적고 있던 내용이 사라지거나 다른 TC에 섞이지 않도록 바꾸지 않고 알린다
      if (rebuilt && unsaved.current) return setStale(true);
      if (rebuilt) {
        // 다시 만든 TC는 번호가 같아도 다른 것이다
        window.history.replaceState(null, "", window.location.hash.split("/")[0]);
        setEpoch((n) => n + 1);
      }
      show(v);
    } catch (e) {
      // 이미 화면이 떠 있으면 잠깐 끊긴 것만으로 적던 내용까지 치우지 않는다
      if (!seen.current) setErr((e as Error).message);
    }
  }, [id, show]);

  useEffect(() => { load(); }, [load]);

  // 다른 창에서 고친 내용을, 이 창으로 돌아왔을 때 보여 준다
  useEffect(() => {
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [load]);

  const refresh = () => {
    unsaved.current = false;
    setStale(false);
    load();
  };

  // 실행 중이면 진행 상황을 폴링
  const waiting = (s?: string) => s === "queued" || s === "running";
  const running = waiting(view?.project.scan?.status) || view?.project.runs.some((r) => r.kind !== "manual" && waiting(r.status));
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, [running, load]);

  // 수동 실행은 여러 명이 나눠 하므로 다른 창의 기록을 계속 가져온다
  const together = tab === 4 && !!view?.project.runs.some((r) => r.kind === "manual" && r.status === "running");
  useEffect(() => {
    if (!together || running) return;
    const t = setInterval(() => { if (!document.hidden) load(); }, 3000);
    return () => clearInterval(t);
  }, [together, running, load]);

  const act = useCallback(async (body: Record<string, unknown>, okMsg?: string) => {
    setBusy(String(body.type));
    acts.current++;
    try {
      const v = await call<View>(`/api/projects/${id}`, { ...body, seen: seen.current ? seenOf(seen.current) : undefined });
      acts.current++;
      show(v);
      if (okMsg) notify(okMsg);
      return true;
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      if (code === "stale" && unsaved.current) setStale(true);
      else notify(code === "stale" ? `${STALE} 최신 내용을 불러왔으니 확인하고 다시 해 주세요.` : (e as Error).message, true);
      if (code) void load();
      return false;
    } finally {
      setBusy(null);
    }
  }, [id, load, show]);

  // 새로고침하거나 탭을 닫을 때도 고치던 글을 지킨다. 설치한 앱에서는 electron/main.cjs가 묻는 창을 띄운다
  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => { if (unsaved.current) e.preventDefault(); };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, []);

  // 뒤로 가기·앞으로 가기로 단계를 옮긴다
  useEffect(() => {
    if (tab === null) return;
    const move = () => {
      const i = stepAt();
      const other = i === tab && window.location.hash.includes("/"); // 다른 TC의 주소를 붙여 넣음
      if (i < 0 || (i === tab && !other)) return;
      if (unsaved.current && !confirm(LEAVE)) return window.history.pushState(null, "", `#${HASH[tab]}`);
      if (other) setEpoch((n) => n + 1);
      setTab(i);
    };
    window.addEventListener("popstate", move);
    return () => window.removeEventListener("popstate", move);
  }, [tab]);

  // 창을 여러 개 띄워 두었을 때 어느 과제인지 구별되게 한다
  const heading = view?.project.name;
  useEffect(() => {
    if (heading) document.title = `${heading} · QA AI Hub`;
    return () => { document.title = "QA AI Hub"; };
  }, [heading]);

  if (err) return (<><TopBar /><div className="container"><div className="callout err row"><span className="grow">{err}</span><button className="btn sm" onClick={() => { setErr(""); load(); }}>다시 시도</button><button className="btn sm primary" onClick={() => router.push("/")}>과제 목록으로</button></div></div></>);
  if (!view) return (<><TopBar /><div className="container empty"><span className="spin" /></div></>);

  const p = view.project;
  const openP0 = p.analysis?.questions.filter((q) => q.priority === "P0" && q.status === "open").length ?? 0;
  const lastRun = p.runs[0];
  const count = (s: string) => lastRun?.results.filter((r) => finalStatus(r) === s).length ?? 0;
  const liveDefects = p.defects.filter(isOpenDefect);
  const steps = [
    { t: "기획서", s: `${p.spec.split("\n").length}줄 · 정책 ${p.policy ? "있음" : "없음"}`, done: true },
    { t: "① 요구사항 분석", s: p.analysis ? `문의 ${p.analysis.questions.length}건${openP0 ? ` · P0 미해결 ${openP0}` : ""}` : "PM 문의표 생성", done: !!p.analysis },
    { t: "② 테스트 설계", s: p.design ? `REQ ${p.design.requirements.length} · 게이트 ${p.design.gate.score}점` : "인벤토리 · 매트릭스", done: !!p.design },
    { t: "③ TC 생성", s: p.tcs.length ? `${p.tcs.filter((t) => t.status !== "deleted").length}건 · 게이트 ${p.tcGate?.score ?? "-"}점` : "표준 16컬럼", done: p.tcs.length > 0 },
    { t: "④ 실행", s: lastRun ? (lastRun.status === "done" ? `P ${count("PASS")} / F ${count("FAIL")} / B ${count("BLOCKED")}` : lastRun.status === "error" ? "오류" : `${lastRun.kind === "manual" ? "수동 기록" : "실행 중"} ${lastRun.results.length}/${lastRun.tcIds.length}`) : "워커가 브라우저 실행", done: lastRun?.status === "done" },
    { t: "⑤ 결함", s: liveDefects.length ? `${liveDefects.length}건 (등록 ${liveDefects.filter((d) => d.status === "registered").length})` : "FAIL → 리포트", done: liveDefects.length > 0 },
  ];
  const nextTab = steps.findIndex((s) => !s.done);
  // 처음 열었을 때만 '다음 할 단계'로 이동하고, 이후에는 사용자가 고른 탭을 유지
  const current = tab ?? (nextTab === -1 ? 5 : Math.max(1, nextTab));
  if (tab === null) queueMicrotask(() => {
    const asked = stepAt();
    if (asked < 0) window.history.replaceState(null, "", `#${HASH[current]}`);
    setTab(asked < 0 ? current : asked);
  });
  const go = (i: number) => {
    if (i !== current && unsaved.current && !confirm(LEAVE)) return;
    if (i !== current) window.history.pushState(null, "", `#${HASH[i]}`);
    setTab(i);
  };
  const rename = async () => {
    if (name !== null && (name.trim() === p.name || (await act({ type: "rename", fields: { name } }, "이름을 바꿨습니다")))) setName(null);
  };
  const props = { view, act, busy, go };

  return (
    <>
      <TopBar>
        <span className="small muted">
          엔진: <b>{ENGINE[p.engine] ?? p.engine}</b>
          {view.env.claude ? ` · ${view.env.model}` : " · API 키 없음"}
        </span>
      </TopBar>
      <main className="container">
        <div className="row">
          {name === null ? (
            <><h1>{p.name}</h1><button className="btn sm ghost" onClick={() => setName(p.name)}>이름 바꾸기</button><button className="btn sm ghost" title="기획서·설정·답변·설계·TC를 그대로 가져간 새 과제를 만듭니다. 실행 기록과 결함은 비웁니다" onClick={() => call<{ id: string }>("/api/projects", { copyOf: id }).then((r) => router.push(`/projects/${r.id}`), (e) => notify(`복제하지 못했습니다. ${(e as Error).message}`, true))}>복제</button></>
          ) : (
            <form className="row" onSubmit={(e) => { e.preventDefault(); rename(); }}>
              <input aria-label="과제 이름" autoFocus maxLength={100} style={{ width: 320 }} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape" && !e.nativeEvent.isComposing) { e.preventDefault(); setName(null); } }} />
              <button className="btn sm primary" disabled={!name.trim() || !!busy}>저장</button>
              <button type="button" className="btn sm" onClick={() => setName(null)}>취소</button>
            </form>
          )}
          <span className="badge accent">{view.domain.label}</span>
          <span className="grow" />
          <span className="muted small">최근 변경 {fmtTime(p.updatedAt)}</span>
          {p.tcs.length > 0 && <a className="btn sm" title="TC, 요구사항 추적표, PM 문의표, 결함을 시트로 나눠 엑셀 파일 하나로 받습니다" href={`/api/projects/${id}/export?type=all-xlsx`}>산출물 엑셀</a>}
          <a className="btn sm" title="다른 PC의 QA AI Hub에서 [과제 파일 가져오기]로 열 수 있습니다. 하던 수동 실행은 받은 쪽에서 이어서 할 수 있고, 스크린샷은 들어가지 않습니다" href={`/api/projects/${id}/export?type=project-json`}>과제 파일로 내보내기</a>
          <button className="btn sm danger" onClick={() => confirm(`"${p.name}" 과제를 삭제할까요? TC ${p.tcs.length}건, 실행 ${p.runs.length}회, 결함 ${p.defects.length}건도 함께 지워지며 되돌릴 수 없습니다.`) && call(`/api/projects/${id}`, undefined, "DELETE").then(() => router.push("/"), (e) => notify(`삭제하지 못했습니다. ${(e as Error).message}`, true))}>삭제</button>
        </div>
        {!view.env.claude && (
          <div className="callout mt small">
            {p.engine === "demo"
              ? "API 키 없이 시연 중입니다. ①~③은 미리 만들어 둔 AI 결과를 쓰고, 게이트 검사·실행·결함 등록은 실제로 동작합니다."
              : "API 키가 없어 규칙 엔진으로 동작합니다. .env에 ANTHROPIC_API_KEY를 넣으면 Claude가 문맥을 이해해 분석·설계·TC를 생성합니다."}
          </div>
        )}

        {stale && <div className="callout err row stale" role="alert"><span className="grow">{STALE} 지금 적은 내용은 <b>저장되지 않았습니다</b>. 필요한 부분을 복사해 둔 뒤 최신 내용을 불러오세요.</span><button className="btn sm" onClick={refresh}>최신 내용 불러오기</button></div>}

        <div className="stepper">
          {steps.map((s, i) => (
            <button key={s.t} aria-current={current === i ? "step" : undefined} className={`step ${s.done ? "done" : ""} ${current === i ? "active" : ""}`} onClick={() => go(i)}>
              <div className="n">{s.done ? "✓ 완료" : i === nextTab ? "다음 단계" : "대기"}</div>
              <div className="t">{s.t}</div>
              <div className="s">{s.s}</div>
            </button>
          ))}
        </div>

        <div id="stage" tabIndex={-1} />
        <Fragment key={epoch}>
        {current === 0 && <SpecStage {...props} />}
        <Misread {...props} />
        {current === 1 && <AnalysisStage {...props} />}
        {current === 2 && <DesignStage {...props} />}
        {current === 3 && <TcStage {...props} />}
        {current === 4 && <RunStage {...props} />}
        {current === 5 && <DefectStage {...props} />}
        </Fragment>

        <div className="panel mt">
          <div className="panel-head"><h3>활동 로그</h3></div>
          <ul className="events">
            {p.events.slice(0, allLog ? undefined : 12).map((e, i) => (
              <li key={i}><time>{fmtTime(e.at)}</time>{e.message}</li>
            ))}
          </ul>
          {p.events.length > 12 && <button className="btn sm mt" onClick={() => setAllLog(!allLog)}>{allLog ? "최근 것만 보기" : `이전 기록 ${p.events.length - 12}건 더 보기`}</button>}
        </div>
      </main>
      {toast && <div role={toast.err ? "alert" : "status"} className={`toast ${toast.err ? "err" : ""}`}>{toast.msg}</div>}
      {busy && ["analyze", "design", "generateTcs"].includes(busy) && view.env.claude && (
        <div className="toast"><span className="spin" /> Claude가 작성 중입니다… (1~3분 걸릴 수 있어요)</div>
      )}
    </>
  );
}

export { Badge };
