"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { splitRequirements } from "@/lib/engine/rules";
import { newlyRead, reqTexts } from "@/lib/reqs";
import { specChange } from "@/lib/specChange";
import { readTable } from "@/lib/readFile";
import FileLoad from "./FileLoad";
import DomainFields from "./DomainFields";
import { ActionEditor, targetsOf } from "./StageTc";
import { useDraft } from "./useDraft";
import { diffLines } from "@/lib/diff";
import { traceOf, traceText } from "@/lib/trace";
import { answerGap, readReply } from "@/lib/answers";
import { sameButNumbers } from "@/lib/carry";
import { Badge, Empty, Gate, RunBtn, unsaved, WorkerWait, type StageProps } from "./ui";
import type { Question } from "@/lib/types";

// ── 기획서 원문 + 실행 설정 ────────────────────────────────────
function SpecPanel({ view, act, busy, go, onDirty, keep }: StageProps & { onDirty: (x: boolean) => void; keep: boolean }) {
  const p = view.project;
  const [draft, setDraft] = useState<{ spec: string; policy: string } | null>(null);
  const [fileErr, setFileErr] = useState("");
  const dirty = !!draft && (draft.spec.trim() !== p.spec.trim() || draft.policy.trim() !== p.policy.trim());
  useEffect(() => { onDirty(dirty); }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  // 몇 번 전 내용과 견줄지 고른다. 0이 바로 전이다
  const [back, setBack] = useState(0);
  const history = p.specHistory ?? [];
  const last = history[back] ?? history[0];
  // 저장하면 무엇이 다시 만들어지는지 미리 알린다
  const change = useMemo(() => {
    if (!draft) return null;
    return specChange(splitRequirements(p.spec), splitRequirements(draft.spec));
  }, [draft, p.spec]);
  const pre = { whiteSpace: "pre-wrap", margin: 0, maxHeight: 460, overflow: "auto" } as const;
  const save = async () => {
    if (!draft || !(await act({ type: "reviseSpec", ...draft }, "기획서를 바꾸고 다시 분석했습니다"))) return;
    setDraft(null);
    setBack(0);
    // 아래 실행 설정에 저장하지 않은 것이 있으면 여기 남아 저장하게 한다
    if (!keep) { unsaved.current = false; go(1); }
  };
  return (
    <>
      <div className="row">
        <span className="muted small grow">기획서가 바뀌면 여기서 고치세요. 바뀌지 않은 요구사항의 PM 답변과 TC 검수·수정 내용은 이어받습니다.</span>
        {draft ? (
          <>
            <button className="btn" onClick={() => (!dirty || confirm("고친 내용을 버릴까요?")) && setDraft(null)}>취소</button>
            <RunBtn busy={busy} id="reviseSpec" disabled={!dirty || !draft.spec.trim()} onClick={save}>저장하고 다시 분석</RunBtn>
          </>
        ) : <button className="btn" onClick={() => setDraft({ spec: p.spec, policy: p.policy })}>기획서 수정</button>}
      </div>
      {draft && <div className="row"><FileLoad filled={false} onError={setFileErr} onText={(spec) => setDraft({ ...draft, spec })} /></div>}
      {draft && dirty && change && (
        <div className="callout small" role="status" aria-label="바뀌는 요구사항">
          {change.summary}
          {change.edited.slice(0, 5).map((e) => <div key={e.to}>바뀜: <span className="muted">{e.from}</span> → {e.to}</div>)}
          {change.edited.length > 5 && <div className="muted">… 바뀐 것 {change.edited.length - 5}개 더</div>}
          {change.come.slice(0, 5).map((t, i) => <div key={`+${i}`}>+ {t}</div>)}
          {change.come.length > 5 && <div className="muted">… 새로 생긴 것 {change.come.length - 5}개 더</div>}
          {change.gone.slice(0, 5).map((t, i) => <div key={`-${i}`} className="muted">− {t}</div>)}
          {change.gone.length > 5 && <div className="muted">… 사라진 것 {change.gone.length - 5}개 더</div>}
        </div>
      )}
      {draft && fileErr && <div className="callout err small">{fileErr}</div>}
      <div className="grid2">
        {([["spec", "기획서"], ["policy", "도메인 마스터 정책"]] as const).map(([k, title]) => (
          <div className="panel" key={k}>
            <div className="panel-head"><h3>{title}</h3></div>
            {draft
              ? <textarea aria-label={title} rows={18} value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
              : <pre style={pre}>{p[k] || "(등록된 정책 없음)"}</pre>}
          </div>
        ))}
      </div>
      {last && !draft && (
        <details className="panel">
          <summary><b>이전 내용과 비교</b> <span className="muted small">지금까지 {history.length}번 고침 · 마지막 {new Date(history[0].replacedAt).toLocaleString("ko-KR")}</span></summary>
          {history.length > 1 && (
            <label className="row small" style={{ marginTop: 10 }}>견줄 내용
              <select aria-label="견줄 이전 내용" style={{ width: 320 }} value={history.indexOf(last)} onChange={(e) => setBack(Number(e.target.value))}>
                {history.map((h, i) => <option key={h.replacedAt + i} value={i}>{i ? `${i + 1}번 전` : "바로 전"} ({new Date(h.replacedAt).toLocaleString("ko-KR")}까지 쓴 내용)</option>)}
              </select>
            </label>
          )}
          {(last.spec !== p.spec || last.policy !== p.policy) && <div className="row" style={{ marginTop: 10 }}><button className="btn sm" onClick={() => setDraft({ spec: last.spec, policy: last.policy })}>이 내용으로 되돌리기</button><span className="muted small">편집 칸에 불러옵니다. [저장하고 다시 분석]을 눌러야 바뀝니다.</span></div>}
          {last.spec === p.spec && last.policy === p.policy && <p className="muted small">지금 내용과 같습니다.</p>}
          {([["기획서", last.spec, p.spec], ["정책", last.policy, p.policy]] as const).filter(([, a, b]) => a !== b).map(([t, a, b]) => (
            <pre key={t} style={{ ...pre, marginTop: 10 }}>{diffLines(a, b).map((l, i) => (
              <div key={i} style={l.kind === "same" ? undefined : { background: l.kind === "add" ? "var(--pass-soft)" : "var(--fail-soft)" }}>{l.kind === "add" ? "+ " : l.kind === "del" ? "− " : "  "}{l.text}</div>
            ))}</pre>
          ))}
        </details>
      )}
    </>
  );
}

export function SpecStage({ view, act, busy, go }: StageProps) {
  const p = view.project;
  const [targetUrl, setTargetUrl] = useState(p.targetUrl);
  const [screenMap, setScreenMap] = useState(p.screenMap);
  const [dom, setDom] = useState({ domain: p.domain ?? "general", domainName: p.domainName ?? "", riskWords: p.riskWords ?? "" });
  const [setup, setSetup] = useState(p.setup ?? []);
  const [path, setPath] = useState("/");
  // 워커가 읽어 온 요소가 저장되면 편집 중인 칸에도 반영
  useEffect(() => { setScreenMap(p.screenMap); setBase((b) => ({ ...b, screenMap: p.screenMap })); }, [p.screenMap]);
  const scanning = p.scan?.status === "queued" || p.scan?.status === "running";
  const all = { targetUrl, screenMap, setup, ...dom };
  // 다른 창에서 바꾼 설정을 되돌리지 않도록 이 창에서 고친 것만 보낸다
  const [base, setBase] = useState<Record<string, unknown>>(all);
  const fields = Object.fromEntries(Object.entries(all).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(base[k])));
  const [writing, setWriting] = useState(false);
  const touched = writing || Object.keys(fields).length > 0;
  useEffect(() => { unsaved.current = touched; return () => { unsaved.current = false; }; }, [touched]);
  const saveFields = async (ok: Promise<boolean>) => { if (await ok) setBase((b) => ({ ...b, ...fields })); };
  return (
    <div className="col">
      <SpecPanel view={view} act={act} busy={busy} go={go} onDirty={setWriting} keep={Object.keys(fields).length > 0} />
      <div className="panel col">
        <h3>분야</h3>
        <DomainFields value={dom} onChange={setDom} />
        <div className="row"><span className="muted small grow">분야를 바꾸면 ① 분석을 다시 실행해야 결과에 반영됩니다.</span><RunBtn primary={false} busy={busy} id="updateSettings" onClick={async () => { if (await act({ type: "updateSettings", fields: dom }, "저장했습니다")) setBase((b) => ({ ...b, ...dom })); }}>분야 저장</RunBtn></div>
      </div>
      <div className="panel col">
        <h3>실행 설정</h3>
        <label className="field">테스트 대상 URL<input value={targetUrl} onChange={(e) => setTargetUrl(e.target.value)} placeholder="https://staging.example.com" /></label>
        <div className="row">
          <label className="field grow">화면 경로 <span className="hint">워커가 이 화면을 열어 입력란·버튼·문구 영역을 찾아 아래에 채웁니다. 누르거나 입력하지는 않습니다.</span>
            <input value={path} onChange={(e) => setPath(e.target.value)} placeholder="/login" />
          </label>
          <button className="btn" style={{ alignSelf: "flex-end" }} disabled={!!busy || scanning || !targetUrl.trim()} onClick={() => saveFields(act({ type: "scanScreen", path, fields }, "워커에 요청했습니다"))}>{scanning && <span className="spin" />}화면에서 읽어 오기</button>
        </div>
        {p.scan?.message && !scanning && <div className={`callout small ${p.scan.status === "error" ? "err" : ""}`}>{p.scan.message}</div>}
        {p.scan?.status === "queued" && <WorkerWait env={view.env} />}
        <label className="field">화면 요소 정의 <span className="hint">한 줄에 “요소 위치 (공백 2칸 이상) 설명”. label=이메일 · role=button:저장 · placeholder=검색 · text=완료 · css=#id, 접두어가 없으면 data-testid. 같은 버튼이 여러 줄에 있으면 {"row=제주 07:00 >> role=button:예약"}, 설문 문항처럼 제목이 붙은 묶음은 {"group=배송은 어떠셨나요? >> label=만족"}, 이름 옆의 +/− 버튼이나 달력 날짜는 가까운 글자로 {"near=성인 >> role=button:+"}, 내부 프레임은 {"frame=주소 검색 >> label=도로명"}. TC의 실행 액션을 만들 때 씁니다.</span>
          <textarea rows={8} style={{ fontFamily: "Consolas, monospace", fontSize: 12.5 }} value={screenMap} onChange={(e) => setScreenMap(e.target.value)} />
        </label>
        <ActionEditor actions={setup} targets={targetsOf(screenMap)} onChange={setSetup} title="로그인·준비 동작"
          hint="실행할 때 처음 한 번만 수행하고, 그 로그인 상태로 모든 TC와 화면 읽기를 시작합니다. 비밀번호는 값에 {{TEST_PASSWORD}}처럼 쓰고 실제 값은 .env에 두세요. (선택)" />
        <div className="row"><span className="grow" /><RunBtn busy={busy} id="updateSettings" onClick={() => saveFields(act({ type: "updateSettings", fields }, "저장했습니다"))}>저장</RunBtn></div>
      </div>
    </div>
  );
}

