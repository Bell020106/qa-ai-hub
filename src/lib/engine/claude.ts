import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { projectEnv } from "../env";
import type { ResolvedDomain } from "../domains";
import { ACTION_TYPES, PLATFORMS } from "../types";
import type { Analysis, Budget, MatrixRow, Platform, Requirement, TestCase } from "../types";

// ─────────────────────────────────────────────────────────────
// Claude 엔진: 각 단계를 구조화 출력(JSON 스키마)으로 받는다.
// 스키마로 형식을 강제하고, 품질은 gates.ts가 다시 검사한다.
// ─────────────────────────────────────────────────────────────

export const MODEL = projectEnv("CLAUDE_MODEL") || "claude-opus-5-5";
export const hasClaude = () => Boolean(projectEnv("ANTHROPIC_API_KEY"));

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic({ apiKey: projectEnv("ANTHROPIC_API_KEY") }));

const systemFor = (dom: ResolvedDomain) => `당신은 '${dom.label}' 분야의 제품을 맡은 QA 리드입니다. 기획서와 도메인 정책을 근거로만 판단하고, 근거 없는 기능을 지어내지 마세요.
- 해피패스보다 경계값(같음/직전/직후), 예외, 상태 전이를 먼저 생각합니다.
- 기대 결과는 화면에서 확인 가능한 구체 문장(수치, 문구, 상태)으로 씁니다. '정상적으로', '올바르게' 같은 표현은 금지입니다.
- 이 분야의 고위험(R1) 기준: ${dom.r1}
- 이 분야에서 흔한 예외와 규정 이슈를 점검하되, 기획서·정책에 근거가 없으면 요구사항이 아니라 문의로 올립니다.
- 기획서가 침묵하는 부분은 추측하지 말고 PM 문의로 남깁니다.
- 모든 출력은 한국어로 씁니다.`;

async function ask<T extends z.ZodType>(dom: ResolvedDomain, schema: T, prompt: string): Promise<z.infer<T>> {
  const res = await getClient().messages.parse({
    model: MODEL,
    max_tokens: 16000,
    system: systemFor(dom),
    output_config: { effort: "medium", format: zodOutputFormat(schema) },
    messages: [{ role: "user", content: prompt }],
  });
  if (res.stop_reason === "refusal") throw new Error("Claude가 요청을 거절했습니다.");
  if (!res.parsed_output) throw new Error(`Claude 응답을 해석하지 못했습니다 (stop_reason: ${res.stop_reason}).`);
  return res.parsed_output as z.infer<T>;
}

const docs = (spec: string, policy: string) =>
  `<기획서>\n${spec}\n</기획서>\n\n<도메인_정책>\n${policy || "(없음)"}\n</도메인_정책>`;

// ── ① 요구사항 분석 ──────────────────────────────────────────
const AnalysisSchema = z.object({
  summary: z.string(),
  keyRequirements: z.array(z.string()),
  policyGaps: z.array(z.string()),
  questions: z.array(
    z.object({
      priority: z.enum(["P0", "P1", "P2"]),
      category: z.enum(["정책 갭", "정책 충돌", "정의 누락", "모호한 표현", "경계값", "예외 처리", "UI/문구"]),
      reqRef: z.string(),
      question: z.string(),
      reason: z.string(),
    }),
  ),
});

export async function claudeAnalyze(spec: string, policy: string, dom: ResolvedDomain): Promise<Omit<Analysis, "createdAt">> {
  const out = await ask(
    dom,
    AnalysisSchema,
    `${docs(spec, policy)}

기획서를 분석하세요.
1. summary: 기능 요약과 가장 큰 리스크 (3문장 이내)
2. keyRequirements: 핵심 요구사항 목록
3. policyGaps: 도메인 정책과 대조했을 때 기획서에 빠졌거나 충돌하는 부분
4. questions: PM 문의표. P0=답 없으면 TC 작성 불가 또는 고위험(R1) 사고 가능, P1=기대 결과가 모호, P2=UI 세부.
   reqRef는 기획서 요구사항 번호를 REQ-001 형식으로(전체에 해당하면 빈 문자열).`,
  );
  const order = { P0: 0, P1: 1, P2: 2 };
  return {
    engine: "claude",
    summary: out.summary,
    keyRequirements: out.keyRequirements,
    policyGaps: out.policyGaps,
    questions: out.questions
      .sort((a, b) => order[a.priority] - order[b.priority])
      .map((q, i) => ({ ...q, reqRef: q.reqRef || undefined, id: `Q-${String(i + 1).padStart(2, "0")}`, status: "open" as const })),
  };
}

// ── ② 테스트 설계 ───────────────────────────────────────────
const DesignSchema = z.object({
  requirements: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string(),
      scope: z.enum(["진행", "회귀", "보류", "제외"]),
      conditions: z.array(z.string()),
      expected: z.string(),
      risk: z.enum(["R1", "R2", "R3", "R4"]),
    }),
  ),
  matrix: z.array(
    z.object({
      reqId: z.string(),
      axis: z.enum(["정상", "예외", "경계값", "UI", "회귀"]),
      platform: z.enum(PLATFORMS),
      planned: z.number().int(),
      note: z.string(),
    }),
  ),
  budget: z.array(
    z.object({ platform: z.enum(PLATFORMS), estimated: z.number().int(), cap: z.number().int(), rationale: z.string() }),
  ),
});

