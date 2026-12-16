// ─────────────────────────────────────────────────────────────
// QA AI Hub 도메인 모델
// 파이프라인: 기획서 → ①요구사항 분석(PM 문의표) → ②테스트 설계
//            → ③TC 생성 → ④실행 → ⑤결함 등록
// 각 단계의 산출물이 다음 단계의 입력이 된다.
// ─────────────────────────────────────────────────────────────

export type EngineKind = "claude" | "demo" | "rules";
export type Priority = "P0" | "P1" | "P2";
export type Risk = "R1" | "R2" | "R3" | "R4";
export type Scope = "진행" | "회귀" | "보류" | "제외";
export type Platform = "Web" | "iOS" | "Android";

/** ① PM 문의표 한 줄 */
export interface Question {
  id: string;
  priority: Priority;
  category: "정책 갭" | "정의 누락" | "모호한 표현" | "경계값" | "예외 처리" | "UI/문구";
  reqRef?: string;
  question: string;
  reason: string;
  answer?: string;
  status: "open" | "answered";
}

export interface Analysis {
  summary: string;
  keyRequirements: string[];
  policyGaps: string[];
  questions: Question[];
  engine: EngineKind;
  createdAt: string;
}

/** ② 요구사항 인벤토리 한 줄 */
export interface Requirement {
  id: string; // REQ-001
  title: string;
  description: string;
  scope: Scope;
  conditions: string[];
  expected: string;
  risk: Risk;
}

/** ② TC 설계 매트릭스 한 줄 = REQ × 테스트 축 × 플랫폼 */
export interface MatrixRow {
  reqId: string;
  axis: "정상" | "예외" | "경계값" | "UI" | "회귀";
  platform: Platform;
  planned: number;
  note: string;
}

export interface Budget {
  platform: Platform;
  estimated: number;
  cap: number;
  rationale: string;
}

export interface GateCheck {
  name: string;
  weight: number;
  passed: boolean;
  detail: string;
}

export interface GateResult {
  score: number;
  passed: boolean;
  checks: GateCheck[];
  checkedAt: string;
}

export interface Design {
  requirements: Requirement[];
  matrix: MatrixRow[];
  budget: Budget[];
  gate: GateResult;
  engine: EngineKind;
  createdAt: string;
}

/** 워커가 실행하는 결정적 액션. 없으면 워커가 AI 에이전트 모드로 자연어 절차를 해석한다. */
export interface Action {
  type: "goto" | "fill" | "click" | "expectText" | "expectNotText" | "expectVisible" | "expectHidden" | "expectDisabled";
  target?: string; // data-testid 또는 경로
  value?: string;
}

export const TC_COLUMNS = [
  ["id", "TC-ID"],
  ["reqId", "REQ-ID"],
  ["platform", "플랫폼"],
  ["depth1", "대분류"],
  ["depth2", "중분류"],
  ["depth3", "소분류"],
  ["type", "테스트 유형"],
  ["priority", "우선순위"],
  ["risk", "리스크"],
  ["precondition", "사전 조건"],
  ["testData", "테스트 데이터"],
  ["steps", "테스트 절차"],
  ["expected", "기대 결과"],
  ["automatable", "자동 실행"],
  ["status", "검수 상태"],
  ["note", "비고"],
] as const;

export type TcField = (typeof TC_COLUMNS)[number][0];

/** ③ 표준 TC (16컬럼) */
export interface TestCase {
  id: string;
  reqId: string;
  platform: Platform;
  depth1: string;
  depth2: string;
  depth3: string;
  type: "기능" | "UI" | "예외" | "경계값" | "회귀";
  priority: "High" | "Medium" | "Low";
  risk: Risk;
  precondition: string;
  testData: string;
  steps: string;
  expected: string;
  automatable: boolean;
  status: "draft" | "reviewed" | "deleted";
  note: string;
  actions: Action[];
  origin: "ai" | "manual";
  /** AI가 처음 만든 내용. QA 최종본과 비교해 수정률을 계산한다. */
  aiSnapshot?: string;
}

export type RunStatus = "PASS" | "FAIL" | "BLOCKED";

export interface RunResult {
  tcId: string;
  status: RunStatus;
  message: string;
  logs: string[];
  screenshot?: string;
  durationMs: number;
  mode: "actions" | "agent" | "none";
  /** QA 판정. AI 결과는 사람이 확정한다. */
  verdict?: "confirmed" | "false-fail" | "reclassified-pass" | "reclassified-fail";
}

export interface Run {
  id: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  status: "queued" | "running" | "done" | "error";
  baseUrl: string;
  tcIds: string[];
  workerId?: string;
  results: RunResult[];
  error?: string;
}

/** ⑤ 결함 리포트 */
export interface Defect {
  id: string;
  runId: string;
  tcId: string;
  reqId: string;
  title: string;
  severity: "Critical" | "Major" | "Minor" | "Trivial";
  priority: "Highest" | "High" | "Medium" | "Low";
  environment: string;
  precondition: string;
  steps: string[];
  expected: string;
  actual: string;
  screenshot?: string;
  status: "draft" | "registered" | "dismissed";
  jiraKey?: string;
  createdAt: string;
}

export interface HubEvent {
  at: string;
  message: string;
}

export interface Project {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  spec: string;
  policy: string;
  platforms: Platform[];
  targetUrl: string;
  /** 화면 요소 정의(data-testid 목록). 있으면 AI가 결정적 액션까지 만든다. */
  screenMap: string;
  engine: EngineKind;
  analysis?: Analysis;
  design?: Design;
  tcs: TestCase[];
  tcGate?: GateResult;
  runs: Run[];
  defects: Defect[];
  events: HubEvent[];
}

export interface DbShape {
  projects: Project[];
}
