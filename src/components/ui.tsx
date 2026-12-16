"use client";

import type { ReactNode } from "react";
import type { GateResult, Project } from "@/lib/types";

export type Metrics = { aiTotal: number; deleted: number; edited: number; manual: number; reviewed: number; utilization: number; editRate: number; deleteRate: number };
export type View = {
  project: Omit<Project, "tcs"> & { tcs: (Project["tcs"][number] & { edited?: boolean })[] };
  metrics: Metrics;
  env: { claude: boolean; model: string; jira: boolean };
};
export type Act = (body: Record<string, unknown>, okMsg?: string) => Promise<boolean>;
export type StageProps = { view: View; act: Act; busy: string | null; go: (tab: number) => void };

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
