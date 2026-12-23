import fs from "node:fs";
import path from "node:path";
import { SCREEN_DIR } from "./db";
import { resolveDomain } from "./domains";
import { tcMetrics } from "./pipeline";
import { compareRuns } from "./runs";
import { finalStatus } from "./trace";
import type { Defect, Project, Run, RunResult } from "./types";
import { DIRECT, isOpenDefect } from "./types";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** 스크린샷을 파일 안에 넣어, 허브가 없는 사람도 이 파일 하나로 볼 수 있게 한다 */
function image(url?: string) {
  const m = url?.match(/^\/api\/screens\/([\w-]+)\/([\w-]+\.png)$/);
  if (!m) return "";
  const file = path.join(SCREEN_DIR, m[1], m[2]);
  return fs.existsSync(file) ? `<img alt="스크린샷" src="data:image/png;base64,${fs.readFileSync(file).toString("base64")}">` : "";
}

export function reportHtml(p: Project, run: Run) {
  // QA가 다시 판정했으면 그 판정을 결과로 본다
  const final = (r?: RunResult) => r && finalStatus(r);
  const count = (s: string) => run.results.filter((r) => final(r) === s).length;
  const total = run.tcIds.length;
  const m = tcMetrics(p);
  const diff = compareRuns(run, p.runs);
  const same = run.tcVersion === p.tcVersion;
  const tcOf = (id: string) => (same ? p.tcs.find((t) => t.id === id) : undefined);
  // 다시 실패한 결함은 최신 실행으로 옮겨 가므로, 이 실행에서 실패한 TC로도 찾는다
  const failed = new Set(run.results.filter((r) => final(r) === "FAIL").map((r) => r.tcId));
  const own = (tcId: string) => p.defects.filter((d) => d.tcId === tcId && d.tcVersion === run.tcVersion);
  const roots = new Set([...failed].flatMap((id) => own(id).flatMap((d) => d.duplicateOf ?? [])));
  const LEVEL = ["Critical", "Major", "Minor", "Trivial"];
  // TC 없이 직접 찾은 결함은 가장 최근 실행의 리포트에 함께 싣는다
  // 이 실행에서는 실패가 아니라고 판정한 것은 싣지 않는다
  const cleared = (d: Defect) => d.tcId !== DIRECT && !roots.has(d.id) && final(run.results.find((r) => r.tcId === d.tcId)) === "PASS";
  const defects = p.defects.filter((d) => d.status !== "dismissed" && !cleared(d) && ((d.tcId === DIRECT && isOpenDefect(d) && run.id === p.runs[0]?.id) || d.runId === run.id || roots.has(d.id) || (d.tcVersion === run.tcVersion && failed.has(d.tcId))))
    // 화면과 글은 이 실행에서 본 것으로
    .map((d) => { const r = d.runId === run.id ? undefined : run.results.find((x) => x.tcId === d.tcId); return r ? { ...d, actual: r.message, screenshot: r.screenshot } : d; })
    .sort((a, b) => LEVEL.indexOf(a.severity) - LEVEL.indexOf(b.severity));
  const waived = [...failed].filter((id) => own(id).length && own(id).every((d) => d.status === "dismissed" && !d.duplicateOf));
  const toFix = failed.size - waived.length;
  const worst = defects.filter((d) => d.severity === "Critical" && isOpenDefect(d) && failed.has(d.tcId)).length;
  const active = same ? (p.design?.requirements ?? []).filter((r) => r.scope === "진행" || r.scope === "회귀") : [];
  const skipped = same ? (p.design?.requirements ?? []).filter((r) => r.scope === "보류" || r.scope === "제외") : [];
  const statusOf = (reqId: string) => {
    const s = run.results.filter((r) => tcOf(r.tcId)?.reqId === reqId).map(final);
    // 지운 TC라도 이 실행에서 해 본 것은 센다
    const all = p.tcs.filter((t) => t.reqId === reqId && (t.status !== "deleted" || run.results.some((r) => r.tcId === t.id))).length;
    const [key, label] = !s.length ? ["", "미실행"] : s.includes("FAIL") ? ["FAIL", "실패"] : s.includes("BLOCKED") ? ["BLOCKED", "확인 불가"] : s.length < all ? ["PART", "일부만 통과"] : ["PASS", "통과"];
    return { key, label: s.length ? `${label} (${s.filter((x) => x === "PASS").length}/${all})` : label };
  };
  const openQ = p.analysis?.questions.filter((q) => q.status === "open" && q.priority === "P0") ?? [];
  // 목록에서는 줄여 쓴 제목 대신 요구사항을 그대로 적는다
  const full = (t: { depth2: string; reqId: string }) => (t.depth2.endsWith("…") && p.design?.requirements.find((r) => r.id === t.reqId)?.description.replace(/\.$/, "")) || t.depth2;
  const NAME: Record<string, string> = { PASS: "통과", FAIL: "실패", BLOCKED: "확인 불가" };
  const left = total - run.results.length;
  const rest = [left && `실행하지 않은 TC ${left}건`, count("BLOCKED") && `확인하지 못한 TC ${count("BLOCKED")}건`].filter(Boolean).join("과 ");
  const platforms = [...new Set(run.tcIds.map((id) => tcOf(id)?.platform).filter((x) => !!x))];
  const devices = [...new Set(run.results.flatMap((r) => (r.device ? [r.device] : [])))];
  const verdict = toFix ? `실패 ${toFix}건을 고쳐야 합니다.${worst ? (worst === toFix ? `${toFix > 1 ? " 모두" : ""} 가장 급한(Critical) 결함입니다.` : ` 이 가운데 ${worst}건은 가장 급한(Critical) 결함입니다.`) : ""}${rest ? ` ${rest}도 남아 있습니다.` : ""}` : rest ? `${waived.length ? "고칠 실패는" : "실패는"} 없지만 ${rest}이 남아 있습니다.` : waived.length ? "고칠 실패가 없습니다." : "실행한 TC가 모두 통과했습니다.";
  // TC가 모두 통과해도 써 보다가 직접 찾은 결함이 있으면 끝난 것이 아니다
  const direct = defects.filter((d) => d.tcId === DIRECT);
  const directBad = direct.filter((d) => d.severity === "Critical").length;
  const also = direct.length ? ` 직접 찾은 결함 ${direct.length}건${toFix || rest ? "도" : "이"} 남아 있습니다${directBad ? `(Critical ${directBad}건)` : ""}.` : "";
  // 실패한 것만 골라 다시 했으면, 모두 확인한 것으로 읽히지 않게 한다
  const unpicked = same ? p.tcs.filter((t) => t.status !== "deleted" && !run.tcIds.includes(t.id)).length : 0;
  // 같은 이유로 못 한 TC를 묶어, 무엇이 풀리면 되는지 알린다
  const stuck = new Map<string, string[]>();
  for (const r of run.results.filter((x) => final(x) === "BLOCKED")) stuck.set(r.message.trim(), [...(stuck.get(r.message.trim()) ?? []), r.tcId]);
  const rank = (id: string) => ["FAIL", "BLOCKED", undefined, "PASS"].indexOf(final(run.results.find((r) => r.tcId === id)));
  const sorted = [...run.tcIds].sort((a, b) => rank(a) - rank(b));
  const RISK: Record<string, string> = { R1: "높음", R2: "보통", R3: "낮음", R4: "아주 낮음" };
  const grave = active.filter((r) => r.risk === "R1" && statusOf(r.id).key === "FAIL");
  const bar = (["PASS", "FAIL", "BLOCKED"] as const).map((s) => `<i class="${s}" style="width:${(count(s) / Math.max(1, total)) * 100}%"></i>`).join("");

  // 종이 아래에 적을 이름. 따옴표나 꺾쇠가 있으면 스타일이 깨진다
  const label = p.name.replace(/[\\"<>\r\n]/g, " ").trim();

  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(p.name)} 테스트 결과</title><style>
:root{--p:#0f7542;--f:#bf2c25;--b:#935700}*{box-sizing:border-box}body{margin:0 auto;max-width:960px;padding:32px 20px 60px;font:15px/1.6 "Malgun Gothic",system-ui,sans-serif;color:#1d1d27;word-break:keep-all;overflow-wrap:anywhere}
h1{font-size:26px;margin:0}.now{background:#fff4e0;border-radius:8px;padding:8px 12px;margin:14px 0 0}h2{font-size:18px;margin:36px 0 10px}.m{color:#6b6b7b}.v{font-size:18px;font-weight:700;margin:18px 0 10px}.bar{display:flex;height:12px;border-radius:6px;overflow:hidden;background:#eee}.bar .PASS{background:var(--p)}.bar .FAIL{background:var(--f)}.bar .BLOCKED{background:var(--b)}
.n{display:flex;gap:28px;flex-wrap:wrap;margin-top:12px}.n b{font-size:22px;display:block}table{width:100%;border-collapse:collapse;font-size:13.5px}th,td{text-align:left;vertical-align:top;padding:7px 8px;border-bottom:1px solid #e4e4ec}th{color:#6b6b7b}
td:first-child,td.PASS,td.FAIL,td.BLOCKED,td.PART{white-space:nowrap}td.PART{color:var(--b)}td.PASS,b.PASS{color:var(--p);font-weight:700}td.FAIL,b.FAIL{color:var(--f);font-weight:700}td.BLOCKED,b.BLOCKED{color:var(--b);font-weight:700}article{border:1px solid #e4e4ec;border-radius:10px;padding:16px;margin-bottom:14px;break-inside:avoid}article h3{margin:0 0 6px;font-size:16px}img{max-width:100%;border:1px solid #e4e4ec;border-radius:8px;margin-top:10px}dt{font-weight:700;margin-top:8px}dd{margin:0;white-space:pre-line}.w{white-space:pre-line}ol{margin:0;padding-left:20px}summary{cursor:pointer}summary:hover{text-decoration:underline}details dl{margin:4px 0 8px;color:#4b4b59}
@media (max-width:600px){body{padding:20px 14px 40px}table.t,.t tbody,.t tr,.t td{display:block}.t thead,.t:not(:has(thead)) tr:first-child{display:none}.t tr{padding:8px 0;border-bottom:1px solid #e4e4ec}.t td{border:0;padding:1px 0}.t td:empty{display:none}}
.print{float:right;margin-left:16px;padding:7px 14px;border:1px solid #c9c9d6;border-radius:8px;background:#fff;font:inherit;font-size:13.5px;cursor:pointer}
@page{margin:14mm;@bottom-left{content:"${label}";font-size:9pt;color:#6b6b7b}@bottom-right{content:counter(page) " / " counter(pages);font-size:9pt;color:#6b6b7b}}@media print{body{padding:0;max-width:none;font-size:12px;line-height:1.5}table{font-size:11.5px}h2{margin-top:22px}article{padding:10px 12px;margin-bottom:8px}article h3{font-size:13px}article dl{margin:6px 0 0}dt{margin-top:4px}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}h2,h2+p{break-after:avoid}tr{break-inside:avoid}.screen{display:none}summary{list-style:none}summary::-webkit-details-marker{display:none}a{color:inherit;text-decoration:none}}
</style></head><body>
<button class="screen print" onclick="print()">인쇄 · PDF로 저장</button><h1>${esc(p.name)}</h1><div class="m">${esc(resolveDomain(p).label)} · ${run.kind === "manual" ? "수동 실행" : "자동 실행"} · ${esc(new Date(run.createdAt).toLocaleString("ko-KR"))}${platforms.length ? ` · ${esc(platforms.join(", "))}` : ""}${devices.length ? ` · 확인한 기기 ${esc(devices.join(", "))}` : ""}${run.baseUrl ? ` · 대상 ${esc(run.baseUrl)}` : ""}</div>
${run.status === "running" || run.status === "queued" ? `<p class="now">${!left && run.kind === "manual" ? `${total}건을 모두 기록했지만 아직 마무리하지 않은 실행입니다.${failed.size ? " 결함은 [수동 실행 마무리]를 눌러야 정리되어 이 리포트에 실립니다." : ""}` : `아직 진행 중인 실행입니다. ${total}건 가운데 ${run.results.length}건까지 기록한 결과이며, 끝나면 달라질 수 있습니다.`}</p>` : ""}<div class="v">${verdict}${also}</div>${unpicked ? `<p>전체 TC ${total + unpicked}건 가운데 ${total}건만 골라 실행한 결과입니다.</p>` : ""}${toFix && grave.length ? `<p>위험이 높은 요구사항 ${grave.length}건이 실패했습니다: ${grave.map((r) => `${esc(r.id)} ${esc(r.title)}`).join(", ")}</p>` : ""}${run.comment ? `<p class="w">${esc(run.comment)}</p>` : ""}${waived.length ? `<p>실패 ${failed.size}건 가운데 ${waived.length}건은 QA가 결함이 아니라고 판단해 기각했습니다: ${esc(waived.join(", "))}</p>` : ""}<div class="bar">${bar}</div>
<div class="n"><span><b class="PASS">${count("PASS")}</b>통과</span><span><b class="FAIL">${count("FAIL")}</b>실패</span><span><b class="BLOCKED">${count("BLOCKED")}</b>확인 불가</span>${left ? `<span><b>${left}</b>미실행</span>` : ""}<span><b>${total}</b>${unpicked ? "고른 TC" : "전체 TC"}</span>${m.aiTotal ? `<span><b>${m.utilization}%</b>AI TC 활용률</span>` : ""}</div>
${diff.compared ? `<p>지난 결과와 비교: 새로 실패 ${esc(diff.broken.join(", ") || "없음")} · 고쳐짐 ${esc(diff.fixed.join(", ") || "없음")} · 계속 실패 ${esc(diff.still.join(", ") || "없음")}</p>` : ""}
${platforms.length > 1 ? `<h2>플랫폼별 결과</h2><table><tr><th>플랫폼</th><th>통과</th><th>실패</th><th>확인 불가</th><th>미실행</th></tr>${platforms.map((f) => { const ids = run.tcIds.filter((id) => tcOf(id)?.platform === f); const n = (s?: string) => ids.filter((id) => final(run.results.find((r) => r.tcId === id)) === s).length; return `<tr><td>${esc(f)}</td><td>${n("PASS")}</td><td>${n("FAIL")}</td><td>${n("BLOCKED")}</td><td>${n(undefined)}</td></tr>`; }).join("")}</table>` : ""}
${defects.length ? `<h2>결함</h2>${defects.map((d) => `<article id="${esc(d.id)}"><h3>${esc(d.title)}</h3><div class="m">${esc(d.severity)} · ${esc(d.reqId)} · ${esc(d.tcId)} · ${esc(d.environment)}${(d.seen ?? 1) > 1 ? ` · ${d.seen}회 재현` : ""}${d.reopenedRunId ? " · 해결 뒤 다시 발생" : ""}${d.status === "resolved" ? " · 해결됨" : ""}${d.jiraKey ? ` · ${esc(d.jiraKey)}` : ""}</div><dl>${d.precondition.trim() && d.precondition.trim() !== "기본 조건" ? `<dt>사전 조건</dt><dd>${esc(d.precondition)}</dd>` : ""}<dt>재현 절차</dt><dd><ol>${d.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol></dd><dt>기대 결과</dt><dd>${esc(d.expected)}</dd><dt>실제 결과</dt><dd>${esc(d.actual)}</dd></dl>${image(d.screenshot)}</article>`).join("")}` : ""}
${stuck.size ? `<h2>확인하지 못한 이유</h2><ul>${[...stuck].sort((a, b) => b[1].length - a[1].length).map(([why, ids]) => `<li>${esc(why || "적지 않음")}<div class="m">${ids.length}건 · ${esc(ids.slice(0, 8).join(", "))}${ids.length > 8 ? ` 외 ${ids.length - 8}건` : ""}</div></li>`).join("")}</ul>` : ""}
${openQ.length ? `<h2>답변을 기다리는 P0 문의</h2><ul>${openQ.map((q) => `<li>${esc(q.question)}${q.basis ? `<div class="m">${esc(q.basis)}</div>` : ""}</li>`).join("")}</ul>` : ""}
${active.length ? `<h2>요구사항별 결과</h2><table class="t"><thead><tr><th>REQ</th><th>요구사항</th><th>리스크</th><th>결과</th></tr></thead>${active.map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.description.replace(/\.$/, ""))}</td><td>${RISK[r.risk]}</td><td class="${statusOf(r.id).key}">${statusOf(r.id).label}</td></tr>`).join("")}</table>` : ""}
${skipped.length ? `<h2>이번에 확인하지 않은 요구사항</h2><table class="t"><thead><tr><th>REQ</th><th>요구사항</th><th>범위</th><th>이유</th></tr></thead>${skipped.map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.description.replace(/\.$/, ""))}</td><td>${esc(r.scope)}</td><td>${esc(r.why ?? "적지 않음")}</td></tr>`).join("")}</table>` : ""}
<h2>${unpicked ? "고른 TC" : "전체 TC"}</h2><p class="m">실패한 것부터 보여 줍니다.<span class="screen"> 내용을 누르면 절차와 기대 결과가 펼쳐집니다.</span></p><table class="t"><thead><tr><th>TC</th>${platforms.length > 1 ? "<th>플랫폼</th>" : ""}<th>내용</th><th>결과</th><th>메모</th></tr></thead><tbody>${sorted.map((id) => { const r = run.results.find((x) => x.tcId === id); const t = tcOf(id); const at = defects.find((d) => d.tcId === id) ?? defects.find((d) => own(id).some((x) => x.duplicateOf === d.id)); return `<tr><td>${at ? `<a href="#${esc(at.id)}">${esc(id)}</a>` : esc(id)}</td>${platforms.length > 1 ? `<td>${esc(t?.platform ?? "-")}</td>` : ""}<td>${t ? `<details><summary>${esc(full(t))} › ${esc(t.depth3)}</summary><dl>${([["사전 조건", t.precondition], ["테스트 데이터", t.testData], ["절차", t.steps], ["기대 결과", t.expected]] as const).filter(([, x]) => x.trim()).map(([k, x]) => `<dt>${k}</dt><dd>${esc(x)}</dd>`).join("")}</dl></details>` : "-"}</td><td class="${final(r) ?? ""}">${NAME[final(r) ?? ""] ?? "미실행"}${r && final(r) !== r.status ? " (QA 재판정)" : ""}</td><td class="w">${r && (r.status !== "PASS" || (r.mode === "manual" && r.message !== "QA가 기대 결과와 일치함을 확인")) ? esc(r.message) : ""}</td></tr>`; }).join("")}</tbody></table>
</body></html>`;
}