// ── ① 요구사항 분석 / PM 문의표 ─────────────────────────────────
export function AnalysisStage({ view, act, busy, go }: StageProps) {
  const p = view.project;
  const a = p.analysis;
  const [filter, setFilter] = useState("all");
  const [find, setFind] = useState("");
  const [pasting, setPasting] = useState(false);
  // 적어 둔 답변을 저장하지 않고 단계를 옮기기 전에 묻는다
  const edited = useRef(new Set<string>());
  const onDirty = useCallback((id: string, dirty: boolean) => {
    if (dirty) edited.current.add(id);
    else edited.current.delete(id);
    unsaved.current = edited.current.size > 0;
  }, []);

  const more = useMemo(() => newlyRead(p), [p]);

  if (!a)
    return (
      <Empty>
        <p>기획서와 도메인 정책을 대조해 <b>정책 갭</b>과 <b>PM 문의표(P0/P1/P2)</b>를 만듭니다.</p>
        <RunBtn busy={busy} id="analyze" onClick={() => act({ type: "analyze" }, "요구사항 분석 완료")}>① 요구사항 분석 실행</RunBtn>
      </Empty>
    );

  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (q: (typeof a.questions)[number]) =>
    (filter === "all" || (filter === "open" ? q.status === "open" : q.priority === filter)) &&
    words.every((w) => [q.id, q.reqRef, q.category, q.question, q.basis, q.answer].join(" ").toLowerCase().includes(w));
  const qs = a.questions.filter((q) => fits(q) || edited.current.has(q.id)); // 적고 있는 답은 가리지 않는다
  const open = a.questions.filter((q) => q.status === "open");
  const fresh = open.filter((q) => !q.sentAt);
  const count = (pr: string) => a.questions.filter((q) => q.priority === pr).length;
  const openP0 = a.questions.filter((q) => q.priority === "P0" && q.status === "open").length;

  return (
    <div className="col">
      <div className="panel">
        <div className="panel-head">
          <h2>요구사항 분석 결과</h2>
          <RunBtn primary={false} busy={busy} id="analyze" onClick={() => confirm("다시 분석하면 설계와 TC도 다시 만들어야 합니다. 바뀌지 않은 부분의 답변·검수·수정 내용은 이어받습니다. 계속할까요?") && act({ type: "analyze" }, "다시 분석했습니다")}>다시 분석</RunBtn>
          <RunBtn busy={busy} id="design" onClick={() => go(2)}>다음: ② 테스트 설계 →</RunBtn>
        </div>
        <p style={{ marginTop: 0 }}>{a.summary}</p>
        {more.length > 0 && (
          <details className="callout warn small mb">
            <summary>앱이 기획서를 더 자세히 읽게 되어 요구사항 <b>{more.length}개</b>를 새로 찾았습니다. [다시 분석]을 누르면 문의와 TC에 들어갑니다.</summary>
            <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>{more.map((t) => <li key={t}>{t}</li>)}</ul>
          </details>
        )}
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
          <h2>PM 문의표 <span className="small muted">답변 {a.questions.filter((q) => q.status === "answered").length}/{a.questions.filter((q) => q.status !== "dropped").length}</span></h2>
          <Badge k="P0">P0 {count("P0")}</Badge><Badge k="P1">P1 {count("P1")}</Badge><Badge k="P2">P2 {count("P2")}</Badge>
          <select style={{ width: 130 }} aria-label="문의 고르기" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">전체</option><option value="open">미답변만</option>{["P0", "P1", "P2"].map((x) => <option key={x} value={x}>{x}만</option>)}
          </select>
          <a className="btn sm" href={`/api/projects/${p.id}/export?type=questions-csv`}>엑셀용 CSV 내보내기</a>
          <CopyQuestions name={p.name} questions={open} act={act} />
          {fresh.length > 0 && fresh.length < open.length && <CopyQuestions name={p.name} questions={fresh} act={act} label={`새 문의 ${fresh.length}건만 복사`} />}
          <AnswerImport questions={a.questions} act={act} />
          <button className="btn sm" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>답변 붙여넣기</button>
        </div>
        {pasting && <AnswerPaste questions={a.questions} act={act} busy={busy} onDone={() => setPasting(false)} />}
        <NewQuestion p={p} act={act} busy={busy} />
        {openP0 > 0 && <div className="callout warn small mb">P0 문의 {openP0}건이 미해결입니다. 답변 없이 TC를 생성하면 해당 REQ는 '보류'로 설계되고 경고와 함께 넘어갑니다.</div>}
        {a.questions.length > 10 && <div className="row mb">
          <input style={{ maxWidth: 260 }} aria-label="문의 찾기" placeholder="번호·REQ·문장으로 찾기" value={find} onChange={(e) => setFind(e.target.value)} />
          {qs.length < a.questions.length && <span className="muted small" role="status">{a.questions.length}건 중 {qs.length}건</span>}
        </div>}
        <div className="table-wrap cards">
          <table>
            <thead><tr><th>ID</th><th>우선</th><th>분류</th><th>REQ</th><th style={{ width: "34%" }}>문의</th><th>근거</th><th style={{ width: "22%" }}>PM 답변</th></tr></thead>
            <tbody>{!qs.length && <tr><td colSpan={7}><div className="empty">{words.length || filter.startsWith("P") ? <>조건에 맞는 문의가 없습니다. <button className="btn sm" onClick={() => { setFind(""); setFilter("all"); }}>전체 보기</button></> : a.questions.length ? "모든 문의에 답이 있습니다. [다시 설계]를 누르면 답변이 요구사항과 TC에 반영됩니다." : "PM에게 물어볼 것이 없습니다."}</div></td></tr>}{qs.map((q) => <QuestionRow key={`${q.id}${a.createdAt}`} q={q} onDirty={onDirty} twins={q.answer ? a.questions.filter((x) => x !== q && x.status === "open" && !x.answer && x.question === q.question) : []} act={act} />)}</tbody>
          </table>
        </div>
      </div>

      {!!a.parkedAnswers?.length && (
        <div className="panel">
          <div className="panel-head"><h3>다시 확인할 이전 답변</h3><Badge k="P1">{a.parkedAnswers.length}</Badge></div>
          <p className="muted small" style={{ marginTop: 0 }}>근거가 된 요구사항이나 문의가 바뀌어 자동으로 이어받지 않은 답변입니다. 아직 맞는 답이면 위 문의에 옮겨 적으세요.</p>
          <ul style={{ margin: 0, paddingLeft: 18 }}>{a.parkedAnswers.map((q) => {
            const to = sameButNumbers(q, qs);
            return (
              <li key={q.question + q.basis}>
                {q.question}<br /><b>→ {q.answer}</b>
                {to && <> <button className="btn sm" disabled={!!busy} title={to.question} onClick={() => act({ type: "answerQuestion", qid: to.id, answer: q.answer, from: q.question }, `${to.id}에 옮겨 적었습니다. 숫자가 바뀌었으니 답변도 맞는지 확인하세요.`)}>숫자만 바뀐 {to.id}에 쓰기</button></>}
              </li>
            );
          })}</ul>
        </div>
      )}
    </div>
  );
}

