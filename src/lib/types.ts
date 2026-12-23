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
/** 자동 실행은 Web만. 나머지는 QA가 수동 실행으로 결과를 기록한다. */
export const PLATFORMS = ["Web", "iOS", "Android", "PC앱", "API", "기기"] as const;
export type Platform = (typeof PLATFORMS)[number];

/** ① PM 문의표 한 줄 */
export interface Question {
  id: string;
  priority: Priority;
  category: "정책 갭" | "정책 충돌" | "정의 누락" | "모호한 표현" | "경계값" | "예외 처리" | "UI/문구";
  reqRef?: string;
  question: string;
  reason: string;
  answer?: string;
  answeredAt?: string;
  /** 메신저용으로 복사해 PM에게 보낸 때 */
  sentAt?: string;
  /** 이 문의가 나온 요구사항 문장. 기획서가 바뀌어도 답변을 이어받을 수 있는지 판단한다. */
  basis?: string;
  /** AI가 아니라 QA가 직접 넣은 문의. 다시 분석해도 남는다 */
  manual?: boolean;
  /** QA가 바꾼 우선순위. 다시 분석해도 이어진다 */
  picked?: Priority;
  status: "open" | "answered" | "dropped";
}

export interface Analysis {
  summary: string;
  keyRequirements: string[];
  policyGaps: string[];
  questions: Question[];
  /** 분석할 때 기획서에서 읽은 요구사항 문장 */
  reqs?: string[];
  /** 기획서가 바뀌어 이어받지 못한 PM 답변 */
  parkedAnswers?: Question[];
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
  /** 보류하거나 제외한 이유 */
  why?: string;
  /** PM이 답한 동작: 조건을 벗어났을 때 / 실패했을 때 */
  outside?: string;
  failure?: string;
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
  /** TC를 만든 뒤 QA가 범위나 리스크를 바꿨다. TC를 다시 만들어야 반영된다 */
  tcsBehind?: boolean;
}

/** 워커가 실행하는 결정적 액션. 없으면 워커가 AI 에이전트 모드로 자연어 절차를 해석한다. */
export const ACTION_TYPES = [
  "goto", "fill", "select", "check", "uncheck", "click", "hover", "press", "upload", "dismissDialog",
  "expectText", "expectNotText", "expectContains", "expectValue", "expectVisible", "expectHidden", "expectDisabled", "expectEnabled", "expectChecked", "expectUnchecked", "expectUrl", "expectDialog",
] as const;
/** 대상 없이 값만 쓰거나 둘 다 없는 액션 */
export const TARGETLESS: readonly string[] = ["expectUrl", "expectDialog", "dismissDialog"];
export interface Action {
  type: (typeof ACTION_TYPES)[number];
  /**
   * goto: 경로. 나머지: 요소 위치.
   * upload: 값에 파일 이름(크기) — "영수증.pdf", "큰파일.jpg 11MB", 여러 개는 쉼표. 워커가 빈 파일을 만들어 첨부한다.
   * expectDialog: 알림·확인 창 문구. 창은 자동으로 [확인]하고, 바로 앞에 dismissDialog를 두면 [취소]한다.
   * 앞에 "row=제주 07:00 >> "(그 줄 안에서), "group=배송은 어떠셨나요? >> "(제목이 붙은 묶음 안에서), "near=성인 >> "(그 글자와 가장 가까운 것), "frame=주소 검색 >> "(내부 프레임 안에서)를 붙여 범위를 좁힌다.
   * 접두어 없음 = data-testid, label=이메일, placeholder=검색, role=button:저장, text=완료, css=#id
   */
  target?: string;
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

/** 내보낸 TC가 몇 번째로 만든 것인지. 다시 만들면 같은 번호가 다른 TC가 되므로 가져올 때 견준다 */
export const TC_BATCH = "생성 차수";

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
  /** AI가 처음 쓴 비고. QA가 메모를 남겼는지 알아본다. */
  aiNote?: string;
  /** 기획서·설계가 바뀌어 새로 만들어진 TC (다시 검수할 대상) */
  changed?: boolean;
  /** 바뀐 TC의 근거가 된 문장이 고치기 전에는 무엇이었는지. 새로 생긴 규칙이면 빈 글 */
  before?: string;
}

export type RunStatus = "PASS" | "FAIL" | "BLOCKED";

export interface RunResult {
  tcId: string;
  status: RunStatus;
  message: string;
  logs: string[];
  screenshot?: string;
  durationMs: number;
  mode: "actions" | "agent" | "manual" | "none";
  /** QA 판정. AI 결과는 사람이 확정한다. */
  verdict?: "confirmed" | "false-fail" | "reclassified-pass" | "reclassified-fail";
  /** 직접 확인한 기기와 버전 (수동 실행) */
  device?: string;
}

