import type { Action, Analysis, Budget, MatrixRow, Requirement, TestCase } from "../types";

/** 데모 엔진이 쓰는 샘플 과제 한 벌. 분야를 추가하려면 이 형태로 파일을 하나 더 만들면 된다. */
export interface Sample {
  id: string;
  domain: string;
  icon: string;
  name: string;
  tagline: string;
  demoPath: string;
  demoLabel: string;
  spec: string;
  policy: string;
  screenMap: string;
  analysis: Omit<Analysis, "createdAt">;
  requirements: Requirement[];
  matrix: MatrixRow[];
  budget: Budget[];
  testCases: () => TestCase[];
}

export const req = (
  id: string, title: string, description: string, scope: Requirement["scope"],
  conditions: string[], expected: string, risk: Requirement["risk"],
): Requirement => ({ id, title, description, scope, conditions, expected, risk });

export const row = (reqId: string, axis: MatrixRow["axis"], planned: number, note: string): MatrixRow => ({ reqId, axis, platform: "Web", planned, note });

export type TcSeed = Pick<TestCase, "reqId" | "depth2" | "depth3" | "type" | "priority" | "risk" | "precondition" | "testData" | "steps" | "expected"> & { actions: Action[]; note?: string };

export const buildTcs = (depth1: string, seeds: TcSeed[]): TestCase[] =>
  seeds.map((s, i) => ({
    id: `TC-${String(i + 1).padStart(3, "0")}`,
    platform: "Web",
    depth1,
    automatable: true,
    status: "draft",
    origin: "ai",
    ...structuredClone(s),
    note: s.note ?? "",
  }));

// ── 액션 도우미 ──
export const goto = (target: string): Action => ({ type: "goto", target });
export const fill = (target: string, value: string): Action => ({ type: "fill", target, value });
export const select = (target: string, value: string): Action => ({ type: "select", target, value });
export const click = (target: string): Action => ({ type: "click", target });
export const see = (target: string, value: string): Action => ({ type: "expectText", target, value });
export const visible = (target: string): Action => ({ type: "expectVisible", target });
export const hidden = (target: string): Action => ({ type: "expectHidden", target });
export const disabled = (target: string): Action => ({ type: "expectDisabled", target });
export const enabled = (target: string): Action => ({ type: "expectEnabled", target });