/** 기획서를 읽다 QA가 떠올린 질문을 문의표에 더한다 */
function NewQuestion({ p, act, busy }: { p: StageProps["view"]["project"]; act: StageProps["act"]; busy: string | null }) {
  const blank = { question: "", priority: "P1", reqRef: "" };
  const [f, setF] = useState<typeof blank | null>(null);
  const reqs = useMemo(() => reqTexts(p), [p]);
  if (!f) return <div className="row mb"><button className="btn sm" onClick={() => setF(blank)}>+ 문의 추가</button><span className="small muted">기획서를 읽다 떠오른 질문을 더하세요. 다시 분석해도 남습니다.</span></div>;
  return (
    <form className="row mb" onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "addQuestion", patch: f }, "문의를 추가했습니다")) setF(null); }}>
      <input className="grow" autoFocus aria-label="물어볼 내용" placeholder="예: 알림은 하루에 몇 번까지 보내나요?" value={f.question} onChange={(e) => setF({ ...f, question: e.target.value })} />
      <select style={{ width: 70 }} aria-label="새 문의 우선순위" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{["P0", "P1", "P2"].map((x) => <option key={x}>{x}</option>)}</select>
      <select style={{ width: 240 }} aria-label="관련 요구사항" value={f.reqRef} onChange={(e) => setF({ ...f, reqRef: e.target.value })}><option value="">관련 요구사항 없음</option>{reqs.map((t, i) => <option key={i} value={`REQ-${String(i + 1).padStart(3, "0")}`}>{`REQ-${String(i + 1).padStart(3, "0")} ${t.slice(0, 40)}`}</option>)}</select>
      <button className="btn sm primary" disabled={!!busy || f.question.trim().length < 5}>추가</button>
      <button type="button" className="btn sm" onClick={() => (!f.question.trim() || confirm("적던 문의를 버릴까요?")) && setF(null)}>취소</button>
    </form>
  );
}

