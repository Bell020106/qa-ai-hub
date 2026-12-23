"use client";

import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import TopBar from "@/components/TopBar";
import FileLoad from "@/components/FileLoad";
import DomainFields from "@/components/DomainFields";
import { call } from "@/components/api";
import { CUSTOM_DOMAIN, DOMAINS, suggestDomain } from "@/lib/domains";
import { parseSpec, policyLines } from "@/lib/engine/parse";
import { PLATFORMS } from "@/lib/types";

const EMPTY = { name: "", spec: "", policy: "", targetUrl: "", screenMap: "", domainName: "", riskWords: "" };
/** 등록하기 전에 다른 화면에 다녀와도 남도록, 이 창에만 적어 둔다 */
const DRAFT = "new-project-draft";

export default function NewProject() {
  const router = useRouter();
  const [f, setF] = useState(EMPTY);
  const [picked, setPicked] = useState<string | null>(null);
  const [platforms, setPlatforms] = useState<string[]>(["Web"]);
  const [err, setErr] = useState("");
  const [fileErr, setFileErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [others, setOthers] = useState<{ id: string; name: string; hasPolicy: boolean }[]>([]);
  useEffect(() => { call<typeof others>("/api/projects").then(setOthers).catch(() => {}); }, []); // 못 불러와도 등록은 된다
  const [restored, setRestored] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    try {
      const d = JSON.parse(sessionStorage.getItem(DRAFT) ?? "null");
      if (d) {
        setF({ ...EMPTY, ...d.f });
        setPicked(d.picked ?? null);
        setPlatforms(d.platforms ?? ["Web"]);
        setRestored(true);
      }
    } catch {}
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready || busy) return;
    try {
      if (Object.values(f).some((x) => x.trim())) sessionStorage.setItem(DRAFT, JSON.stringify({ f, picked, platforms }));
      else sessionStorage.removeItem(DRAFT);
    } catch {} // 저장 공간이 모자라면 적어 두지 못할 뿐, 등록은 된다
  }, [ready, busy, f, picked, platforms]);
  const reset = () => {
    if (!confirm("적은 내용을 모두 지울까요?")) return;
    setF(EMPTY);
    setPicked(null);
    setPlatforms(["Web"]);
    setRestored(false);
  };

  const twin = f.name.trim() && others.find((o) => o.name.trim() === f.name.trim());
  // 등록하기 전에 기획서를 어떻게 나눠 읽는지 보여 준다. 긴 글을 쓰는 동안 입력이 밀리지 않게 한 박자 늦춘다
  const later = useDeferredValue(f.spec);
  const read = useMemo(() => (later.trim() ? parseSpec(later) : null), [later]);

  const laterPolicy = useDeferredValue(f.policy);
  const rules = useMemo(() => (laterPolicy.trim() ? policyLines(laterPolicy) : []), [laterPolicy]);

  // 직접 고르기 전에는 기획서 내용으로 분야를 추천한다
  const suggested = suggestDomain(f.spec);
  const domain = picked ?? suggested ?? "general";
  const template = DOMAINS.find((d) => d.id === domain)?.policy ?? DOMAINS[0].policy;

  // 같은 제품의 다음 기획서를 올릴 때 정책을 다시 적지 않게 한다
  async function borrow(id: string) {
    if (!id || (f.policy.trim() && !confirm("지금 적은 정책을 바꿀까요?"))) return;
    try {
      const { project } = await call<{ project: { policy: string } }>(`/api/projects/${id}`);
      setF((now) => ({ ...now, policy: project.policy }));
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function submit() {
    if (domain === CUSTOM_DOMAIN && !f.domainName.trim()) return setErr("분야 이름을 입력하세요.");
    setBusy(true);
    setErr("");
    try {
      const { id } = await call<{ id: string }>("/api/projects", { ...f, domain, platforms });
      try { sessionStorage.removeItem(DRAFT); } catch {}
      // 분석이 실패해도 과제는 남아 있으니 상세 화면에서 다시 시도할 수 있다
      await call(`/api/projects/${id}`, { type: "analyze" }).catch(() => {});
      router.push(`/projects/${id}#analysis`); // 방금 만든 PM 문의표부터 보여 준다
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  useEffect(() => { document.title = "새 기획서 등록 · QA AI Hub"; return () => { document.title = "QA AI Hub"; }; }, []);

  return (
    <>
      <TopBar />
      <main className="container" id="stage" tabIndex={-1} style={{ maxWidth: 920 }}>
        <h1 className="mb">새 기획서 등록</h1>
        {restored && <div className="callout small row mb"><span className="grow">적던 내용을 이어서 불러왔습니다.</span><button className="btn sm" onClick={reset}>처음부터 쓰기</button></div>}
        <div className="panel col">
          <label className="field">과제 이름<input value={f.name} onChange={set("name")} placeholder="예: 회원가입 약관 개편" /></label>
          {twin && !busy && <div className="callout warn small row"><span className="grow">같은 이름의 과제가 이미 있습니다. 기획서가 바뀐 것이라면 그 과제에서 [기획서 수정]을 눌러야 PM 답변과 TC를 이어받습니다.</span><button type="button" className="btn sm" onClick={() => router.push(`/projects/${twin.id}`)}>그 과제 열기</button></div>}
          <div className="row"><FileLoad filled={!!f.spec.trim()} onError={setFileErr} onText={(spec, name) => setF({ ...f, spec, name: f.name || name })} /></div>
          {fileErr && <div className="callout err small">{fileErr}</div>}
          <label className="field">
            기획서 <span className="hint">요구사항을 번호나 글머리표로 나눠 두면 분석이 정확해집니다. Markdown·노션 복사 모두 가능.</span>
            <textarea rows={14} value={f.spec} onChange={set("spec")} placeholder={"# 기능명\n1. ...해야 한다\n2. ...이면 \"문구\"를 노출한다"} />
          </label>
          {read && (read.reqs.length ? (
            <details className="callout small" aria-label="읽은 요구사항">
              <summary>요구사항 <b>{read.reqs.length}개</b>로 읽었습니다{read.open.length > 0 && `. 정해지지 않은 내용 ${read.open.length}개는 PM 문의로 올립니다`}{read.skipped.length > 0 && `. 설명으로 보고 읽지 않은 줄이 ${read.skipped.length}개 있습니다`}. 눌러서 확인하세요.</summary>
              <ol style={{ margin: "8px 0 0", paddingLeft: 22, maxHeight: 260, overflow: "auto" }}>{read.reqs.map((t, i) => <li key={i}>{t}</li>)}</ol>
              {read.open.length > 0 && <><b style={{ display: "block", marginTop: 8 }}>PM 문의로 올릴 내용</b><ul style={{ margin: "4px 0 0", paddingLeft: 22 }}>{read.open.map((t, i) => <li key={i}>{t}</li>)}</ul></>}
              {read.skipped.length > 0 && <><b style={{ display: "block", marginTop: 8 }}>읽지 않은 줄</b><ul style={{ margin: "4px 0 0", paddingLeft: 22, maxHeight: 160, overflow: "auto" }}>{read.skipped.map((t, i) => <li key={i}>{t}</li>)}</ul></>}
              <div className="muted" style={{ marginTop: 8 }}>합쳐졌거나 빠진 문장이 있으면 줄을 나누고 앞에 번호나 -를 붙여 주세요.</div>
            </details>
          ) : <div className="callout warn small">요구사항으로 읽을 문장을 찾지 못했습니다. 한 줄에 하나씩 &quot;…한다&quot;로 끝나게 적고 앞에 번호나 -를 붙여 주세요.</div>)}
          <DomainFields
            value={{ domain, domainName: f.domainName, riskWords: f.riskWords }}
            onChange={(v) => { setPicked(v.domain); setF({ ...f, domainName: v.domainName, riskWords: v.riskWords }); }}
            hint={picked ? undefined : suggested ? "기획서 내용으로 추천한 분야입니다. 다르면 바꿔 주세요." : undefined}
          />
          <label className="field">
            도메인 정책 <span className="hint">팀의 '살아 있는 정책서'. 기획서와 대조해 빠진 정책을 PM 문의로 올립니다. (선택)</span>
            <textarea rows={6} value={f.policy} onChange={set("policy")} placeholder="- [정책ID] 지켜야 할 규칙을 한 줄에 하나씩" />
          </label>
          {rules.length > 0 && (
            <details className="callout small" aria-label="읽은 정책">
              <summary>정책 <b>{rules.length}개</b>로 읽었습니다. 눌러서 확인하세요.</summary>
              <ol style={{ margin: "8px 0 0", paddingLeft: 22, maxHeight: 200, overflow: "auto" }}>{rules.map((t, i) => <li key={i}>{t}</li>)}</ol>
            </details>
          )}
          {others.some((o) => o.hasPolicy) && (
            <select aria-label="다른 과제의 정책 가져오기" style={{ width: 320 }} value="" onChange={(e) => borrow(e.target.value)}>
              <option value="">다른 과제의 정책 가져오기…</option>
              {others.filter((o) => o.hasPolicy).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          )}
          {!f.policy.trim() && <div className="row small"><button type="button" className="btn sm" onClick={() => setF({ ...f, policy: template })}>이 분야의 정책 초안 넣기</button><span className="muted">예시입니다. 팀의 실제 규칙에 맞게 고쳐 쓰세요.</span></div>}
          <div className="field">
            <b>대상 플랫폼</b>
            <div className="row">
              {PLATFORMS.map((p) => (
                <label key={p} className="row" style={{ gap: 6, fontWeight: 400 }}>
                  <input type="checkbox" checked={platforms.includes(p)} onChange={(e) => setPlatforms(e.target.checked ? [...platforms, p] : platforms.filter((x) => x !== p))} />
                  {p}
                </label>
              ))}
              <span className="muted small">자동 실행은 Web, 나머지는 수동 실행으로 결과를 기록합니다.</span>
            </div>
          </div>
          <div className="grid2">
            <label className="field">테스트 대상 URL <span className="hint">스테이징 주소. 나중에 입력해도 됩니다.</span><input value={f.targetUrl} onChange={set("targetUrl")} placeholder="https://staging.example.com" /></label>
            <label className="field">화면 요소 정의 <span className="hint">비워 두어도 됩니다. 등록한 뒤 [화면에서 읽어 오기]로 채울 수 있어요.</span><textarea rows={3} value={f.screenMap} onChange={set("screenMap")} placeholder={"label=이메일    이메일 입력란\nrole=button:로그인    로그인 버튼"} /></label>
          </div>
          {err && <div className="callout err">{err}</div>}
          <div className="row">
            <span className="grow" />
            <button className="btn" onClick={() => router.push("/")}>취소</button>
            <button className="btn primary" disabled={busy || !f.spec.trim()} onClick={submit}>{busy ? <span className="spin" /> : null} {busy ? "분석하는 중…" : "등록하고 분석 시작"}</button>
          </div>
        </div>
      </main>
    </>
  );
}
