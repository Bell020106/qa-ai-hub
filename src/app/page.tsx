"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import TopBar from "@/components/TopBar";
import { call, fmtTime } from "@/components/api";
import { SAMPLES } from "@/lib/samples";
import { DOMAINS } from "@/lib/domains";
import type { Recovery } from "@/lib/types";

type Row = {
  id: string; name: string; domain: string; updatedAt: string; archived: boolean; engine: string; stage: number; openP0: number; tcCount: number; defects: number;
  metrics: { aiTotal: number; utilization: number; editRate: number };
  lastRun?: { status: string; manual: boolean; at: string; done: number; all: number; pass: number; fail: number; blocked: number };
};

const FILTER = "qa-hub:home";
const STAGES = ["기획서 등록", "① 분석", "② 설계", "③ TC", "④ 실행", "⑤ 결함"];
/** 마지막 실행 결과. 돌고 있으면 얼마나 했는지 */
function LastRun({ r }: { r: Row["lastRun"] }) {
  if (!r) return <span className="muted">-</span>;
  if (r.status === "queued") return <span className="muted">대기 중</span>;
  if (r.status === "running") return <span className="muted">{r.manual ? "수동" : "실행 중"} {r.done}/{r.all}</span>;
  if (r.status === "error") return <span className="badge FAIL">오류</span>;
  if (r.status === "canceled") return <span className="muted">취소됨</span>;
  return <span title={fmtTime(r.at)}>통과 {r.pass}{r.fail > 0 && <> · <span className="badge FAIL">실패 {r.fail}</span></>}{r.blocked > 0 && ` · 막힘 ${r.blocked}`}</span>;
}

const ENGINE: Record<string, string> = { claude: "Claude", demo: "데모 엔진", rules: "규칙 엔진" };