/** 물어본 지 며칠 됐는지. 오래된 것부터 다시 묻기 위함 */
function waited(at: string) {
  const day = (d: Date) => Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000);
  const n = day(new Date()) - day(new Date(at));
  return n > 0 ? `물어본 지 ${n}일` : "오늘 물어봄";
}

/** 미답변 문의를 메신저에 붙여 넣을 글로 복사한다 */
function CopyQuestions({ name, questions, act, label = "메신저용으로 복사" }: { name: string; questions: Question[]; act: StageProps["act"]; label?: string }) {
  const [said, setSaid] = useState("");
  const copy = async () => {
    const lines = questions.map((q) => `${q.id}. ${q.priority === "P0" ? "[먼저] " : ""}${q.question}${q.basis ? `\n   기획서: ${q.basis}` : ""}`);
    try {
      await navigator.clipboard.writeText(`[${name}] 기획서에서 확인할 것 ${questions.length}건\n\n${lines.join("\n")}\n\n답은 "Q-01 …"처럼 번호를 붙여 보내 주세요.`);
      setSaid(`${questions.length}건 복사함`);
      await act({ type: "sentQuestions", tcIds: questions.map((q) => q.id) });
    } catch {
      setSaid("복사하지 못함");
    }
    setTimeout(() => setSaid(""), 2500);
  };
  return <button className="btn sm" disabled={!questions.length} title="아직 답이 없는 문의만 메신저에 붙여 넣을 글로 복사합니다" onClick={copy}><span aria-live="polite">{said || label}</span></button>;
}

