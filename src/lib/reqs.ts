import { splitRequirements } from "./engine/rules";
import { specChange } from "./specChange";
import type { Project } from "./types";

/** 화면에 REQ-001부터 보이는 요구사항 문장. 설계를 했으면 지금 다시 나눈 것이 아니라 그 설계의 것이다 */
export const reqTexts = (p: Pick<Project, "spec" | "design">) =>
  p.design?.engine === "rules" ? p.design.requirements.map((r) => r.description) : splitRequirements(p.spec);

/** 분석한 뒤 앱이 기획서를 더 자세히 읽게 되어 새로 찾은 요구사항. 아직 문의도 TC도 없으므로 알려 준다 */
export function newlyRead(p: Pick<Project, "spec" | "analysis" | "design">): string[] {
  if (p.analysis?.engine !== "rules") return [];
  const known = p.analysis.reqs ?? (p.design?.engine === "rules" ? p.design.requirements.map((r) => r.description) : undefined);
  return known ? specChange(known, splitRequirements(p.spec)).come : [];
}
