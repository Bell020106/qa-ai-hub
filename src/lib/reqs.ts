import { extractBounds, formatValue } from "./engine/bounds";
import { splitRequirements } from "./engine/rules";
import { specChange } from "./specChange";
import type { Project, Requirement } from "./types";

/** 화면에 REQ-001부터 보이는 요구사항 문장. 설계를 했으면 지금 다시 나눈 것이 아니라 그 설계의 것이다 */
export const reqTexts = (p: Pick<Project, "spec" | "design">) =>
  p.design?.engine === "rules" ? p.design.requirements.map((r) => r.description) : splitRequirements(p.spec);

/** 분석한 뒤 앱이 기획서를 더 자세히 읽게 되어 새로 찾은 요구사항. 아직 문의도 TC도 없으므로 알려 준다 */
export function newlyRead(p: Pick<Project, "spec" | "analysis" | "design">): string[] {
  if (p.analysis?.engine !== "rules") return [];
  const known = p.analysis.reqs ?? (p.design?.engine === "rules" ? p.design.requirements.map((r) => r.description) : undefined);
  return known ? specChange(known, splitRequirements(p.spec)).come : [];
}

/**
 * 예전 버전이 "저녁 8시"를 08:00으로, "1만 5천원"을 5,000원으로 읽어 만든 설계. 지금 읽은 값과 견주어, TC가 틀린 값으로 남은 요구사항을 찾는다.
 * 적는 방법만 바뀌었을 수 있으므로, TC에 지금 값이 이미 있으면 뺀다.
 */
export function misread(p: Pick<Project, "design" | "tcs">): { req: Requirement; was: string[]; now: string[] }[] {
  if (p.design?.engine !== "rules") return [];
  const plain = (s: string) => s.replace(/[\s,]/g, "");
  return p.design.requirements.flatMap((req) => {
    if (req.scope === "제외" || req.scope === "보류") return [];
    const bounds = extractBounds(req.description);
    const now = [...new Set(bounds.map((b) => b.text))];
    const was = req.conditions.map(plain);
    if (!now.length || now.every((x) => was.includes(plain(x)))) return [];
    const data = p.tcs.filter((t) => t.reqId === req.id).map((t) => plain(t.testData)).join(" ");
    // "7시까지 찾아가지 않으면"을 7시 전으로 읽던 버전은 값은 같아도 결과가 거꾸로다
    const flipped = now.some((x) => /(않으면|못하면|없으면|안 [가-힣]+면)$/.test(x) && was.some((w) => w && plain(x) !== w && plain(x).startsWith(w)));
    if (!flipped && data && bounds.every((b) => data.includes(plain(formatValue(b.value, b))))) return [];
    return [{ req, was: req.conditions, now }];
  });
}
