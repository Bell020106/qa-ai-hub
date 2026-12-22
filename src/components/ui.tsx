"use client";

import type { ReactNode } from "react";
import type { GateResult, Project } from "@/lib/types";

export type Metrics = { aiTotal: number; deleted: number; edited: number; manual: number; reviewed: number; utilization: number; editRate: number; deleteRate: number };
export type View = {
  project: Omit<Project, "tcs"> & { tcs: (Project["tcs"][number] & { edited?: boolean })[] };
  metrics: Metrics;
  domain: { label: string; r1: string };
  env: { claude: boolean; model: string; jira: boolean; worker: boolean; ahead: number; desktop: boolean };
};
export type Act = (body: Record<string, unknown>, okMsg?: string) => Promise<boolean>;
export type StageProps = { view: View; act: Act; busy: string | null; go: (tab: number) => void };

/** 저장하지 않은 수정이 있는가 (단계 이동 전에 확인) */
export const unsaved = { current: false };

export function Badge({ k, children }: { k?: string; children: ReactNode }) {
  return <span className={`badge ${k ?? ""}`}>{children}</span>;
}

export function Gate({ gate, title }: { gate: GateResult; title: string }) {
  return (
    <div className={`gate ${gate.passed ? "pass" : "fail"}`}>
      <div className="row">
        <div>
          <div className="muted small">{title}</div>
          <div className="gate-score">{gate.score}점</div>
        </div>
        <span className="grow" />
        <Badge k={gate.passed ? "ok" : "FAIL"}>{gate.passed ? "통과 — 다음 단계 진행 가능" : "미통과 — 100점 필요"}</Badge>
      </div>
      <ul>
        {gate.checks.map((c) => (
          <li key={c.name}>
            <span>{c.passed ? "✅" : "❌"}</span>
            <span><b>{c.name}</b> <span className="muted">— {c.detail}</span></span>
            <span className="w">{c.weight}점</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function RunBtn({ busy, id, onClick, children, primary = true, disabled }: { busy: string | null; id: string; onClick: () => void; children: ReactNode; primary?: boolean; disabled?: boolean }) {
  return (
    <button className={`btn ${primary ? "primary" : ""}`} onClick={onClick} disabled={!!busy || disabled}>
      {busy === id ? <span className="spin" /> : null}
      {children}
    </button>
  );
}

export function Stat({ k, v, d }: { k: string; v: ReactNode; d?: ReactNode }) {
  return (
    <div className="stat">
      <div className="k">{k}</div>
      <div className="v">{v}</div>
      {d ? <div className="d">{d}</div> : null}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="panel empty">{children}</div>;
}

/** 실행·화면 읽기가 대기 중일 때: 워커가 바쁜지, 꺼져 있는지 알려 준다 */
export function WorkerWait({ env }: { env: { worker: boolean; desktop: boolean; ahead: number } }) {
  return env.worker ? (
    <div className="callout small">실행 워커를 기다리는 중입니다. {env.ahead ? <>앞에 <b>{env.ahead}건</b>이 있습니다. 요청한 순서대로 시작합니다.</> : "곧 시작합니다."}</div>
  ) : (
    <div className="callout err small"><b>실행 워커가 꺼져 있습니다.</b> {env.desktop ? "앱을 완전히 종료했다가 다시 켜 주세요." : <>터미널에서 <code>npm run worker</code>를 실행해 주세요.</>} 켜지면 대기 중인 작업이 자동으로 시작됩니다.</div>
  );
}