export default function Home() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [err, setErr] = useState("");
  const [lost, setLost] = useState<Recovery | null>(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("recent");
  const [stored, setStored] = useState(false);

  // 과제를 열었다가 돌아와도 찾던 목록 그대로이게 한다
  useEffect(() => {
    try {
      const f = JSON.parse(sessionStorage.getItem(FILTER) ?? "null");
      if (f) { setQ(String(f.q ?? "")); setSort(String(f.sort ?? "recent")); }
    } catch {}
  }, []);
  const find = (next: { q?: string; sort?: string }) => {
    const f = { q, sort, ...next };
    setQ(f.q);
    setSort(f.sort);
    try { sessionStorage.setItem(FILTER, JSON.stringify(f)); } catch {}
  };

  const load = useCallback(() => {
    setErr("");
    call<Row[]>("/api/projects").then((r) => { setRows(r); return call<Recovery | null>("/api/recovery").then(setLost); }).catch((e) => setErr((e as Error).message));
  }, []);
  useEffect(load, [load]);
  // 과제를 다른 창에서 고치거나 실행이 도는 동안에도 목록이 맞게 한다. 잠깐 끊겨도 보던 목록은 그대로 둔다
  const running = !!rows?.some((r) => r.lastRun && !r.lastRun.manual && ["queued", "running"].includes(r.lastRun.status));
  useEffect(() => {
    const again = () => { if (!document.hidden) call<Row[]>("/api/projects").then(setRows).catch(() => {}); };
    window.addEventListener("focus", again);
    const t = running ? setInterval(again, 3000) : undefined;
    return () => { window.removeEventListener("focus", again); clearInterval(t); };
  }, [running]);

  const file = useRef<HTMLInputElement>(null);
  async function bring(picked?: File) {
    if (!picked) return;
    setBusy("file");
    try {
      let json: unknown;
      try { json = JSON.parse((await picked.text()).replace(/^\uFEFF/, "")); } catch { throw new Error("QA AI Hub에서 내보낸 과제 파일이 아닙니다."); }
      // 남이 준 과제를 실행하면 이 PC의 테스트 계정이 파일에 적힌 주소에 입력된다
      const text = JSON.stringify(json);
      if (text.includes("{{TEST_")) {
        const hosts = [...new Set([...text.matchAll(/"(?:targetUrl|target)":"\s*((?:https?:)?\/\/[^"/?#\s]+)/gi)].map((m) => m[1]))];
        if (hosts.length && !confirm(`이 과제를 실행하면 이 PC에 저장한 테스트 계정(.env의 TEST_ 값)이 아래 주소에 입력될 수 있습니다.\n\n${hosts.join("\n")}\n\n믿을 수 있는 파일이면 가져올까요?`)) return setBusy(null);
      }
      const { id } = await call<{ id: string }>("/api/projects", { file: json });
      router.push(`/projects/${id}`);
    } catch (e) {
      alert((e as Error).message);
      setBusy(null);
    }
  }

  async function startSample(sample: string) {
    setBusy(sample);
    try {
      const { id } = await call<{ id: string }>("/api/projects", { sample });
      router.push(`/projects/${id}`);
    } catch (e) {
      alert((e as Error).message);
      setBusy(null);
    }
  }

  // 과제를 지워 검색 칸이 사라졌으면 남은 검색어로 목록을 거르지 않는다
  const put = async (r: Row) => {
    setBusy(r.id);
    try {
      await call(`/api/projects/${r.id}`, { type: "archive", on: !r.archived });
      setRows(await call<Row[]>("/api/projects"));
    } catch (e) { alert((e as Error).message); }
    setBusy(null);
  };
  const away = rows?.filter((r) => r.archived).length ?? 0;
  const inStore = stored && away > 0; // 마지막 하나를 꺼내면 원래 목록으로 돌아온다
  const words = ((rows?.length ?? 0) > 5 ? q : "").toLowerCase().split(/\s+/).filter(Boolean);
  // 이름이 기억나지 않아도 기획서에 쓴 문장이나 결함 제목으로 찾는다
  const asked = words.join(" ");
  const [lines, setLines] = useState<Record<string, string>>({});
  useEffect(() => {
    setLines({});
    if (asked.length < 2) return;
    let old = false;
    const t = setTimeout(() => call<{ id: string; line: string }[]>(`/api/projects?find=${encodeURIComponent(asked)}`).then((r) => { if (!old) setLines(Object.fromEntries(r.map((x) => [x.id, x.line]))); }).catch(() => {}), 200);
    return () => { old = true; clearTimeout(t); };
  }, [asked]);
  const shown = (rows ?? [])
    .filter((r) => r.archived === inStore && (!!lines[r.id] || words.every((w) => `${r.name} ${r.domain} ${STAGES[r.stage]}`.toLowerCase().includes(w))))
    .sort((a, b) => sort === "name" ? a.name.localeCompare(b.name, "ko", { numeric: true }) : sort === "p0" ? b.openP0 - a.openP0 : sort === "defects" ? b.defects - a.defects : 0);

  const ai = rows?.reduce((s, r) => s + r.metrics.aiTotal, 0) ?? 0;
  const withAi = rows?.filter((r) => r.metrics.aiTotal) ?? [];
  const avgUtil = withAi.length ? Math.round(withAi.reduce((s, r) => s + r.metrics.utilization, 0) / withAi.length) : 0;

  // 과제가 쌓인 사람은 목록을 먼저 본다. 샘플은 목록 아래에 둔다
  const many = (rows?.filter((r) => !r.archived).length ?? 0) > 5;
  const samples = (
    <section className="mb">
      <div className="row" style={{ marginBottom: 8 }}><h2>샘플로 바로 시연</h2><span className="muted small">API 키 없이 분석부터 결함까지. 데모 화면마다 결함이 2개씩 숨어 있습니다.</span></div>
      <div className="samples">
        {SAMPLES.map((s) => (
          <button key={s.id} className="sample" onClick={() => startSample(s.id)} disabled={!!busy}>
            <span className="row"><span className="ic">{s.icon}</span><span className="badge accent">{DOMAINS.find((d) => d.id === s.domain)?.label}</span>{busy === s.id && <span className="spin" />}</span>
            <b>{s.name}</b>
            <span className="small muted">{s.tagline}</span>
          </button>
        ))}
      </div>
    </section>
  );

  return (
    <>
      <TopBar />
      <main className="container" id="stage" tabIndex={-1}>
        {lost && (
          <div className="callout err row mb" role="alert">
            <span className="grow">
              {fmtTime(lost.at)}에 데이터 파일이 깨진 것을 발견했습니다. PC가 갑자기 꺼지면 생길 수 있습니다.{" "}
              {lost.backupAt ? <><b>{fmtTime(lost.backupAt)}에 떠 둔 사본</b>으로 되살렸으니, 그 뒤에 바꾼 내용이 빠졌는지 확인해 주세요.</> : "쓸 수 있는 사본이 없어 빈 목록으로 시작했습니다."}{" "}
              깨진 파일은 데이터 폴더에 <code>{lost.kept}</code>로 보관했습니다.
            </span>
            <button className="btn sm" onClick={() => call("/api/recovery", undefined, "DELETE").then(() => setLost(null)).catch((e) => setErr((e as Error).message))}>확인했습니다</button>
          </div>
        )}
        <section className="panel mb" style={{ display: "flex", gap: 24, alignItems: "center", flexWrap: "wrap" }}>
          <div className="grow" style={{ minWidth: 280 }}>
            <h1>반복 작성과 반복 수행은 시스템에, 판정은 QA에게</h1>
            <p className="muted" style={{ margin: "8px 0 0" }}>
              기획서를 올리면 AI가 PM 문의표와 테스트 설계, 표준 TC를 만들고 품질 게이트로 검사합니다.
              워커가 브라우저로 TC를 실행하고, FAIL은 결함 리포트 초안이 됩니다. QA는 검토와 판정에 집중합니다.
              쇼핑·금융·의료·교육·게임·공공 등 분야를 고르면 고위험 기준과 점검 항목이 그 분야에 맞게 바뀝니다.
            </p>
          </div>
          <div className="row">
            <Link className="btn primary" href="/projects/new">+ 새 기획서 등록</Link>
            <input ref={file} type="file" accept=".json" hidden aria-label="과제 파일" onChange={(e) => { bring(e.target.files?.[0]); e.target.value = ""; }} />
            <button className="btn" disabled={!!busy} title="다른 PC에서 [과제 파일로 내보내기]로 만든 파일을 새 과제로 엽니다" onClick={() => file.current?.click()}>{busy === "file" && <span className="spin" />}과제 파일 가져오기</button>
          </div>
        </section>

        {(err || (rows && !many)) && samples}

        <div className="grid4 mb">
          <div className="stat"><div className="k">과제</div><div className="v">{rows?.length ?? "-"}</div><div className="d">등록된 기획서</div></div>
          <div className="stat"><div className="k">AI 생성 TC</div><div className="v">{ai}</div><div className="d">전체 과제 합계</div></div>
          <div className="stat"><div className="k">평균 AI 활용률</div><div className="v">{avgUtil}%</div><div className="d">삭제되지 않고 남은 AI TC 비율</div></div>
          <div className="stat"><div className="k">열린 결함</div><div className="v">{rows?.reduce((s, r) => s + r.defects, 0) ?? "-"}</div><div className="d">기각 제외</div></div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h2>{inStore ? "보관한 과제" : "과제 목록"}</h2>
            {away > 0 && <button className="btn sm" onClick={() => setStored(!inStore)}>{inStore ? "← 과제 목록으로" : `보관한 과제 ${away}개`}</button>}
            {(rows?.length ?? 0) > 5 && (<>
              <input aria-label="과제 검색" style={{ maxWidth: 240 }} placeholder="이름·분야·기획서 문장으로 찾기" value={q} onChange={(e) => find({ q: e.target.value })} />
              <select aria-label="정렬" style={{ width: 150 }} value={sort} onChange={(e) => find({ sort: e.target.value })}>
                <option value="recent">최근 변경순</option>
                <option value="name">이름순</option>
                <option value="p0">미해결 P0 많은 순</option>
                <option value="defects">결함 많은 순</option>
              </select>
            </>)}
          </div>
          {err ? (
            <div className="callout err row"><span className="grow">과제 목록을 불러오지 못했습니다. 저장된 과제가 지워진 것은 아닙니다. ({err})</span><button className="btn sm" onClick={load}>다시 시도</button></div>
          ) : rows === null ? (
            <div className="empty"><span className="spin" /></div>
          ) : rows.length === 0 ? (
            <div className="empty">아직 과제가 없습니다. 위의 <b>샘플</b>을 눌러 전체 흐름을 바로 볼 수 있어요.</div>
          ) : !shown.length && !words.length ? (
            <div className="empty">모든 과제를 보관했습니다. <button className="btn sm" onClick={() => setStored(true)}>보관한 과제 보기</button></div>
          ) : !shown.length ? (
            <div className="empty">&quot;{q}&quot;에 맞는 과제가 없습니다. <button className="btn sm" onClick={() => find({ q: "" })}>검색 지우기</button></div>
          ) : (
            <div className="table-wrap wide">
              <table>
                <thead>
                  <tr><th>과제</th><th>분야</th><th>진행 단계</th><th>엔진</th><th>미해결 P0</th><th>TC</th><th>마지막 실행</th><th>활용률 / 수정률</th><th>결함</th><th>최근 변경</th><th aria-label="보관" /></tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id} className="clickable" onClick={() => router.push(`/projects/${r.id}`)}>
                      <td><Link href={`/projects/${r.id}`} style={{ color: "inherit" }} onClick={(e) => e.stopPropagation()}><b>{r.name}</b></Link>{lines[r.id] && <div className="small muted" style={{ maxWidth: 320 }}>{lines[r.id]}</div>}</td>
                      <td className="small nowrap">{r.domain}</td>
                      <td><span className="badge accent">{STAGES[r.stage]}</span></td>
                      <td>{ENGINE[r.engine] ?? r.engine}</td>
                      <td>{r.openP0 ? <span className="badge P0">{r.openP0}</span> : "-"}</td>
                      <td>{r.tcCount}</td>
                      <td className="small nowrap"><LastRun r={r.lastRun} /></td>
                      <td>{r.metrics.aiTotal ? `${r.metrics.utilization}% / ${r.metrics.editRate}%` : "-"}</td>
                      <td>{r.defects || "-"}</td>
                      <td className="muted small nowrap">{fmtTime(r.updatedAt)}</td>
                      <td><button className="btn sm ghost" disabled={!!busy} aria-label={`${r.name} ${r.archived ? "꺼내기" : "보관"}`} title={r.archived ? undefined : "목록에서 치웁니다. 내용은 그대로 남습니다"} onClick={(e) => { e.stopPropagation(); put(r); }}>{r.archived ? "꺼내기" : "보관"}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {!err && many && <div style={{ marginTop: 16 }}>{samples}</div>}
      </main>
    </>
  );
}