export async function claudeDesign(spec: string, policy: string, answers: string, platforms: Platform[], dom: ResolvedDomain) {
  return ask(
    dom,
    DesignSchema,
    `${docs(spec, policy)}

<PM_답변>\n${answers || "(아직 없음)"}\n</PM_답변>

대상 플랫폼: ${platforms.join(", ")}

TC를 쓰기 전에 테스트를 설계하세요.
1. requirements(요구사항 인벤토리): 기획서를 REQ-001부터 쪼갭니다. scope는 진행/회귀/보류(답변 대기)/제외(범위 밖).
   risk: R1=고위험(${dom.r1}), R2=상태·제한 조건, R3=일반 기능, R4=UI 노출.
   기존 기능이 영향받으면 scope '회귀' REQ를 추가하세요.
2. matrix(TC 설계 매트릭스): 진행·회귀 REQ마다 축(정상/예외/경계값/UI/회귀) × 플랫폼으로 펼치고 planned에 TC 수를 넣습니다.
   R1 REQ는 반드시 경계값 또는 예외 축을 포함합니다. 보류·제외 REQ는 넣지 않습니다.
3. budget: 플랫폼별 예상 TC 수, 권장 상한(cap), 산정 근거.`,
  ) as Promise<{ requirements: Requirement[]; matrix: MatrixRow[]; budget: Budget[] }>;
}

// ── ③ TC 생성 ───────────────────────────────────────────────
const ActionSchema = z.object({
  type: z.enum(ACTION_TYPES),
  target: z.string(),
  value: z.string(),
});

const TcSchema = z.object({
  tcs: z.array(
    z.object({
      reqId: z.string(),
      platform: z.enum(PLATFORMS),
      depth1: z.string(),
      depth2: z.string(),
      depth3: z.string(),
      type: z.enum(["기능", "UI", "예외", "경계값", "회귀"]),
      priority: z.enum(["High", "Medium", "Low"]),
      risk: z.enum(["R1", "R2", "R3", "R4"]),
      precondition: z.string(),
      testData: z.string(),
      steps: z.string(),
      expected: z.string(),
      note: z.string(),
      actions: z.array(ActionSchema),
    }),
  ),
});

export async function claudeTcs(
  spec: string,
  policy: string,
  reqs: Requirement[],
  matrix: MatrixRow[],
  goldenTcs: TestCase[],
  screenMap: string,
  dom: ResolvedDomain,
): Promise<TestCase[]> {
  const golden = goldenTcs.slice(0, 8).map(({ reqId, depth2, depth3, type, precondition, testData, steps, expected }) => ({ reqId, depth2, depth3, type, precondition, testData, steps, expected }));
  const out = await ask(
    dom,
    TcSchema,
    `${docs(spec, policy)}

<요구사항_인벤토리>\n${JSON.stringify(reqs, null, 1)}\n</요구사항_인벤토리>
<TC_설계_매트릭스>\n${JSON.stringify(matrix, null, 1)}\n</TC_설계_매트릭스>
<정답_TC_예시>\n${golden.length ? JSON.stringify(golden, null, 1) : "(없음)"}\n</정답_TC_예시>
<화면_요소_정의>\n${screenMap || "(없음)"}\n</화면_요소_정의>

매트릭스의 각 행을 planned 수만큼 TC로 만드세요. 행 하나도 빠뜨리지 마세요.
- 플랫폼이 API면 요청·응답(상태 코드·본문), 기기면 조작·표시·동작을 기준으로 절차와 기대 결과를 씁니다.
- steps는 '1. ...\\n2. ...' 형식, depth1/2/3은 화면 > 영역 > 세부 동작.
- 경계값 축은 같음/직전/직후 값을 testData에 숫자로 명시합니다.
- 정답 TC 예시가 있으면 어휘와 상세도를 그대로 따릅니다.
- actions: 플랫폼이 Web이고 화면 요소 정의가 있을 때만 채웁니다. 첫 액션은 goto(target은 경로)입니다. 같은 요소가 여러 줄에 있으면 "row=그 줄의 글자 >> 요소", 설문 문항처럼 제목이 붙은 묶음이면 "group=묶음 제목 >> 요소", 이름 옆의 +/− 버튼이나 달력의 날짜처럼 가까운 글자로 가리킬 때는 "near=그 글자 >> 요소", 내부 프레임이면 "frame=이름 >> 요소"로 씁니다. 마우스를 올려야 나오는 메뉴는 hover를 먼저 둡니다. 파일 첨부는 upload(value는 "영수증.pdf", 크기 지정은 "큰파일.jpg 11MB"), 알림·확인 창 문구 검증은 expectDialog(value)입니다. 확인 창은 자동으로 [확인]되며, 취소하려면 그 창을 띄우는 액션 앞에 dismissDialog를 둡니다.
  나머지 target은 화면 요소 정의의 첫 칸(예: label=이메일, role=button:저장, css=#id, 접두어가 없으면 data-testid)을 글자 그대로 씁니다. 정의에 없는 요소는 지어내지 마세요. 없으면 빈 배열로 두세요. 실행 시 AI가 자연어 절차를 직접 읽고 수행합니다.`,
  );
  return out.tcs.map((t, i) => ({
    ...t,
    id: `TC-${String(i + 1).padStart(3, "0")}`,
    automatable: t.platform === "Web",
    status: "draft",
    origin: "ai",
    actions: t.actions.map((a) => ({ type: a.type, target: a.target || undefined, value: a.value || undefined })),
  }));
}