/** 메신저로 온 답을 붙여 넣으면 문의별로 나눠 보여 주고, 확인한 뒤 반영한다 */
function AnswerPaste({ questions, act, busy, onDone }: { questions: Question[]; act: StageProps["act"]; busy: string | null; onDone: () => void }) {
  const [text, setText] = useState("");
  const { answers, unknown, rest } = useMemo(() => readReply(text, questions), [text, questions]);
  const fresh = answers.flatMap(({ id, answer }) => { const q = questions.find((x) => x.id === id)!; return q.status !== "dropped" && q.answer !== answer ? [{ q, answer }] : []; });
  return (
    <form className="col mb" style={{ gap: 8 }} onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "answerQuestions", answers: fresh.map(({ q, answer }) => ({ qid: q.id, answer })) }, `답변 ${fresh.length}건을 반영했습니다`)) onDone(); }}>
      <label className="field">PM이 보낸 답 <span className="hint">“Q-01 할인 후 금액입니다”, “3번: 막아 주세요”처럼 번호로 시작하는 줄을 문의에 맞춥니다.</span>
        <textarea autoFocus rows={5} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {text.trim() && <div className="callout small" aria-label="읽은 답변">
        {!fresh.length && <div>새로 넣을 답변을 찾지 못했습니다. 답 앞에 문의 번호가 있는지 확인해 주세요.</div>}
        {fresh.map(({ q, answer }) => <div key={q.id} style={{ marginBottom: 6 }}><span className="muted">{q.id} {q.question}</span><br /><b style={{ whiteSpace: "pre-wrap" }}>→ {answer}</b>{q.answer && <span className="muted"> (지금 답: {q.answer})</span>}{answerGap(q.question, answer) && <div className="muted">{answerGap(q.question, answer)}이라 미답변으로 남습니다.</div>}</div>)}
        {rest.length > 0 && <div>어느 문의인지 알 수 없어 넣지 않습니다: {rest.join(" / ")}</div>}
        {unknown.length > 0 && <div>문의표에 없는 번호라 넣지 않습니다: {unknown.join(" / ")}</div>}
      </div>}
      <div className="row"><button className="btn sm primary" disabled={!!busy || !fresh.length}>답변 {fresh.length}건 반영</button><button type="button" className="btn sm" onClick={() => (!text.trim() || confirm("붙여 넣은 답을 버릴까요?")) && onDone()}>취소</button></div>
    </form>
  );
}

