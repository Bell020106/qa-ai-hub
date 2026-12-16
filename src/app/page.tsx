"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import TopBar from "@/components/TopBar";
import { call, fmtTime } from "@/components/api";

type Row = {
  id: string; name: string; updatedAt: string; engine: string; stage: number; openP0: number; tcCount: number; defects: number;
  metrics: { aiTotal: number; utilization: number; editRate: number };
};

const STAGES = ["기획서 등록", "① 분석", "② 설계", "③ TC", "④ 실행", "⑤ 결함"];
const ENGINE: Record<string, string> = { claude: "Claude", demo: "데모 엔진", rules: "규칙 엔진" };

export default function Home() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    call<Row[]>("/api/projects").then(setRows).catch(() => setRows([]));
  }, []);

  async function startSample() {
    setBusy(true);
    const { id } = await call<{ id: string }>("/api/projects", { sample: true });
    router.push(`/projects/${id}`);
  }

  const ai = rows?.reduce((s, r) => s + r.metrics.aiTotal, 0) ?? 0;
  const withAi = rows?.filter((r) => r.metrics.aiTotal) ?? [];
  const avgUtil = withAi.length ? Math.round(withAi.reduce((s, r) => s + r.metrics.utilization, 0) / withAi.length) : 0;

  return (
    <>
      <TopBar />
      <div className="container">
        <section className="panel mb" style={{ display: "flex", gap: 24, alignItems: "center", flexWrap: "wrap" }}>
          <div className="grow" style={{ minWidth: 280 }}>
            <h1>반복 작성과 반복 수행은 시스템에, 판정은 QA에게</h1>
            <p className="muted" style={{ margin: "8px 0 0" }}>
              기획서를 올리면 AI가 PM 문의표와 테스트 설계, 표준 TC를 만들고 품질 게이트로 검사합니다.
              워커가 브라우저로 TC를 실행하고, FAIL은 결함 리포트 초안이 됩니다. QA는 검토와 판정에 집중합니다.
            </p>
          </div>
          <div className="row">
            <button className="btn primary" onClick={startSample} disabled={busy}>
              {busy ? <span className="spin" /> : "▶"} 샘플 과제로 시연
            </button>
            <Link className="btn" href="/projects/new">+ 새 기획서 등록</Link>
          </div>
        </section>

        <div className="grid4 mb">
          <div className="stat"><div className="k">과제</div><div className="v">{rows?.length ?? "-"}</div><div className="d">등록된 기획서</div></div>
          <div className="stat"><div className="k">AI 생성 TC</div><div className="v">{ai}</div><div className="d">전체 과제 합계</div></div>
          <div className="stat"><div className="k">평균 AI 활용률</div><div className="v">{avgUtil}%</div><div className="d">삭제되지 않고 남은 AI TC 비율</div></div>
          <div className="stat"><div className="k">열린 결함</div><div className="v">{rows?.reduce((s, r) => s + r.defects, 0) ?? "-"}</div><div className="d">기각 제외</div></div>
        </div>

        <div className="panel">
          <div className="panel-head"><h2>과제 목록</h2></div>
          {rows === null ? (
            <div className="empty"><span className="spin" /></div>
          ) : rows.length === 0 ? (
            <div className="empty">아직 과제가 없습니다. <b>샘플 과제로 시연</b>을 눌러 전체 흐름을 바로 볼 수 있어요.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>과제</th><th>진행 단계</th><th>엔진</th><th>미해결 P0</th><th>TC</th><th>활용률 / 수정률</th><th>결함</th><th>최근 변경</th></tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="clickable" onClick={() => router.push(`/projects/${r.id}`)}>
                      <td><b>{r.name}</b></td>
                      <td><span className="badge accent">{STAGES[r.stage]}</span></td>
                      <td>{ENGINE[r.engine] ?? r.engine}</td>
                      <td>{r.openP0 ? <span className="badge P0">{r.openP0}</span> : "-"}</td>
                      <td>{r.tcCount}</td>
                      <td>{r.metrics.aiTotal ? `${r.metrics.utilization}% / ${r.metrics.editRate}%` : "-"}</td>
                      <td>{r.defects || "-"}</td>
                      <td className="muted small nowrap">{fmtTime(r.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
