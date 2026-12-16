"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import TopBar from "@/components/TopBar";
import { call } from "@/components/api";

const PLATFORMS = ["Web", "iOS", "Android"] as const;

export default function NewProject() {
  const router = useRouter();
  const [f, setF] = useState({ name: "", spec: "", policy: "", targetUrl: "", screenMap: "" });
  const [platforms, setPlatforms] = useState<string[]>(["Web"]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit() {
    setBusy(true);
    setErr("");
    try {
      const { id } = await call<{ id: string }>("/api/projects", { ...f, platforms });
      router.push(`/projects/${id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <TopBar />
      <div className="container" style={{ maxWidth: 920 }}>
        <h1 className="mb">새 기획서 등록</h1>
        <div className="panel col">
          <label className="field">과제 이름<input value={f.name} onChange={set("name")} placeholder="예: 회원가입 약관 개편" /></label>
          <label className="field">
            기획서 <span className="hint">요구사항을 번호나 글머리표로 나눠 두면 분석이 정확해집니다. Markdown·노션 복사 모두 가능.</span>
            <textarea rows={14} value={f.spec} onChange={set("spec")} placeholder={"# 기능명\n1. ...해야 한다\n2. ...이면 \"문구\"를 노출한다"} />
          </label>
          <label className="field">
            도메인 정책 <span className="hint">팀의 '살아 있는 정책서'. 기획서와 대조해 빠진 정책을 PM 문의로 올립니다. (선택)</span>
            <textarea rows={6} value={f.policy} onChange={set("policy")} placeholder="- [정책ID] 할인 금액은 원 단위 미만을 절사한다" />
          </label>
          <div className="field">
            <b>대상 플랫폼</b>
            <div className="row">
              {PLATFORMS.map((p) => (
                <label key={p} className="row" style={{ gap: 6, fontWeight: 400 }}>
                  <input type="checkbox" checked={platforms.includes(p)} onChange={(e) => setPlatforms(e.target.checked ? [...platforms, p] : platforms.filter((x) => x !== p))} />
                  {p}
                </label>
              ))}
              <span className="muted small">실행(④)은 현재 Web만 지원합니다.</span>
            </div>
          </div>
          <div className="grid2">
            <label className="field">테스트 대상 URL <span className="hint">스테이징 주소. 나중에 입력해도 됩니다.</span><input value={f.targetUrl} onChange={set("targetUrl")} placeholder="https://staging.example.com" /></label>
            <label className="field">화면 요소 정의 <span className="hint">data-testid 목록. 있으면 AI가 실행 액션까지 만듭니다. (선택)</span><textarea rows={3} value={f.screenMap} onChange={set("screenMap")} placeholder="login-email  이메일 입력란" /></label>
          </div>
          {err && <div className="callout err">{err}</div>}
          <div className="row">
            <span className="grow" />
            <button className="btn" onClick={() => router.back()}>취소</button>
            <button className="btn primary" disabled={busy || !f.spec.trim()} onClick={submit}>{busy ? <span className="spin" /> : null} 등록하고 분석 시작</button>
          </div>
        </div>
      </div>
    </>
  );
}