/** PM이 엑셀에서 답을 채워 보낸 문의표를 읽어 한 번에 반영한다 */
function AnswerImport({ questions, act }: { questions: Question[]; act: StageProps["act"] }) {
  const input = useRef<HTMLInputElement>(null);
  const load = async (file?: File) => {
    if (!file) return;
    try {
      const [head = [], ...rows] = await readTable(file, "문의");
      const [qi, ai, bi, ii] = [["문의"], ["답변", "PM 답변"], ["기획서 문장"], ["ID"]].map((names) => head.findIndex((h) => names.includes(h.trim())));
      if (qi < 0 || ai < 0) throw new Error("'문의'와 '답변' 열을 찾지 못했습니다. [엑셀용 CSV 내보내기]로 받은 파일에 답을 채워 주세요.");
      const norm = (s = "") => s.replace(/^'/, "").replace(/\s+/g, " ").trim();
      const filled = rows.map((r) => ({ question: norm(r[qi]), basis: bi < 0 ? "" : norm(r[bi]), id: ii < 0 ? "" : norm(r[ii]), answer: (r[ai] ?? "").replace(/^'(?=[=+@-])/, "").trim() })).filter((r) => r.answer);
      // 번호는 다시 분석하면 바뀔 수 있으므로 문의와 기획서 문장으로 찾는다. 문장이 같은 문의가 여럿이면 번호까지 보고, 그래도 모르면 넣지 않는다
      const found = filled.flatMap((r) => {
        const same = questions.filter((x) => norm(x.question) === r.question);
        const near = r.basis ? same.filter((x) => norm(x.basis) === r.basis) : same;
        const q = near.length > 1 ? near.find((x) => x.id === r.id) : near[0];
        return q ? [{ q, answer: r.answer }] : [];
      });
      const fresh = found.filter(({ q, answer }) => q.answer !== answer);
      const over = fresh.filter(({ q }) => q.answer).length;
      const lost = filled.length - found.length;
      const note = lost ? ` 지금 문의표에 없거나 어느 문의인지 알 수 없는 답변 ${lost}건은 넣지 않습니다.` : "";
      if (!fresh.length) return alert(`새로 반영할 답변이 없습니다.${note}`);
      if (confirm(`답변 ${fresh.length}건을 반영할까요?${over ? ` 이 중 ${over}건은 지금 적힌 답변을 바꿉니다.` : ""}${note}`))
        await act({ type: "answerQuestions", answers: fresh.map(({ q, answer }) => ({ qid: q.id, answer })) }, `답변 ${fresh.length}건을 반영했습니다`);
    } catch (e) {
      alert((e as Error).message);
    }
  };
  return (
    <>
      <input ref={input} type="file" accept=".csv,.xlsx,.tsv,.txt" hidden aria-label="답변 파일" onChange={(e) => { load(e.target.files?.[0]); e.target.value = ""; }} />
      <button className="btn sm" onClick={() => input.current?.click()}>답변 가져오기</button>
    </>
  );
}

function QuestionRow({ q, twins, act, onDirty }: { q: Question; twins: Question[]; act: StageProps["act"]; onDirty: (id: string, dirty: boolean) => void }) {
  const [{ answer: v }, setDraft, commit] = useDraft({ answer: q.answer ?? "" });
  const dirty = v !== (q.answer ?? "");
  const gap = answerGap(q.question, q.answer);
  const save = () => commit((_, was) => act({ type: "answerQuestion", qid: q.id, answer: v, was }, "답변 저장"));
  useEffect(() => { onDirty(q.id, dirty); return () => onDirty(q.id, false); }, [q.id, dirty, onDirty]);
  if (q.status === "dropped")
    return (
      <tr style={{ opacity: 0.6 }}>
        <td className="nowrap">{q.id}</td><td>{q.priority}</td><td className="nowrap small">{q.category}</td><td className="nowrap small">{q.reqRef ?? "-"}</td>
        <td colSpan={2}><s>{q.question}</s></td>
        <td><div className="row"><Badge>묻지 않음</Badge><button className="btn sm" onClick={() => act({ type: "updateQuestion", qid: q.id, patch: { dropped: false } }, `${q.id}를 다시 묻습니다`)}>다시 묻기</button></div></td>
      </tr>
    );
  return (
    <tr>
      <td className="nowrap">{q.id}</td>
      <td><select style={{ width: 70 }} aria-label={`${q.id} 우선순위`} value={q.priority} onChange={(e) => act({ type: "updateQuestion", qid: q.id, patch: { priority: e.target.value } }, `${q.id}의 우선순위를 바꿨습니다`)}>{["P0", "P1", "P2"].map((x) => <option key={x}>{x}</option>)}</select></td>
      <td className="nowrap small">{q.category}</td>
      <td className="nowrap small">{q.reqRef ?? "-"}</td>
      <td><b>{q.question}</b>{q.basis && <div className="small muted">기획서: {q.basis}</div>}</td>
      <td className="small muted">{q.reason}</td>
      <td>
        <textarea rows={2} value={v} onChange={(e) => setDraft({ answer: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && dirty) { e.preventDefault(); save(); } }} title="Ctrl+Enter로 저장" placeholder="답변 기록 (Ctrl+Enter로 저장)" />
        <div className="row" style={{ marginTop: 4 }}>
          {q.status === "answered" ? <Badge k="ok">답변 완료</Badge> : gap ? <Badge k="P1">다시 확인</Badge> : <Badge>미답변</Badge>}
          {q.status === "open" && q.sentAt && <span className="small muted">{waited(q.sentAt)}</span>}
          {gap && !dirty && <span className="small muted">설계에 넣지 않습니다: {gap}</span>}
          <span className="grow" />
          {!dirty && !q.answer && <button className="btn sm ghost" title={q.manual ? "직접 넣은 문의를 지웁니다" : "이미 알고 있거나 물을 필요가 없는 문의를 뺍니다. 다시 분석해도 빠진 채로 있습니다"} onClick={() => act({ type: "updateQuestion", qid: q.id, patch: { dropped: true } }, q.manual ? "문의를 지웠습니다" : `${q.id}는 묻지 않습니다`)}>{q.manual ? "지우기" : "묻지 않기"}</button>}
          {dirty && <button className="btn sm primary" onClick={save}>저장</button>}
        </div>
        {q.answer && !dirty && twins.length > 0 && <button className="btn sm" style={{ marginTop: 4 }} title={twins.map((x) => `${x.id} ${x.basis ?? ""}`).join("\n")} onClick={() => confirm(`문장이 같은 미답변 문의 ${twins.length}건에도 이 답변을 넣을까요?\n\n${twins.slice(0, 8).map((x) => `${x.id} ${x.basis ?? ""}`).join("\n")}${twins.length > 8 ? `\n외 ${twins.length - 8}건` : ""}`) && act({ type: "answerQuestions", answers: twins.map((x) => ({ qid: x.id, answer: q.answer })) }, `답변 ${twins.length}건을 반영했습니다`)}>같은 문의 {twins.length}건에도 적용</button>}
      </td>
    </tr>
  );
}

// ── ② 테스트 설계 ────────────────────────────────────────────
export function DesignStage({ view, act, busy, go }: StageProps) {
  const p = view.project;
  const d = p.design;
  const [q, setQ] = useState("");
  const [only, setOnly] = useState("");
  if (!p.analysis) return <Empty>먼저 ① 요구사항 분석을 실행하세요.</Empty>;
  if (!d)
    return (
      <Empty>
        <p>기획서만으로 TC를 쓰면 UI 상태 조합·경계값이 빠집니다.<br />먼저 <b>요구사항 인벤토리 → TC 설계 매트릭스 → 수량 예산</b>을 만들고 자동 검사합니다.</p>
        <RunBtn busy={busy} id="design" onClick={() => act({ type: "design" }, "테스트 설계 완료")}>② 테스트 설계 실행</RunBtn>
      </Empty>
    );
  const late = p.analysis.questions.filter((q) => q.answeredAt && q.answeredAt > d.createdAt);
  const trace = new Map(traceOf(p).map((t) => [t.reqId, t]));
  const reqs = d.requirements.filter((r) => {
    const t = trace.get(r.id)!;
    if (only === "out" ? !["보류", "제외"].includes(r.scope) : only === "fail" ? !t.fail && !t.blocked : only === "idle" ? !t.waiting : only && r.risk !== only) return false;
    return q.toLowerCase().split(/\s+/).every((w) => `${r.id} ${r.title} ${r.description} ${r.expected}`.toLowerCase().includes(w));
  });
  const planned = d.matrix.reduce((s, m) => s + m.planned, 0);
  return (
    <div className="col">
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h2>테스트 설계</h2>
        <RunBtn primary={false} busy={busy} id="design" onClick={() => confirm("다시 설계하면 TC도 다시 만들어야 합니다. 바뀌지 않은 TC의 검수·수정 내용은 이어받습니다. 계속할까요?") && act({ type: "design" }, "다시 설계했습니다")}>다시 설계 (PM 답변 반영)</RunBtn>
        <RunBtn busy={busy} id="x" disabled={!d.gate.passed} onClick={() => go(3)}>다음: ③ TC 생성 →</RunBtn>
      </div>
      {late.length > 0 && <div className="callout warn small">설계한 뒤에 바뀐 PM 답변이 {late.length}건 있습니다 ({late.map((q) => q.id).join(", ")}). [다시 설계]를 눌러야 요구사항과 TC에 반영됩니다.</div>}
      {d.tcsBehind && <div className="callout warn small">TC를 만든 뒤에 범위나 리스크를 바꿨습니다. <button className="btn sm" disabled={!!busy || !d.gate.passed} onClick={() => act({ type: "generateTcs", force: true }, "TC를 다시 생성했습니다")}>TC 다시 생성</button> 바뀌지 않은 TC의 검수·수정 내용은 이어받습니다.</div>}
      <Gate gate={d.gate} title="설계 게이트 (통과해야 TC 생성 가능)" />

      <div className="panel">
        <div className="panel-head"><h3>요구사항 인벤토리</h3><span className="muted small">{d.requirements.length}개 REQ · 범위와 리스크는 직접 바꿀 수 있고, 다시 설계해도 이어집니다</span>{p.tcs.length > 0 && <a className="btn sm" href={`/api/projects/${p.id}/export?type=trace-csv`} title="기획서 문장마다 TC와 최근 결과, 결함을 한 줄로 정리한 표">추적표 CSV</a>}</div>
        {d.requirements.length > 5 && (
          <div className="row mb">
            <input style={{ maxWidth: 260 }} aria-label="요구사항 검색" placeholder="번호나 문장으로 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
            <select aria-label="요구사항 고르기" style={{ width: 170 }} value={only} onChange={(e) => setOnly(e.target.value)}>
              <option value="">모든 요구사항</option>
              {["R1", "R2", "R3", "R4"].map((x) => <option key={x}>{x}</option>)}
              <option value="out">보류·제외</option>
              {p.tcs.length > 0 && <><option value="fail">실패·막힘 있음</option><option value="idle">미실행 TC 있음</option></>}
            </select>
            {(q || only) && <span className="muted small" role="status">{d.requirements.length}개 중 {reqs.length}개</span>}
          </div>
        )}
        <div className="table-wrap">
          <table>
            <thead><tr><th>REQ-ID</th><th>제목</th><th>범위</th><th>리스크</th>{p.tcs.length > 0 && <th>TC와 결과</th>}<th>조건</th><th>기대 결과</th></tr></thead>
            <tbody>
              {!reqs.length && <tr><td colSpan={p.tcs.length ? 7 : 6}><div className="empty">조건에 맞는 요구사항이 없습니다. <button className="btn sm" onClick={() => { setQ(""); setOnly(""); }}>전체 보기</button></div></td></tr>}
              {reqs.map((r) => (
                <tr key={r.id} className={r.scope === "보류" || r.scope === "제외" ? "out" : undefined}>
                  <td className="nowrap">{r.id}</td>
                  <td><b>{r.title}</b><div className="small muted">{r.description}</div>{(r.scope === "보류" || r.scope === "제외") && <input key={r.why ?? ""} aria-label={`${r.id} ${r.scope}한 이유`} style={{ marginTop: 6 }} maxLength={200} placeholder={`${r.scope}한 이유 (리포트와 추적표에 실립니다)`} defaultValue={r.why ?? ""} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} onBlur={(e) => { const why = e.target.value.trim(); if (why !== (r.why ?? "")) act({ type: "decideReq", reqId: r.id, patch: { why } }, `${r.id}를 ${r.scope}한 이유를 적었습니다`); }} />}</td>
                  <td><select style={{ width: 88 }} aria-label={`${r.id} 범위`} disabled={!!busy} value={r.scope} onChange={(e) => act({ type: "decideReq", reqId: r.id, patch: { scope: e.target.value } }, `${r.id}의 범위를 바꿨습니다`)}>{["진행", "회귀", "보류", "제외"].map((x) => <option key={x}>{x}</option>)}</select></td>
                  <td><select style={{ width: 72 }} aria-label={`${r.id} 리스크`} disabled={!!busy} value={r.risk} onChange={(e) => act({ type: "decideReq", reqId: r.id, patch: { risk: e.target.value } }, `${r.id}의 리스크를 바꿨습니다`)}>{["R1", "R2", "R3", "R4"].map((x) => <option key={x}>{x}</option>)}</select>{p.decisions?.[r.description.trim()] && <div className="small muted nowrap">QA가 정함</div>}</td>
                  {p.tcs.length > 0 && (() => {
                    const t = trace.get(r.id)!;
                    return <td className="small nowrap">{t.tcs.length}건 <Badge k={t.fail ? "FAIL" : t.blocked ? "P1" : t.tcs.length && !t.waiting ? "PASS" : ""}>{traceText(t)}</Badge>{t.defects.length > 0 && <div className="muted">결함 {t.defects.length}건</div>}</td>;
                  })()}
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
          <div className="small muted">R1 고위험({view.domain.r1}) / R2 상태·제한 조건 / R3 일반 기능 / R4 UI 노출. R1은 경계값·예외 축이 반드시 있어야 게이트를 통과합니다.</div>
        </div>
      </div>
    </div>
  );
}
