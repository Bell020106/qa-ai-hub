import { getProject } from "@/lib/db";
import { defectMarkdown, jiraPayload } from "@/lib/jira";
import { TC_COLUMNS } from "@/lib/types";

export const dynamic = "force-dynamic";

const cell = (v: unknown) => {
  const s = typeof v === "boolean" ? (v ? "Y" : "N") : String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(req.url);
  const type = url.searchParams.get("type");
  const p = getProject(id);
  if (!p) return new Response("not found", { status: 404 });
  const fname = encodeURIComponent(p.name.replace(/\s+/g, "_"));

  if (type === "tc-csv") {
    const rows = p.tcs.filter((t) => t.status !== "deleted");
    const csv = [TC_COLUMNS.map(([, label]) => label).join(","), ...rows.map((t) => TC_COLUMNS.map(([k]) => cell(t[k])).join(","))].join("\r\n");
    // BOM: 엑셀에서 한글이 깨지지 않도록
    return new Response("﻿" + csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename*=UTF-8''${fname}_TC.csv` },
    });
  }
  if (type === "defects-md") {
    const md = `# 결함 리포트 — ${p.name}\n\n` + p.defects.filter((d) => d.status !== "dismissed").map(defectMarkdown).join("\n---\n\n");
    return new Response(md, { headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": `attachment; filename*=UTF-8''${fname}_defects.md` } });
  }
  if (type === "jira-json") {
    const d = p.defects.find((x) => x.id === url.searchParams.get("defectId"));
    if (!d) return new Response("not found", { status: 404 });
    return Response.json(jiraPayload(d));
  }
  if (type === "questions-csv" && p.analysis) {
    const head = ["ID", "우선순위", "분류", "관련 REQ", "문의", "근거", "답변", "상태"];
    const rows = p.analysis.questions.map((q) => [q.id, q.priority, q.category, q.reqRef ?? "", q.question, q.reason, q.answer ?? "", q.status === "open" ? "미답변" : "답변 완료"].map(cell).join(","));
    return new Response("﻿" + [head.join(","), ...rows].join("\r\n"), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename*=UTF-8''${fname}_PM_questions.csv` },
    });
  }
  return new Response("unknown type", { status: 400 });
}
