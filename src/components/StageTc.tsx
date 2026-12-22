"use client";

import { useEffect, useRef, useState } from "react";
import { unsaved, Badge, Empty, Gate, RunBtn, Stat, type StageProps, type View } from "./ui";
import { useDraft } from "./useDraft";
import { adaptActions } from "@/lib/actions";
import { draftActions, screensOf } from "@/lib/draftActions";
import { readTable } from "@/lib/readFile";
import { planImport } from "@/lib/tcImport";
import { ACTION_TYPES, TARGETLESS, TC_COLUMNS, type Action, type Requirement, type TestCase } from "@/lib/types";

type Tc = View["project"]["tcs"][number];

export function TcStage({ view, act, busy, go }: StageProps) {
  const p = view.project;
  const m = view.metrics;
  const [sel, setSel] = useState<string | null>(() => window.location.hash.match(/^#tc\/(TC-\d+)$/)?.[1] ?? null);
  // 실행 화면에 다녀와도 걸러 보던 목록 그대로 이어서 본다
  const listKey = `qa-hub:tc:${p.id}`;
  const [was] = useState(() => { try { return JSON.parse(sessionStorage.getItem(listKey) ?? "{}") as Record<string, string>; } catch { return {}; } });
  const [q, setQ] = useState(was.q ?? "");
  const [type, setType] = useState(was.type ?? "");
  const [state, setState] = useState(was.state ?? "");
  useEffect(() => { try { sessionStorage.setItem(listKey, JSON.stringify({ q, type, state })); } catch {} }, [listKey, q, type, state]);
  const [dirty, setDirty] = useState(false);
  // 단계 탭으로 옮길 때도 물어볼 수 있게 알린다
  useEffect(() => { unsaved.current = dirty; return () => { unsaved.current = false; }; }, [dirty]);
  // 연 TC를 주소에 담아, 새로고침해도 이어 보고 그 TC의 주소를 남에게 보낼 수 있게 한다
  useEffect(() => { window.history.replaceState(null, "", sel ? `#tc/${sel}` : "#tc"); }, [sel]);
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<string[]>([]);

  if (!p.design) return <Empty>먼저 ② 테스트 설계를 실행하세요.{p.carry && ` 이전 TC ${p.carry.tcs.filter((t) => t.status !== "deleted").length}건은 보관 중이며, 다시 생성할 때 바뀌지 않은 내용을 이어받습니다.`}</Empty>;
  const openP0 = p.analysis?.questions.filter((x) => x.priority === "P0" && x.status === "open").length ?? 0;

  if (!p.tcs.length)
    return (
      <Empty>
        {p.carry && <p className="callout small" style={{ display: "inline-block" }}>이전 TC {p.carry.tcs.filter((t) => t.status !== "deleted").length}건을 보관하고 있습니다. 생성하면 바뀌지 않은 TC의 검수·수정 내용을 이어받습니다.</p>}
        <p>설계 매트릭스의 각 행을 표준 16컬럼 TC로 펼칩니다. 다른 과제에서 <b>검수 완료된 TC</b>는 정답 예시로 함께 주입됩니다.</p>
        {openP0 > 0 && <p className="callout warn small" style={{ display: "inline-block" }}>미해결 P0 문의 {openP0}건 — 경고와 함께 진행합니다.</p>}
        {!p.design.gate.passed && <p className="callout err small" style={{ display: "inline-block" }}>설계 게이트 {p.design.gate.score}점 — 100점이 아니면 생성할 수 없습니다.</p>}
        <div className="row" style={{ justifyContent: "center" }}>
          <RunBtn busy={busy} id="generateTcs" disabled={!p.design.gate.passed} onClick={() => act({ type: "generateTcs" }, "TC 생성 완료")}>③ TC 생성</RunBtn>
          {!p.design.gate.passed && <button className="btn" onClick={() => act({ type: "generateTcs", force: true }, "게이트를 무시하고 생성했습니다")}>게이트 무시하고 생성</button>}
        </div>
      </Empty>
    );

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = p.tcs.filter(
    (t) =>
      (showDeleted || t.status !== "deleted") &&
      (!onlyChanged || (t.changed && t.status === "draft")) &&
      (!type || t.type === type) &&
      (!state || (state === "edited" ? t.edited : state === "manual" ? t.origin === "manual" : t.status === state)) &&
      words.every((w) => [t.id, t.reqId, t.type, t.depth1, t.depth2, t.depth3, t.testData, t.precondition, t.steps, t.expected, t.note].join(" ").toLowerCase().includes(w)),
  );
  const selected = p.tcs.find((t) => t.id === sel) ?? null;
  // 일괄 검수는 지금 목록에 보이는 초안에만 적용한다
  const drafts = rows.filter((t) => t.status === "draft").map((t) => t.id);
  const filtered = Boolean(q || type || state || onlyChanged);
  const shown = rows.filter((t) => t.status !== "deleted").map((t) => t.id);
  // 보이지 않는 것까지 바꾸지 않도록 지금 목록에 있는 것만 고른 것으로 본다
  const chosen = rows.filter((t) => picked.includes(t.id)).map((t) => t.id);
  // 우선순위를 바꾼 뒤 이어서 검수할 수 있게 고른 것을 남겨 둔다
  const bulk = async (patch: Record<string, string>, msg: string) => {
    if (dirty && !confirm("저장하지 않은 수정이 있습니다. 버리고 바꿀까요?")) return;
    if (await act({ type: "bulkTcs", tcIds: chosen, patch }, msg)) { if (!patch.priority) setPicked([]); setDirty(false); setSel(null); }
  };
  const showAll = () => {
    setQ("");
    setType("");
    setState("");
    setOnlyChanged(false);
  };
  // 저장하지 않은 수정이 있으면 다른 TC로 옮기거나 닫기 전에 묻는다
  const leave = (next: string | null) => {
    if (next === sel || (dirty && !confirm("저장하지 않은 수정이 있습니다. 버리고 이동할까요?"))) return;
    jump(next);
  };
  const jump = (next: string | null) => {
    setDirty(false);
    setSel(next);
    // 키보드로 쓰는 사람이 목록에서 보던 자리로 돌아오게 한다
    if (!next && sel) document.getElementById(`row-${sel}`)?.focus();
  };
  const at = rows.findIndex((t) => t.id === sel);
  // 지금 TC 다음에 있는 초안. 끝까지 갔으면 앞에 남은 것
  const nextDraft = [...rows.slice(at + 1), ...rows.slice(0, Math.max(0, at))].find((t) => t.status === "draft")?.id;
  const add = async (patch?: Partial<TestCase>) => {
    if (dirty && !confirm("저장하지 않은 수정이 있습니다. 버리고 추가할까요?")) return;
    const max = Math.max(0, ...p.tcs.map((t) => Number(t.id.replace(/\D/g, "")) || 0));
    // 보던 TC나, 한 요구사항만 남긴 목록에서 추가하면 그 요구사항으로 시작한다
    const here = selected?.reqId ?? (new Set(rows.map((t) => t.reqId)).size === 1 ? rows[0].reqId : undefined);
    if (!(await act({ type: "addTc", patch: patch ?? (here && { reqId: here }) }, patch ? "복제했습니다. 다른 부분을 고쳐 주세요." : "TC를 추가했습니다. 내용을 채워 주세요."))) return;
    showAll();
    setDirty(false);
    setSel(`TC-${String(max + 1).padStart(3, "0")}`);
  };

  const screens = screensOf(p.screenMap);
  const drafted = p.tcs.flatMap((t) => { const actions = draftActions(t, p.design?.requirements ?? [], screens); return actions ? [{ id: t.id, title: t.depth2, actions }] : []; });

  const bring = async (picked?: File) => {
    if (!picked || (dirty && !confirm("저장하지 않은 수정이 있습니다. 버리고 가져올까요?"))) return;
    let rows: string[][];
    try { rows = await readTable(picked, "TC-ID"); } catch (e) { return alert((e as Error).message); }
    const plan = planImport(rows, p.tcs, p.design!.requirements.map((r) => r.id), p.platforms, p.tcVersion ?? 0);
    if (plan.errors.length) return alert(`가져오지 않았습니다. 파일에서 ${plan.errors.length}곳을 고쳐 주세요.\n\n${plan.errors.slice(0, 8).join("\n")}${plan.errors.length > 8 ? `\n… 외 ${plan.errors.length - 8}곳` : ""}`);
    if (!plan.changes.length && !plan.adds.length) return alert(["지금 TC와 달라진 내용이 없습니다.", ...plan.notes].join("\n\n"));
    const short = (s = "") => { const t = s.replace(/\s+/g, " ").trim(); return t.length > 30 ? `${t.slice(0, 30)}…` : t || "(빈칸)"; };
    const names = plan.changes.slice(0, 8).map((c) => `${c.id}\n${Object.entries(c.patch).map(([k, v]) => `  ${TC_COLUMNS.find(([x]) => x === k)![1]}: ${short(c.was[k as keyof typeof c.was])} → ${short(v)}`).join("\n")}`);
    const fresh = plan.adds.slice(0, 5).map((a) => `  ${a.reqId} · ${short(a.depth3 || a.testData || a.expected)}`);
    const ids = new Set(rows.flat());
    const left = p.tcs.filter((t) => t.status !== "deleted" && !ids.has(t.id)).length;
    if (!confirm(`TC ${plan.changes.length}건을 고치고 ${plan.adds.length}건을 추가할까요? ${left ? `파일에 없는 TC ${left}건은 지우지 않고 그대로 둡니다.` : ""}\n\n${names.join("\n")}${plan.changes.length > 8 ? `\n… 외 ${plan.changes.length - 8}건` : ""}${fresh.length ? `\n추가\n${fresh.join("\n")}${plan.adds.length > 5 ? `\n… 외 ${plan.adds.length - 5}건` : ""}` : ""}${plan.notes.map((n) => `\n\n※ ${n}`).join("")}`)) return;
    if (!(await act({ type: "importTcs", changes: plan.changes, adds: plan.adds }, `${plan.changes.length}건을 고치고 ${plan.adds.length}건을 추가했습니다`))) return;
    setDirty(false);
    setSel(null);
    showAll();
  };

  return (
    <div className="col">
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h2>테스트 케이스</h2>
        <RunBtn primary={false} busy={busy} id="generateTcs" onClick={() => confirm("TC를 다시 생성할까요? 초안이 바뀌지 않은 TC의 검수·수정 내용은 이어받습니다.") && act({ type: "generateTcs", force: true }, "TC를 다시 생성했습니다")}>다시 생성</RunBtn>
        <a className="btn" title="칸 너비와 고르는 칸이 갖춰진 엑셀 파일. 고친 뒤 [고친 엑셀 가져오기]로 되돌릴 수 있습니다" href={`/api/projects/${p.id}/export?type=tc-xlsx${filtered ? `&ids=${shown.join(",")}` : ""}`}>{filtered ? `보이는 ${shown.length}건 엑셀` : "엑셀 내보내기"}</a>
        <a className="btn" href={`/api/projects/${p.id}/export?type=tc-csv${filtered ? `&ids=${shown.join(",")}` : ""}`}>{filtered ? `보이는 ${shown.length}건 CSV` : "CSV 내보내기"}</a>
        <RunBtn busy={busy} id="x" onClick={() => go(4)}>다음: ④ 실행 →</RunBtn>
      </div>

      {!screens.length && p.targetUrl && p.tcs.some((t) => t.platform === "Web" && t.status !== "deleted" && !t.actions.length) && <div className="callout small row"><span className="grow">화면 요소를 읽어 오면 기획서 문장만으로 자동 실행할 수 있는 TC를 찾아 드립니다.</span><button className="btn sm" onClick={() => go(0)}>기획서 탭에서 읽어 오기</button></div>}
      {drafted.length > 0 && <details className="callout small">
        <summary className="row"><span className="grow">기획서 문장과 화면 요소만으로 자동 실행할 수 있는 TC가 {drafted.length}건 있습니다. 눌러서 무엇을 할지 확인하세요.</span><button className="btn sm primary" disabled={!!busy} onClick={(e) => { e.preventDefault(); if (dirty && !confirm("저장하지 않은 수정이 있습니다. 버리고 채울까요?")) return; act({ type: "fillActions", tcIds: drafted.map((d) => d.id) }, `TC ${drafted.length}건에 실행 액션을 채웠습니다`).then((ok) => { if (ok) { setDirty(false); setSel(null); } }); }}>실행 액션 채우기</button></summary>
        {drafted.map((d) => <div key={d.id} style={{ marginTop: 8 }}><b>{d.id}</b> {d.title}<div className="muted">{d.actions.map((a) => `${ACTION_LABEL[a.type]} ${a.target?.replace(/^(role=\w+:|\w+=)/, "") ?? ""}${a.value === undefined ? "" : ` “${a.value}”`}`).join(" → ")}</div></div>)}
      </details>}

      {p.carrySummary && (
        <div className="callout small">
          이전 TC에서 {p.carrySummary.kept}건을 이어받았고(검수 완료 {p.carrySummary.reviewed}건 포함), 새로 만들었거나 내용이 바뀐 TC가 {p.carrySummary.changed}건 있습니다.
          {!!p.carrySummary.refilled && ` 바뀐 TC 중 ${p.carrySummary.refilled}건은 새 문장에 맞춰 실행 액션을 다시 채웠습니다.`}
          {p.carrySummary.parked > 0 && ` 맞는 요구사항이 없어진 TC 중 QA가 쓰거나 고친 ${p.carrySummary.parked}건은 [삭제된 TC 보기]에 보관했습니다.`}
          {p.tcs.some((t) => t.changed && t.status === "draft") && <> <button className="btn sm" onClick={() => setOnlyChanged(!onlyChanged)}>{onlyChanged ? "전체 보기" : "바뀐 TC만 보기"}</button></>}
        </div>
      )}

      <div className="grid2">
        {p.tcGate && <Gate gate={p.tcGate} title="TC 품질 게이트 (스킬 준수 검사)" />}
        <div className="grid2 stats" style={{ gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Stat k="AI 활용률" v={`${m.utilization}%`} d={`AI ${m.aiTotal}건 중 삭제 ${m.deleted}건`} />
          <Stat k="수정률" v={`${m.editRate}%`} d={`AI 초안 대비 QA가 바꾼 TC ${m.edited}건`} />
          <Stat k="검수 완료" v={`${m.reviewed}/${p.tcs.filter((t) => t.status !== "deleted").length}`} d="검수 완료 TC는 다음 과제의 정답 TC가 됨" />
          <Stat k="QA 직접 작성" v={m.manual} d="AI가 약한 권한 매트릭스·세부 상태 등" />
        </div>
      </div>

      <div className="panel">
        <div className="row mb">
          <input style={{ maxWidth: 280 }} aria-label="TC 검색" placeholder="검색 (ID, REQ, 데이터, 기대 결과)" value={q} onChange={(e) => setQ(e.target.value)} />
          <select aria-label="유형 고르기" style={{ width: 130 }} value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">모든 유형</option>
            {["기능", "UI", "예외", "경계값", "회귀"].map((x) => <option key={x}>{x}</option>)}
          </select>
          <select aria-label="상태 고르기" style={{ width: 130 }} value={state} onChange={(e) => setState(e.target.value)}>
            <option value="">모든 상태</option>
            <option value="draft">초안</option>
            <option value="reviewed">검수 완료</option>
            <option value="edited">수정됨</option>
            <option value="manual">QA 작성</option>
          </select>
          <label className="row small" style={{ gap: 4 }}><input type="checkbox" checked={showDeleted} onChange={(e) => setShowDeleted(e.target.checked)} /> 삭제된 TC 보기</label>
          <span className="muted small grow" role="status">{filtered && `${p.tcs.filter((t) => showDeleted || t.status !== "deleted").length}건 중 ${rows.length}건`}</span>
          <input ref={file} type="file" accept=".xlsx,.csv,.tsv,.txt" hidden aria-label="엑셀에서 고친 파일" onChange={(e) => { bring(e.target.files?.[0]); e.target.value = ""; }} />
          <button className="btn sm" disabled={!!busy} title="[엑셀 내보내기]나 [CSV 내보내기]로 받은 파일을 엑셀에서 고쳐 저장한 뒤 고르세요(.csv, .xlsx). TC-ID를 비운 줄은 새 TC로 추가합니다." onClick={() => file.current?.click()}>고친 엑셀 가져오기</button>
          <button className="btn sm" onClick={() => add()}>+ TC 추가</button>
          <button className="btn sm primary" disabled={!drafts.length} onClick={() => confirm(`${filtered ? "목록에 보이는 " : ""}초안 ${drafts.length}건을 검수 완료로 바꿀까요? 검수 완료한 TC는 다음 과제의 정답 예시로 쓰입니다.`) && act({ type: "setTcStatus", tcId: "*", tcIds: drafts, patch: { status: "reviewed" } }, "검수 완료로 바꿨습니다 (내용이 빈 TC는 제외)")}>{filtered ? "보이는 " : ""}초안 {drafts.length}건 일괄 검수 완료</button>
        </div>
        {chosen.length > 0 && (
          <div className="row mb" role="group" aria-label="고른 TC">
            <b className="small">{chosen.length}건 고름</b>
            <button className="btn sm" disabled={!!busy} onClick={() => bulk({ status: "reviewed" }, "검수 완료로 바꿨습니다 (내용이 빈 TC는 제외)")}>검수 완료</button>
            <select aria-label="고른 TC 우선순위" style={{ width: 150 }} value="" disabled={!!busy} onChange={(e) => bulk({ priority: e.target.value }, `${chosen.length}건의 우선순위를 바꿨습니다`)}><option value="">우선순위 바꾸기…</option>{["High", "Medium", "Low"].map((x) => <option key={x}>{x}</option>)}</select>
            <button className="btn sm danger" disabled={!!busy} onClick={() => confirm(`고른 ${chosen.length}건을 삭제할까요? [삭제된 TC 보기]에서 복구할 수 있습니다.`) && bulk({ status: "deleted" }, `${chosen.length}건을 삭제했습니다`)}>삭제</button>
            <button className="btn sm ghost" onClick={() => setPicked([])}>고르기 취소</button>
          </div>
        )}
        <div className="table-wrap wide" style={{ maxHeight: 620 }}>
          <table>
            <thead>
              <tr><th className="nowrap"><input type="checkbox" aria-label="보이는 TC 모두 고르기" checked={shown.length > 0 && shown.every((x) => picked.includes(x))} onChange={(e) => setPicked(e.target.checked ? shown : [])} /> TC-ID</th><th>REQ</th><th>분류</th><th>유형</th><th>우선</th><th>테스트 데이터</th><th style={{ width: "26%" }}>기대 결과</th><th>실행</th><th>상태</th></tr>
            </thead>
            <tbody>
              {!rows.length && (
                <tr><td colSpan={9}><div className="empty">{filtered ? <>조건에 맞는 TC가 없습니다. <button className="btn sm" onClick={showAll}>전체 보기</button></> : "남은 TC가 없습니다. [삭제된 TC 보기]에서 복구하거나 새로 추가하세요."}</div></td></tr>
              )}
              {rows.map((t) => (
                <tr key={t.id} id={`row-${t.id}`} tabIndex={0} aria-label={`${t.id} 열기`} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); leave(t.id); } }} className={`clickable ${t.status === "deleted" ? "deleted" : ""} ${sel === t.id ? "selected" : ""}`} onClick={() => leave(t.id)}>
                  <td className="nowrap"><input type="checkbox" aria-label={`${t.id} 고르기`} checked={picked.includes(t.id)} onClick={(e) => e.stopPropagation()} onChange={(e) => setPicked(e.target.checked ? [...picked, t.id] : picked.filter((x) => x !== t.id))} style={{ marginRight: 6 }} /><b>{t.id}</b></td>
                  <td className="nowrap small">{t.reqId}</td>
                  <td className="small">{t.depth1} › {t.depth2} › <b>{t.depth3}</b></td>
                  <td><Badge k={t.type === "경계값" || t.type === "예외" ? "P1" : ""}>{t.type}</Badge></td>
                  <td className="small">{t.priority}</td>
                  <td className="small">{t.testData}</td>
                  <td className="small">{t.expected}</td>
                  <td className="small nowrap">{t.platform !== "Web" ? <span className="muted">수동 ({t.platform})</span> : t.actions.length ? `액션 ${t.actions.length}` : <span className="muted">자연어</span>}</td>
                  <td className="nowrap">
                    {t.status === "reviewed" ? <Badge k="ok">검수 완료</Badge> : t.status === "deleted" ? <Badge>삭제</Badge> : <Badge>초안</Badge>}
                    {t.changed && t.status === "draft" && <Badge k="P1">{t.before === "" ? "새 규칙" : "바뀜"}</Badge>}
                    {t.edited && <Badge k="accent">수정됨</Badge>}
                    {t.origin === "manual" && <Badge k="accent">QA 작성</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {selected && <TcDrawer key={selected.id} project={p} busy={busy} tc={selected} targets={targetsOf(p.screenMap)} act={act} onDirty={setDirty} platforms={p.platforms} onClose={() => leave(null)} prev={at > 0 ? rows[at - 1].id : undefined} next={at >= 0 ? rows[at + 1]?.id : undefined} nextDraft={nextDraft} onMove={leave} onDone={jump} onCopy={add} reqs={p.design.requirements} />}
    </div>
  );
}

const FIELDS: [keyof TestCase, string, number][] = [
  ["depth1", "대분류", 1], ["depth2", "중분류", 1], ["depth3", "소분류", 1],
  ["precondition", "사전 조건", 2], ["testData", "테스트 데이터", 2], ["steps", "테스트 절차", 5], ["expected", "기대 결과", 3], ["note", "비고", 2],
];

/** 화면 요소 정의에서 요소 위치만 뽑는다 (액션 편집기의 자동 완성) */
export const targetsOf = (screenMap: string) =>
  screenMap.split("\n").map((l) => l.trim()).filter((l) => l && !/^(경로|#)/.test(l)).map((l) => {
    const [target, ...desc] = l.split(/\s{2,}|\t/);
    return { target, desc: desc.join(" ") };
  });

const ACTION_LABEL: Record<Action["type"], string> = {
  goto: "이동", fill: "입력", select: "선택", check: "체크", uncheck: "체크 해제", click: "클릭", hover: "마우스 올리기", press: "키 누르기", upload: "파일 첨부", dismissDialog: "다음 확인 창에서 취소",
  expectText: "✓ 글자 일치", expectNotText: "✓ 글자 불일치", expectContains: "✓ 글자 포함", expectValue: "✓ 입력값", expectVisible: "✓ 보임", expectHidden: "✓ 안 보임", expectDisabled: "✓ 비활성", expectEnabled: "✓ 활성", expectChecked: "✓ 선택됨", expectUnchecked: "✓ 선택 안 됨", expectUrl: "✓ 주소 포함", expectDialog: "✓ 알림 창 문구",
};
const HAS_VALUE = new Set<Action["type"]>(["fill", "select", "press", "expectText", "expectNotText", "expectContains", "expectValue", "expectUrl", "upload", "expectDialog"]);

const isCheck = (a: Action) => a.type.startsWith("expect");

export function ActionEditor({ actions, targets, onChange, title = "실행 액션", hint = "워커가 위에서부터 그대로 실행합니다. ✓ 검증이 하나 이상 있어야 PASS를 판정합니다." }: { title?: string; hint?: string; actions: Action[]; targets: { target: string; desc: string }[]; onChange: (a: Action[]) => void }) {
  const set = (i: number, patch: Partial<Action>) => onChange(actions.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const move = (i: number, to: number) => { const next = [...actions]; next.splice(to, 0, ...next.splice(i, 1)); onChange(next); };
  return (
    <div>
      <b>{title}</b> <span className="muted small">{hint}</span>
      <datalist id="screen-targets">{targets.map((t) => <option key={t.target} value={t.target}>{t.desc}</option>)}</datalist>
      <div style={{ marginTop: 8 }}>
        {actions.map((a, i) => (
          <div className="action-row" key={i}>
            <select aria-label={`${i + 1}번 액션 종류`} value={a.type} onChange={(e) => set(i, { type: e.target.value as Action["type"] })}>{ACTION_TYPES.map((t) => <option key={t} value={t}>{ACTION_LABEL[t]}</option>)}</select>
            {TARGETLESS.includes(a.type) ? <span /> : <input aria-label={`${i + 1}번 액션 대상`} list={a.type === "goto" ? undefined : "screen-targets"} value={a.target ?? ""} placeholder={a.type === "goto" ? "/경로" : "label=이메일"} onChange={(e) => set(i, { target: e.target.value })} />}
            {HAS_VALUE.has(a.type) ? <input aria-label={`${i + 1}번 액션 값`} value={a.value ?? ""} placeholder={a.type === "upload" ? "영수증.pdf 또는 큰파일.jpg 11MB" : a.type === "expectDialog" ? "알림 문구 일부" : "값"} onChange={(e) => set(i, { value: e.target.value })} /> : <span />}
            <span className="row action-tools">
              <button className="btn sm ghost" title="위로" aria-label={`${i + 1}번 액션 위로`} disabled={!i} onClick={() => move(i, i - 1)}>↑</button>
              <button className="btn sm ghost" title="아래로" aria-label={`${i + 1}번 액션 아래로`} disabled={i === actions.length - 1} onClick={() => move(i, i + 1)}>↓</button>
              <button className="btn sm ghost" title="아래에 하나 더" aria-label={`${i + 1}번 액션 복제`} onClick={() => onChange(actions.flatMap((x, j) => (j === i ? [x, { ...x }] : [x])))}>⧉</button>
              <button className="btn sm ghost" title="삭제" aria-label={`${i + 1}번 액션 삭제`} onClick={() => onChange(actions.filter((_, j) => j !== i))}>✕</button>
            </span>
          </div>
        ))}
        <button className="btn sm" onClick={() => onChange([...actions, actions.length ? { type: "click", target: "" } : { type: "goto", target: "/" }])}>+ 액션 추가</button>
      </div>
    </div>
  );
}

function TcDrawer({ project, busy, tc, targets, act, onClose, onDirty, platforms, prev, next, nextDraft, onMove, onDone, onCopy, reqs }: { prev?: string; next?: string; nextDraft?: string; onMove: (id: string) => void; onDone: (id: string) => void; onCopy: (patch: Partial<TestCase>) => void; project: View["project"]; busy: string | null; onDirty: (d: boolean) => void; platforms: string[]; tc: Tc; targets: { target: string; desc: string }[]; act: StageProps["act"]; onClose: () => void; reqs: Requirement[] }) {
  const reqIds = reqs.map((r) => r.id);
  const [f, setF, commit] = useDraft<Tc>(tc);
  const dirty = FIELDS.some(([k]) => f[k] !== tc[k]) || f.type !== tc.type || f.priority !== tc.priority || f.reqId !== tc.reqId || JSON.stringify(f.actions) !== JSON.stringify(tc.actions) || f.platform !== tc.platform;
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  const save = () => commit((patch, was) =>
    act({ type: "updateTc", tcId: tc.id, was, patch: { ...patch, ...(patch.actions && { actions: f.actions.map((a) => ({ ...a, value: HAS_VALUE.has(a.type) ? a.value ?? "" : undefined })) }) } }, "저장했습니다"));

  // 이 TC만 돌려 보며 액션을 다듬는다
  const running = project.runs.some((r) => r.kind !== "manual" && (r.status === "queued" || r.status === "running"));
  const mine = project.runs.find((r) => r.tcVersion === project.tcVersion && r.tcIds.includes(tc.id));
  const last = mine?.results.find((r) => r.tcId === tc.id);
  const waiting = mine && !last && (mine.status === "queued" || mine.status === "running") && mine.kind !== "manual";
  const tryRun = async () => {
    if (dirty && !(await save())) return;
    await act({ type: "startRun", tcIds: [tc.id] }, `${tc.id}만 실행합니다`);
  };
  // 액션을 가져올 수 있는 다른 TC. 같은 요구사항의 것을 먼저 보여 준다
  const donors = project.tcs.filter((t) => t.id !== tc.id && t.status !== "deleted" && t.platform === "Web" && t.actions.length).sort((a, b) => Number(b.reqId === tc.reqId) - Number(a.reqId === tc.reqId));
  const [copied, setCopied] = useState("");
  const copyFrom = (id: string) => {
    const from = donors.find((t) => t.id === id);
    if (!from || (f.actions.length && !confirm("지금 있는 실행 액션을 바꿀까요?"))) return;
    const { actions, changed } = adaptActions(from.actions, from.testData, f.testData);
    setF({ ...f, actions });
    setCopied(`${id}의 액션을 가져왔습니다. ${changed ? `입력값 ${changed}곳을 이 TC의 테스트 데이터(${f.testData})에 맞췄습니다. ` : ""}${actions.some(isCheck) ? "✓ 검증은 그대로이니 이 TC의 기대 결과에 맞는지 확인하세요." : ""}`);
  };

  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    // 한글을 조합하는 중에 누른 Esc는 글자를 취소하는 것이다
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.isComposing && !e.defaultPrevented) close.current(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const review = async () => (!dirty || (await save())) && act({ type: "setTcStatus", tcId: tc.id, patch: { status: "reviewed" } }, "검수 완료");
  // 마우스로 옮기지 않고 이어서 검수한다
  const reviewNext = async () => { if (tc.status === "draft" && (await review()) && nextDraft) onDone(nextDraft); };
  const keys = useRef({ save, reviewNext });
  keys.current = { save, reviewNext };
  const free = useRef(true);
  free.current = !busy;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing) return;
      const go = e.key === "Enter" ? keys.current.reviewNext : e.key.toLowerCase() === "s" ? keys.current.save : undefined;
      if (!go) return;
      e.preventDefault(); // 브라우저의 페이지 저장 창을 띄우지 않는다
      if (free.current && !e.repeat) go();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const copy = () => onCopy({ ...Object.fromEntries(FIELDS.map(([k]) => [k, tc[k]])), note: `${tc.id} 복제`, type: tc.type, priority: tc.priority, risk: tc.risk, reqId: tc.reqId, platform: tc.platform, actions: tc.actions });

  // 기획서와 견주며 검수하도록 근거가 된 문장과 PM 답변을 함께 보여 준다
  const req = reqs.find((r) => r.id === f.reqId);
  // 분류가 요구사항에서 온 그대로면 REQ를 바꿀 때 함께 바꾼다. QA가 고쳐 쓴 분류는 둔다
  const areaOf = (id: string) => project.tcs.find((t) => t.reqId === id && t.id !== tc.id)?.depth1;
  const follow = (id: string) => ({
    ...(f.depth2 === (req?.title ?? "") && { depth2: reqs.find((r) => r.id === id)?.title ?? f.depth2 }),
    ...(f.depth1 === areaOf(f.reqId) && { depth1: areaOf(id) ?? f.depth1 }),
  });
  const answers = (project.analysis?.questions ?? []).filter((q) => q.reqRef === f.reqId && q.status !== "dropped");

  let original: Record<string, string> | null = null;
  try { original = tc.aiSnapshot ? JSON.parse(tc.aiSnapshot) : null; } catch {}

  return (
    <div className="drawer" ref={box} tabIndex={-1} role="dialog" aria-label={`${tc.id} 편집`}>
      <div className="row mb">
        <h2 className="grow">{tc.id}</h2>
        <button className="btn sm" aria-label="이전 TC" disabled={!prev} onClick={() => prev && onMove(prev)}>←</button>
        <button className="btn sm" aria-label="다음 TC" disabled={!next} onClick={() => next && onMove(next)}>→</button>
        <button className="btn sm" disabled={!!busy} onClick={copy}>복제</button>
        <button className="btn sm ghost" title="Esc" onClick={onClose}>✕ 닫기</button>
      </div>
      <div className="col">
        <div className="grid2 thirds" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
          <label className="field">REQ<select value={f.reqId} onChange={(e) => setF({ ...f, reqId: e.target.value, ...follow(e.target.value) })}>{!reqIds.includes(f.reqId) && <option value={f.reqId}>요구사항 선택</option>}{reqIds.map((r) => <option key={r}>{r}</option>)}</select></label>
          <label className="field">유형<select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as Tc["type"] })}>{["기능", "UI", "예외", "경계값", "회귀"].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="field">우선순위<select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as Tc["priority"] })}>{["High", "Medium", "Low"].map((x) => <option key={x}>{x}</option>)}</select></label>
        </div>
        {req && (
          <div className="callout small" aria-label="근거">
            <b>기획서 {req.id}</b> · {req.risk}{req.scope !== "진행" && ` · ${req.scope}`}
            <div>{req.description}</div>
            {tc.changed && tc.before !== undefined && <div className="muted">{tc.before ? <>고치기 전: {tc.before}</> : "이번 기획서에 새로 생긴 규칙입니다."}</div>}
            {answers.map((q) => <div key={q.id} style={{ marginTop: 4 }}><span className="muted">{q.id} {q.question}</span><br />{q.answer ? <>→ {q.answer}</> : <Badge k={q.priority === "P0" ? "P0" : ""}>답변 전</Badge>}</div>)}
          </div>
        )}
        {tc.origin === "manual" && platforms.length > 1 && (
          <label className="field">플랫폼<select value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value as Tc["platform"] })}>{platforms.map((x) => <option key={x}>{x}</option>)}</select></label>
        )}
        {FIELDS.map(([k, label, rows]) => (
          <label key={k} className="field">
            {label}
            {rows === 1 ? (
              <input value={String(f[k] ?? "")} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
            ) : (
              <textarea rows={rows} value={String(f[k] ?? "")} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
            )}
          </label>
        ))}
        {tc.platform === "Web" ? (
          <>
            <ActionEditor actions={f.actions} targets={targets} onChange={(actions) => setF({ ...f, actions })} />
            <div className="row">
              {donors.length > 0 && (
                <select aria-label="다른 TC에서 액션 가져오기" style={{ width: 300 }} value="" onChange={(e) => copyFrom(e.target.value)}>
                  <option value="">다른 TC에서 액션 가져오기…</option>
                  {donors.map((t) => <option key={t.id} value={t.id}>{t.id} · {t.reqId === tc.reqId ? "같은 REQ · " : ""}{t.depth3}</option>)}
                </select>
              )}
              <button className="btn sm" disabled={!f.actions.length || !project.targetUrl || running || !!busy || tc.status === "deleted"} title={project.targetUrl ? undefined : "기획서 탭에서 테스트 대상 URL을 먼저 입력하세요"} onClick={tryRun}>▶ {dirty ? "저장하고 " : ""}이 TC만 실행</button>
              {waiting && <span className="small muted"><span className="spin" /> {mine.status === "queued" ? "워커 대기 중" : "실행 중"}</span>}
              {last && <span className="small"><Badge k={last.status}>{last.status}</Badge> {last.status === "PASS" ? "최근 실행" : last.message}</span>}
            </div>
            {copied && <div className="callout small">{copied}</div>}
          </>
        ) : (
          <div className="callout small">{tc.platform} TC는 ④ 실행의 [수동 실행]으로 결과를 기록합니다.</div>
        )}
        {tc.edited && original && (
          <div className="callout small">
            <div className="row"><b className="grow">AI 초안 대비 변경</b><button className="btn sm" disabled={dirty || !!busy} title={dirty ? "고치던 내용을 먼저 저장하세요" : undefined} onClick={() => confirm("QA가 고친 내용을 버리고 AI가 처음 쓴 내용으로 되돌릴까요?") && act({ type: "updateTc", tcId: tc.id, patch: Object.fromEntries(Object.entries(original!).filter(([k, v]) => String(tc[k as keyof Tc]) !== v)) }, "AI 초안으로 되돌렸습니다")}>AI 초안으로 되돌리기</button></div>
            {Object.entries(original).filter(([k, v]) => String(tc[k as keyof Tc]) !== v).map(([k, v]) => (
              <div key={k} style={{ marginTop: 4 }}><b>{FIELDS.find(([f]) => f === k)?.[1] ?? { type: "유형", priority: "우선순위", reqId: "REQ" }[k] ?? k}</b>: <s>{v}</s></div>
            ))}
          </div>
        )}
        <div className="row drawer-foot">
          {tc.status !== "deleted" ? (
            <button className="btn danger" onClick={() => act({ type: "setTcStatus", tcId: tc.id, patch: { status: "deleted" } }, "삭제했습니다")}>삭제</button>
          ) : (
            <button className="btn" onClick={() => act({ type: "setTcStatus", tcId: tc.id, patch: { status: "draft" } }, "복구했습니다")}>복구</button>
          )}
          <span className="grow" />
          <button className="btn" disabled={!dirty} title="Ctrl+S" onClick={save}>저장</button>
          {tc.status === "reviewed" && <button className="btn" onClick={() => act({ type: "setTcStatus", tcId: tc.id, patch: { status: "draft" } }, "초안으로 되돌렸습니다")}>검수 취소</button>}
          {tc.status === "draft" && <button className="btn primary" onClick={review}>검수 완료</button>}
          {tc.status === "draft" && nextDraft && <button className="btn primary" title={`다음 초안: ${nextDraft} (Ctrl+Enter)`} onClick={reviewNext}>검수하고 다음 →</button>}
        </div>
      </div>
    </div>
  );
}