export interface Run {
  id: string;
  /** 결과 리포트 맨 위에 싣는 QA의 한마디 */
  comment?: string;
  /** manual: 앱·기기·API처럼 브라우저로 못 하는 TC를 QA가 직접 수행하고 기록 */
  kind?: "auto" | "manual";
  /** TC를 다시 생성하면 바뀐다. 번호만 같은 다른 TC끼리 비교·연결하지 않기 위함. */
  tcVersion?: number;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  /** canceled: QA가 중단함. 그때까지의 결과는 남는다. */
  status: "queued" | "running" | "done" | "error" | "canceled";
  baseUrl: string;
  tcIds: string[];
  /** 수동 실행 중에 지운 TC. 되살리면 다시 할 일에 넣는다 */
  removed?: string[];
  workerId?: string;
  /** 실제로 쓴 브라우저 (예: Edge 143) */
  browser?: string;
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
  status: "draft" | "registered" | "dismissed" | "resolved";
  jiraKey?: string;
  tcVersion?: number;
  /** 같은 TC가 다시 FAIL이면 새로 만들지 않고 여기에 횟수를 더한다 */
  seen?: number;
  /** 재실행에서 통과한 실행. 해결됐는지 QA가 확인한다. */
  passedRunId?: string;
  /** 해결로 닫았는데 다시 실패한 실행. 다시 닫으면 지운다 */
  reopenedRunId?: string;
  /** 같은 TC에서 전에 기각한 결함. 또 기각할지 QA가 견주어 본다 */
  waivedId?: string;
  /** 직접 찾은 결함의 근거가 된 요구사항 문장. 기획서를 고쳐 번호가 밀려도 이 문장으로 찾는다 */
  rule?: string;
  /** 기획서가 바뀌어 근거가 된 TC가 없어졌거나 내용이 달라졌다 */
  outdated?: boolean;
  /** 근거가 된 문장이 지금 기획서에서 무엇이 되었는지. 없어졌으면 빈 글 */
  nowRule?: string;
  /** 원인이 같아 이 결함으로 묶고 닫았다 (남긴 결함의 id) */
  duplicateOf?: string;
  /** 기각한 이유, 고친 버전처럼 QA가 남긴 말 */
  note?: string;
  createdAt: string;
}

/** TC 없이 QA가 직접 찾은 결함의 TC 자리 */
export const DIRECT = "직접-발견";

/** 아직 처리할 결함인가 (기각·해결 제외) */
export const isOpenDefect = (d: Defect) => d.status !== "dismissed" && d.status !== "resolved";

const SEVERITY = ["Critical", "Major", "Minor", "Trivial"];
/** 아직 열린 것 먼저, 그 안에서 심각한 것부터. 같으면 최근에 나온 것이 먼저 */
export const byUrgency = (list: Defect[]) => [...list].sort((a, b) => Number(isOpenDefect(b)) - Number(isOpenDefect(a)) || SEVERITY.indexOf(a.severity) - SEVERITY.indexOf(b.severity));

export interface HubEvent {
  at: string;
  message: string;
}

/** 워커가 대상 화면에서 요소를 읽어 오는 작업 */
export interface ScreenScan {
  status: "queued" | "running" | "done" | "error";
  url: string;
  requestedAt: string;
  message?: string;
}

export interface Project {
  id: string;
  name: string;
  /** 분야 프로필 id (domains.ts). 예전 과제에는 없을 수 있다. */
  domain?: string;
  /** 분야를 직접 입력했을 때의 이름 */
  domainName?: string;
  /** 이 과제에서 추가로 고위험으로 볼 핵심어 (쉼표 구분) */
  riskWords?: string;
  createdAt: string;
  updatedAt: string;
  /** 끝난 과제를 첫 화면 목록에서 치워 둔 때. 내용은 그대로 남는다 */
  archivedAt?: string;
  spec: string;
  policy: string;
  /** 기획서를 고치기 전의 내용 (최근 것부터) */
  specHistory?: { spec: string; policy: string; replacedAt: string }[];
  platforms: Platform[];
  targetUrl: string;
  /** 화면 요소 정의. 한 줄에 "요소 위치  설명". 있으면 AI가 결정적 액션까지 만든다. */
  screenMap: string;
  scan?: ScreenScan;
  /** 모든 TC에 앞서 한 번 실행하는 준비 동작(주로 로그인). 값에 {{TEST_…}}를 쓰면 .env에서 읽는다. */
  setup?: Action[];
  engine: EngineKind;
  analysis?: Analysis;
  design?: Design;
  tcs: TestCase[];
  tcVersion?: number;
  /** 설계를 다시 하는 동안 보관하는 이전 TC */
  carry?: { tcs: TestCase[]; reqs: { id: string; title: string; description: string }[] };
  carrySummary?: { kept: number; reviewed: number; changed: number; parked: number; refilled?: number };
  tcGate?: GateResult;
  runs: Run[];
  defects: Defect[];
  /** QA가 요구사항마다 정한 범위와 리스크. 다시 설계해도 문장이 같으면 이어진다 */
  decisions?: Record<string, Partial<Pick<Requirement, "scope" | "risk" | "why">>>;
  events: HubEvent[];
}

/** 깨진 데이터 파일을 되살린 기록. 첫 화면에서 알리고, 확인하면 지운다. */
export interface Recovery {
  at: string;
  /** 보관해 둔 깨진 파일 이름 */
  kept: string;
  /** 되살리는 데 쓴 사본의 시각. 없으면 쓸 사본이 없어 빈 목록으로 시작했다. */
  backupAt?: string;
}

export interface DbShape {
  recovery?: Recovery;
  projects: Project[];
}
