import { projectEnv } from "./env";
import type { Defect } from "./types";

// Jira Cloud REST v3 이슈 생성. 환경 변수가 없으면 등록 대신 JSON/Markdown 내보내기만 제공한다.

export const jiraConfigured = () =>
  Boolean(projectEnv("JIRA_BASE_URL") && projectEnv("JIRA_EMAIL") && projectEnv("JIRA_API_TOKEN"));

const para = (text: string) => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] });
const heading = (text: string) => ({ type: "heading", attrs: { level: 3 }, content: [{ type: "text", text }] });

export function jiraPayload(d: Defect) {
  return {
    fields: {
      project: { key: projectEnv("JIRA_PROJECT_KEY") || "QA" },
      issuetype: { name: "Bug" },
      summary: d.title,
      priority: { name: d.priority },
      labels: ["qa-ai-hub", d.reqId, d.tcId].filter((x) => x !== "-"),
      description: {
        type: "doc",
        version: 1,
        content: [
          heading("환경"), para(d.environment),
          heading("사전 조건"), para(d.precondition),
          heading("재현 절차"),
          { type: "orderedList", content: d.steps.map((s) => ({ type: "listItem", content: [para(s)] })) },
          heading("기대 결과"), para(d.expected),
          heading("실제 결과"), para(d.actual),
          heading("추적"), para(`심각도 ${d.severity} · ${d.reqId} · ${d.tcId} · 실행 ${d.runId}`),
        ],
      },
    },
  };
}

/** 마크다운에서 <b> 같은 글이 태그로 사라지지 않고, 줄바꿈도 남게 한다 */
const md = (s: string) => s.replace(/</g, "\\<").replace(/\r?\n/g, "  \n");

export function defectMarkdown(d: Defect) {
  return `## ${md(d.title)}

| 항목 | 내용 |
|---|---|
| 심각도 / 우선순위 | ${d.severity} / ${d.priority} |
| 추적 | ${d.reqId} · ${d.tcId} · 실행 ${d.runId} |
| 환경 | ${md(d.environment)} |
${d.note ? `| 메모 | ${md(d.note)} |\n` : ""}| 상태 | ${d.status === "resolved" ? "해결" : d.status === "registered" ? `Jira ${d.jiraKey}` : "초안"} |

**사전 조건**: ${md(d.precondition)}

**재현 절차**
${d.steps.map((s, i) => `${i + 1}. ${md(s)}`).join("\n")}

**기대 결과**: ${md(d.expected)}

**실제 결과**: ${md(d.actual)}
`;
}

export async function createJiraIssue(d: Defect): Promise<string> {
  const base = projectEnv("JIRA_BASE_URL")!.replace(/\/$/, "");
  const auth = Buffer.from(`${projectEnv("JIRA_EMAIL")}:${projectEnv("JIRA_API_TOKEN")}`).toString("base64");
  const res = await fetch(`${base}/rest/api/3/issue`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(jiraPayload(d)),
  });
  if (!res.ok) throw new Error(`Jira 등록 실패 (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const json = (await res.json()) as { key: string };
  return json.key;
}
