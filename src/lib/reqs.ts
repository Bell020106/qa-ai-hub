import { splitRequirements } from "./engine/rules";
import type { Project } from "./types";

/** 화면에 REQ-001부터 보이는 요구사항 문장. 설계를 했으면 지금 다시 나눈 것이 아니라 그 설계의 것이다 */
export const reqTexts = (p: Pick<Project, "spec" | "design">) =>
  p.design?.engine === "rules" ? p.design.requirements.map((r) => r.description) : splitRequirements(p.spec);
