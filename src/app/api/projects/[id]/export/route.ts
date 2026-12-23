import { answerGap } from "@/lib/answers";
import { STATUS } from "@/lib/tcImport";
import { getProject } from "@/lib/db";
import { defectMarkdown, jiraPayload } from "@/lib/jira";
import { byUrgency } from "@/lib/types";
import { reportHtml } from "@/lib/report";
import { finalStatus, traceOf, traceText } from "@/lib/trace";
import { toFile } from "@/lib/transfer";
import { TC_BATCH, TC_COLUMNS, type Project, type RunResult } from "@/lib/types";
import { RUN_COLUMNS } from "@/lib/runImport";
import { writeXlsx, type Sheet } from "@/lib/xlsx";

export const dynamic = "force-dynamic";

const cell = (v: unknown) => {
  let s = typeof v === "boolean" ? (v ? "Y" : "N") : String(v ?? "");
  // 기획서에서 온 글이 엑셀에서 수식으로 실행되지 않게 한다 (-5 같은 음수는 그대로)
  if (/^[=+@\t]|^-(?!\d)/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};


const resultText = (r?: RunResult) => (r ? finalStatus(r) : "미실행");

function tcRows(p: Project, ids?: string[]): unknown[][] {
  const rows = p.tcs.filter((t) => t.status !== "deleted" && (!ids || ids.includes(t.id)));
  // 지금 TC로 실행한 가장 최근 결과
  const last = (id: string) => p.runs.filter((r) => r.tcVersion === p.tcVersion).flatMap((r) => r.results).find((x) => x.tcId === id);
  return [[...TC_COLUMNS.map(([, label]) => label), "최근 결과", "실행 메모", TC_BATCH], ...rows.map((t) => [...TC_COLUMNS.map(([k]) => (k === "status" ? STATUS[t.status] : k === "automatable" ? (t.automatable ? "Y" : "N") : t[k])), resultText(last(t.id)), last(t.id)?.message, p.tcVersion ?? 0])];
}

const tcSheet = (p: Project, ids?: string[]): Sheet => ({
  name: "TC",
  rows: tcRows(p, ids),
  widths: { "TC-ID": 9, "REQ-ID": 10, 플랫폼: 10, 대분류: 14, 중분류: 24, 소분류: 18, "테스트 유형": 10, 우선순위: 10, 리스크: 8, "사전 조건": 26, "테스트 데이터": 26, "테스트 절차": 42, "기대 결과": 46, "자동 실행": 9, "검수 상태": 10, 비고: 24, "최근 결과": 11, "실행 메모": 28, [TC_BATCH]: 9 },
  lists: { "REQ-ID": reqList(p), 플랫폼: p.platforms, "테스트 유형": ["기능", "UI", "예외", "경계값", "회귀"], 우선순위: ["High", "Medium", "Low"], 리스크: ["R1", "R2", "R3", "R4"] },
});
/** 고르는 칸의 목록은 255자까지만 담긴다 */
const reqList = (p: Project) => { const ids = p.design?.requirements.map((r) => r.id) ?? []; return ids.join(",").length <= 255 ? ids : []; };

function traceRows(p: Project): unknown[][] {
  const trace = new Map(traceOf(p).map((t) => [t.reqId, t]));
  const head = ["REQ", "기획서 문장", "범위", "리스크", "TC 수", "검수 완료", "통과", "실패", "막힘", "미실행", "상태", "TC", "열린 결함", "보류·제외 이유"];
  const rows = (p.design?.requirements ?? []).map((r) => {
    const t = trace.get(r.id)!;
    return [r.id, r.description, r.scope, r.risk, t.tcs.length, t.reviewed, t.pass, t.fail, t.blocked, t.waiting, traceText(t), t.tcs.join(" "), t.defects.join(" "), r.why ?? ""];
  });
  return [head, ...rows];
}

function questionRows(p: Project): unknown[][] {
  const head = ["ID", "우선순위", "분류", "관련 REQ", "기획서 문장", "문의", "근거", "답변", "상태"];
  const rows = (p.analysis?.questions ?? []).map((q) => [q.id, q.priority, q.category, q.reqRef ?? "", q.basis ?? "", q.question, q.reason, q.answer ?? "", q.status === "dropped" ? "묻지 않음" : q.status === "open" ? (answerGap(q.question, q.answer) ? "다시 확인" : "미답변") : "답변 완료"]);
  return [head, ...rows];
}

function defectRows(p: Project): unknown[][] {
  const nameOf = (id?: string) => p.defects.find((x) => x.id === id)?.title ?? "";
  const state = { draft: "초안", registered: "Jira 등록", resolved: "해결", dismissed: "기각" };
  const head = ["ID", "제목", "심각도", "우선순위", "상태", "Jira", "관련 REQ", "TC", "재현 횟수", "환경", "사전 조건", "재현 절차", "기대 결과", "실제 결과", "발견 시각", "메모", "묶은 결함"];
  const rows = byUrgency(p.defects).map((d) => [d.id, d.title, d.severity, d.priority, d.duplicateOf ? "중복" : state[d.status], d.jiraKey, d.reqId, d.tcId, d.seen ?? 1, d.environment, d.precondition, d.steps.map((s, i) => `${i + 1}. ${s}`).join("\n"), d.expected, d.actual, new Date(d.createdAt).toLocaleString("ko-KR"), d.note ?? "", nameOf(d.duplicateOf)]);
  return [head, ...rows];
}

const excel = (name: string, sheets: Sheet[]) =>
  new Response(new Uint8Array(writeXlsx(sheets)), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename*=UTF-8''${name}.xlsx` } });

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(req.url);
  const type = url.searchParams.get("type");
  const p = getProject(id);
  if (!p) return new Response("not found", { status: 404 });
  const fname = encodeURIComponent(p.name.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, "_"));

  if (type === "project-json")
    return new Response(JSON.stringify(toFile(p), null, 1), { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename*=UTF-8''${fname}.qahub.json` } });
  // 칸 너비와 고르는 칸까지 갖춘 엑셀 파일
  if (type === "tc-xlsx") return excel(`${fname}_TC`, [tcSheet(p, url.searchParams.get("ids")?.split(","))]);
  // 수동 실행을 앱 없이 확인할 사람에게 줄 파일. 결과를 채워 돌려받아 [결과 가져오기]로 넣는다
  if (type === "run-xlsx") {
    const run = p.runs.find((r) => r.id === url.searchParams.get("runId") && r.kind === "manual");
    if (!run) return new Response("not found", { status: 404 });
    const only = url.searchParams.get("ids")?.split(",");
    const rows = run.tcIds.filter((x) => !only || only.includes(x)).flatMap((x) => {
      const t = p.tcs.find((y) => y.id === x);
      const r = run.results.find((y) => y.tcId === x);
      return t ? [[t.id, t.platform, `${t.depth2} › ${t.depth3}`, t.precondition, t.testData, t.steps, t.expected, r?.status, r?.message, r?.device, run.id]] : [];
    });
    return excel(`${fname}_%EA%B2%B0%EA%B3%BC_%EA%B8%B0%EB%A1%9D`, [{ name: "실행 결과", rows: [[...RUN_COLUMNS], ...rows], widths: { "TC-ID": 9, "확인할 것": 30, "사전 조건": 26, "테스트 데이터": 28, "테스트 절차": 42, "기대 결과": 46, "실제 결과": 40, "기기·버전": 24, "실행 번호": 20 }, lists: { 결과: ["PASS", "FAIL", "BLOCKED"] } }]);
  }
  // 과제 하나의 산출물을 시트로 나눠 한 파일에 담는다. 빈 표는 넣지 않는다
  if (type === "all-xlsx") {
    const sheets: Sheet[] = [
      tcSheet(p),
      { name: "추적표", rows: traceRows(p), widths: { "기획서 문장": 60, 상태: 22, TC: 36, "열린 결함": 24 } },
      { name: "PM 문의표", rows: questionRows(p), widths: { "기획서 문장": 40, 문의: 50, 근거: 36, 답변: 46 } },
      { name: "결함", rows: defectRows(p), widths: { ID: 16, 제목: 40, 환경: 24, "사전 조건": 26, "재현 절차": 40, "기대 결과": 40, "실제 결과": 40, "발견 시각": 20, 메모: 26, "묶은 결함": 26 } },
    ];
    return excel(`${fname}_QA`, sheets.filter((x, i) => !i || x.rows.length > 1));
  }
  if (type === "tc-csv") {
    const csv = tcRows(p, url.searchParams.get("ids")?.split(",")).map((r) => r.map(cell).join(",")).join("\r\n");
    // BOM: 엑셀에서 한글이 깨지지 않도록
    return new Response("﻿" + csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename*=UTF-8''${fname}_TC.csv` },
    });
  }
  // 요구사항 추적표: 기획서 문장마다 무엇으로 확인했고 결과가 어떤지
  if (type === "trace-csv" && p.design) {
    const [head, ...rows] = traceRows(p).map((r) => r.map(cell).join(","));
    return new Response("\uFEFF" + [head, ...rows].join("\r\n"), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename*=UTF-8''${fname}_trace.csv` },
    });
  }
  if (type === "report-html") {
    const run = p.runs.find((r) => r.id === url.searchParams.get("runId")) ?? p.runs[0];
    if (!run) return new Response("실행 기록이 없습니다", { status: 404 });
    return new Response(reportHtml(p, run), { headers: { "Content-Type": "text/html; charset=utf-8", "Content-Disposition": `attachment; filename*=UTF-8''${fname}_report.html` } });
  }
  if (type === "defects-csv") {
    const [head, ...rows] = defectRows(p).map((r) => r.map(cell).join(","));
    return new Response("\uFEFF" + [head, ...rows].join("\r\n"), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename*=UTF-8''${fname}_defects.csv` },
    });
  }
  if (type === "defects-md") {
    const md = `# 결함 리포트 — ${p.name.replace(/</g, "\\<")}\n\n` + byUrgency(p.defects.filter((d) => d.status !== "dismissed")).map(defectMarkdown).join("\n---\n\n");
    return new Response(md, { headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": `attachment; filename*=UTF-8''${fname}_defects.md` } });
  }
  if (type === "jira-json") {
    const d = p.defects.find((x) => x.id === url.searchParams.get("defectId"));
    if (!d) return new Response("not found", { status: 404 });
    return Response.json(jiraPayload(d));
  }
  if (type === "questions-csv" && p.analysis) {
    const [head, ...rows] = questionRows(p).map((r) => r.map(cell).join(","));
    return new Response("﻿" + [head, ...rows].join("\r\n"), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename*=UTF-8''${fname}_PM_questions.csv` },
    });
  }
  return new Response("unknown type", { status: 400 });
}
