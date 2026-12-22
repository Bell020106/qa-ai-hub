import type { Action } from "../types";
import { buildTcs, click, disabled, enabled, goto, hidden, req, row, see, select, visible, type Sample, type TcSeed } from "./kit";

// ─────────────────────────────────────────────────────────────
// 샘플 과제(교육): "온라인 수료 시험" (가상의 이러닝)
// 여러 번 응시하는 상태 전이와 판정 기준을 다룬다. 이 화면에도 data-testid가 없다.
// 의도적인 결함 2개는 demo-exam/ExamSheet.tsx 참고.
// ─────────────────────────────────────────────────────────────

const spec = `# 온라인 수료 시험 기획서 v1.1

## 배경
강의를 마친 수강생이 웹에서 수료 시험을 보고, 기준을 넘으면 바로 수료증을 받게 한다.

## 요구사항
1. 시험은 O/X 5문항이며, 문항마다 답을 고르는 선택란과 [제출] 버튼을 제공한다.
2. 5문항에 모두 답해야 [제출] 버튼이 활성화된다.
3. 문항당 20점으로 채점하고, 제출하면 이번 점수를 보여 준다.
4. 60점 이상이면 "합격", 미만이면 "불합격"으로 표시한다.
5. 시험은 최대 3회까지 응시할 수 있다. 남은 응시 횟수를 보여 주고, 모두 쓰면 [다시 응시] 버튼을 비활성화한다.
6. 합격한 수강생은 다시 응시할 수 없다.
7. 여러 번 응시한 경우의 최종 점수를 함께 보여 준다.
8. 합격하고 출석률이 80% 이상이면 [수료증 발급] 버튼을 활성화한다. 출석률이 모자라면 "출석률 80% 이상이어야 수료할 수 있습니다." 문구를 노출한다.
9. [수료증 발급]을 누르면 "수료증이 발급되었습니다." 문구를 노출한다.
10. 응시 중 새로고침하거나 연결이 끊겼을 때의 처리는 추후 정의한다.
11. 강의 영상 배속 기능을 제공한다. (플레이어 과제에서 별도 진행)

## 화면
- 내 강의 > 수료 시험 > 시험지 / 결과
`;

const policy = `# 도메인 마스터 정책 — 평가·수료

- [EXM-01] 여러 번 응시하면 가장 높은 점수를 최종 점수로 한다.
- [EXM-02] 응시 횟수는 제출한 순간에 한 번 차감한다.
- [CRT-01] 수료 기준 출석률은 80%를 포함한다.
`;

const screenMap = `경로: /demo-exam?attendance={출석률}  (테스트 데이터 시드: 수강생의 출석률)
label=1번 문제           1번 답 선택 (O / X). 2번~5번 문제도 같은 형식
role=button:제출         [제출] 버튼
css=#last-score          이번 점수 (예: 60점)
css=#final-score         최종 점수
css=#result              합격 / 불합격
css=#remaining           남은 응시 횟수 (예: 2회)
role=button:다시 응시     [다시 응시] 버튼
role=button:수료증 발급   [수료증 발급] 버튼
role=status              안내 문구`;

const KEY = ["O", "X", "O", "X", "O"];
const open = (attendance = 90) => goto(`/demo-exam?attendance=${attendance}`);
/** 앞에서부터 n문항만 맞힌다 */
const answer = (n: number): Action[] => KEY.map((k, i) => select(`label=${i + 1}번 문제`, i < n ? k : k === "O" ? "X" : "O"));
const take = (n: number): Action[] => [...answer(n), click("role=button:제출")];
const retry = click("role=button:다시 응시");
const START = "출석률 90% 수강생이 시험 화면에 진입했다";
const STEPS = "1. 테스트 데이터대로 답을 고른다\n2. [제출]을 누른다";

const passSeed = (n: number, label: string, result: string): TcSeed => ({
  reqId: "REQ-004", depth2: "합격 판정", depth3: `${n * 20}점 (${label})`, type: "경계값", priority: "High", risk: "R1",
  precondition: START, testData: `${n}문항 정답 = ${n * 20}점`, steps: STEPS, expected: `결과가 '${result}'으로 표시된다`,
  actions: [open(), ...take(n), see("css=#last-score", `${n * 20}점`), see("css=#result", result)],
});

const seeds: TcSeed[] = [
  {
    reqId: "REQ-001", depth2: "시험지", depth3: "문항 노출", type: "UI", priority: "Medium", risk: "R4",
    precondition: START, testData: "없음", steps: "1. 수료 시험 화면에 진입한다", expected: "1번~5번 답 선택란과 [제출] 버튼이 노출된다",
    actions: [open(), ...KEY.map((_, i) => visible(`label=${i + 1}번 문제`)), visible("role=button:제출")],
  },
  {
    reqId: "REQ-002", depth2: "시험지", depth3: "일부 문항 미응답", type: "예외", priority: "Medium", risk: "R3",
    precondition: START, testData: "1~4번만 답함, 5번은 빈 값", steps: "1. 1번부터 4번까지만 답을 고른다\n2. [제출] 버튼 상태를 확인한다", expected: "[제출] 버튼이 비활성화되어 누를 수 없다",
    actions: [open(), ...answer(5).slice(0, 4), disabled("role=button:제출")],
  },
  {
    reqId: "REQ-002", depth2: "시험지", depth3: "모든 문항 응답", type: "기능", priority: "Medium", risk: "R3",
    precondition: START, testData: "1~5번 모두 답함", steps: "1. 5문항의 답을 모두 고른다\n2. [제출] 버튼 상태를 확인한다", expected: "[제출] 버튼이 활성화된다",
    actions: [open(), ...answer(5), enabled("role=button:제출")],
  },
  {
    reqId: "REQ-003", depth2: "채점", depth3: "만점", type: "기능", priority: "High", risk: "R1",
    precondition: START, testData: "5문항 정답", steps: STEPS, expected: "이번 점수가 100점으로 표시된다",
    actions: [open(), ...take(5), see("css=#last-score", "100점")],
  },
  {
    reqId: "REQ-003", depth2: "채점", depth3: "0점", type: "경계값", priority: "Medium", risk: "R1",
    precondition: START, testData: "5문항 오답", steps: STEPS, expected: "이번 점수가 0점으로 표시된다",
    actions: [open(), ...take(0), see("css=#last-score", "0점")],
  },
  passSeed(2, "기준 직전", "불합격"),
  passSeed(3, "기준과 같음", "합격"),
  passSeed(4, "기준 직후", "합격"),
  {
    reqId: "REQ-005", depth2: "재응시", depth3: "1회 불합격 후", type: "기능", priority: "Medium", risk: "R2",
    precondition: START, testData: "1회차 40점", steps: STEPS, expected: "남은 응시 횟수가 2회로 표시되고 [다시 응시] 버튼이 활성화된다",
    actions: [open(), ...take(2), see("css=#remaining", "2회"), enabled("role=button:다시 응시")],
  },
  {
    reqId: "REQ-005", depth2: "재응시", depth3: "3회 모두 사용", type: "경계값", priority: "High", risk: "R2",
    precondition: START, testData: "1·2·3회차 모두 40점", steps: "1. 40점이 되도록 제출한다\n2. [다시 응시]를 눌러 같은 방법으로 3회차까지 제출한다", expected: "남은 응시 횟수가 0회로 표시되고 [다시 응시] 버튼이 비활성화된다",
    actions: [open(), ...take(2), retry, ...take(2), retry, ...take(2), see("css=#remaining", "0회"), disabled("role=button:다시 응시")],
  },
  {
    reqId: "REQ-006", depth2: "재응시", depth3: "합격 후 재응시 차단", type: "예외", priority: "Medium", risk: "R2",
    precondition: START, testData: "1회차 100점", steps: STEPS, expected: "[다시 응시] 버튼이 노출되지 않는다",
    actions: [open(), ...take(5), see("css=#result", "합격"), hidden("role=button:다시 응시")],
  },
  {
    reqId: "REQ-007", depth2: "최종 점수", depth3: "점수가 오른 경우", type: "기능", priority: "High", risk: "R1",
    precondition: START, testData: "1회차 20점 → 2회차 40점", steps: "1. 20점이 되도록 제출한다\n2. [다시 응시]를 눌러 40점이 되도록 제출한다", expected: "최종 점수가 40점으로 표시된다",
    actions: [open(), ...take(1), retry, ...take(2), see("css=#final-score", "40점")], note: "정책 EXM-01",
  },
  {
    reqId: "REQ-007", depth2: "최종 점수", depth3: "점수가 떨어진 경우", type: "경계값", priority: "High", risk: "R1",
    precondition: START, testData: "1회차 40점 → 2회차 20점", steps: "1. 40점이 되도록 제출한다\n2. [다시 응시]를 눌러 20점이 되도록 제출한다", expected: "이번 점수는 20점, 최종 점수는 최고점인 40점으로 표시된다",
    actions: [open(), ...take(2), retry, ...take(1), see("css=#last-score", "20점"), see("css=#final-score", "40점")], note: "정책 EXM-01 (Q-01)",
  },
  {
    reqId: "REQ-008", depth2: "수료 조건", depth3: "출석률 79%", type: "경계값", priority: "High", risk: "R1",
    precondition: "출석률 79% 수강생이 시험 화면에 진입했다", testData: "출석률 79%, 100점", steps: STEPS, expected: "[수료증 발급] 버튼이 비활성화되고 '출석률 80% 이상이어야 수료할 수 있습니다.' 문구가 노출된다",
    actions: [open(79), ...take(5), disabled("role=button:수료증 발급"), see("role=status", "출석률 80% 이상이어야 수료할 수 있습니다.")],
  },
  {
    reqId: "REQ-008", depth2: "수료 조건", depth3: "출석률 정확히 80%", type: "경계값", priority: "High", risk: "R1",
    precondition: "출석률 80% 수강생이 시험 화면에 진입했다", testData: "출석률 80%, 100점", steps: STEPS, expected: "[수료증 발급] 버튼이 활성화된다",
    actions: [open(80), ...take(5), enabled("role=button:수료증 발급")], note: "정책 CRT-01",
  },
  {
    reqId: "REQ-008", depth2: "수료 조건", depth3: "출석률 81%", type: "경계값", priority: "Medium", risk: "R1",
    precondition: "출석률 81% 수강생이 시험 화면에 진입했다", testData: "출석률 81%, 100점", steps: STEPS, expected: "[수료증 발급] 버튼이 활성화된다",
    actions: [open(81), ...take(5), enabled("role=button:수료증 발급")],
  },
  {
    reqId: "REQ-009", depth2: "수료증", depth3: "발급", type: "기능", priority: "Medium", risk: "R2",
    precondition: "출석률 90% 수강생이 시험에 합격했다", testData: "출석률 90%, 100점", steps: "1. 시험에 합격한다\n2. [수료증 발급]을 누른다", expected: "'수료증이 발급되었습니다.' 문구가 노출된다",
    actions: [open(), ...take(5), click("role=button:수료증 발급"), see("role=status", "수료증이 발급되었습니다.")],
  },
];

export const examSample: Sample = {
  id: "exam",
  domain: "education",
  icon: "🎓",
  name: "온라인 수료 시험 v1.1",
  tagline: "합격선, 재응시 횟수, 최종 점수, 수료 출석률",
  demoPath: "/demo-exam?attendance=90",
  demoLabel: "데모 시험장",
  spec,
  policy,
  screenMap,
  analysis: {
    engine: "demo",
    summary:
      "수강생이 O/X 시험을 최대 3회 보고, 합격과 출석률 기준을 채우면 수료증을 받는 기능. 합격·수료 판정이 잘못되면 자격이 없는 사람이 수료하거나 그 반대가 되므로 기준값과 최종 점수 산정이 가장 큰 리스크다.",
    keyRequirements: ["O/X 5문항, 문항당 20점", "60점 이상 합격", "최대 3회 응시, 합격 후 재응시 불가", "여러 번 응시했을 때의 최종 점수", "합격 + 출석률 80% 이상이면 수료증"],
    policyGaps: [
      "최종 점수의 산정 방식이 기획서에 없음 → 정책 EXM-01 (최고점)",
      "응시 횟수를 시작할 때와 제출할 때 중 언제 차감하는지 없음 → 정책 EXM-02 (제출 시)",
    ],
    questions: [
      { id: "Q-01", priority: "P0", category: "정책 갭", reqRef: "REQ-007", status: "open", question: "여러 번 응시하면 최종 점수는 최고점, 마지막 점수, 평균 중 무엇인가요?", reason: "기획서 7번은 '최종 점수를 보여 준다'로만 표기. 정책 EXM-01은 최고점. 점수가 떨어진 경우에만 차이가 드러난다." },
      { id: "Q-02", priority: "P0", category: "정의 누락", reqRef: "REQ-010", status: "open", question: "응시 중 새로고침하거나 연결이 끊기면 답안과 응시 횟수는 어떻게 되나요?", reason: "기획서 10번이 '추후 정의'로 남아 있다. 답안 유실은 민원으로 이어진다." },
      { id: "Q-03", priority: "P1", category: "경계값", reqRef: "REQ-008", status: "open", question: "출석률 79.6%처럼 소수점이 있으면 반올림해서 80%로 보나요?", reason: "정책 CRT-01은 80%를 포함한다고만 되어 있고 소수점 처리가 없다." },
      { id: "Q-04", priority: "P1", category: "정의 누락", reqRef: "REQ-005", status: "open", question: "3회를 모두 쓰고 불합격한 수강생에게는 무엇을 안내하나요?", reason: "버튼 비활성화만 있고 다음 행동(재수강 등)이 없다." },
      { id: "Q-05", priority: "P2", category: "UI/문구", reqRef: "REQ-009", status: "open", question: "수료증을 이미 받은 뒤 버튼을 다시 누르면 재발급되나요?", reason: "발급 후 버튼 상태가 정의되지 않았다." },
    ],
  },
  requirements: [
    req("REQ-001", "시험지 노출", "O/X 5문항 선택란과 [제출] 버튼", "진행", ["시험 화면 진입"], "선택란과 버튼이 보인다", "R4"),
    req("REQ-002", "모든 문항 응답", "5문항에 답해야 [제출] 활성화", "진행", ["4문항 / 5문항 응답"], "4문항이면 비활성, 5문항이면 활성", "R3"),
    req("REQ-003", "채점", "문항당 20점", "진행", ["전부 정답 / 전부 오답"], "100점 / 0점", "R1"),
    req("REQ-004", "합격 판정", "60점 이상 합격", "진행", ["40 / 60 / 80점"], "60점부터 합격", "R1"),
    req("REQ-005", "응시 횟수", "최대 3회, 제출할 때 차감 (EXM-02)", "진행", ["1회 사용 / 3회 사용"], "남은 횟수 표시, 0회면 [다시 응시] 비활성", "R2"),
    req("REQ-006", "합격 후 재응시 불가", "합격하면 다시 응시할 수 없음", "진행", ["합격 상태"], "[다시 응시]가 보이지 않는다", "R2"),
    req("REQ-007", "최종 점수", "여러 번 응시하면 최고점 (EXM-01)", "진행", ["점수 상승 / 점수 하락"], "가장 높은 점수를 표시", "R1"),
    req("REQ-008", "수료 조건", "합격 + 출석률 80% 이상 (CRT-01)", "진행", ["79 / 80 / 81%"], "80%부터 [수료증 발급] 활성화", "R1"),
    req("REQ-009", "수료증 발급", "버튼을 누르면 발급 문구", "진행", ["수료 조건 충족"], "'수료증이 발급되었습니다.' 노출", "R2"),
    req("REQ-010", "응시 중 이탈", "새로고침·연결 끊김 처리", "보류", ["Q-02 답변 대기"], "PM 답변 후 정의", "R1"),
    req("REQ-011", "영상 배속", "강의 영상 배속", "제외", ["플레이어 과제"], "본 과제 범위 아님", "R4"),
  ],
  matrix: [
    row("REQ-001", "UI", 1, "문항·버튼 노출"),
    row("REQ-002", "예외", 1, "일부 미응답"),
    row("REQ-002", "정상", 1, "모두 응답"),
    row("REQ-003", "정상", 1, "만점"),
    row("REQ-003", "경계값", 1, "0점"),
    row("REQ-004", "경계값", 3, "40 / 60 / 80점"),
    row("REQ-005", "정상", 1, "1회 사용"),
    row("REQ-005", "경계값", 1, "3회 모두 사용"),
    row("REQ-006", "예외", 1, "합격 후 재응시"),
    row("REQ-007", "정상", 1, "점수 상승"),
    row("REQ-007", "경계값", 1, "점수 하락 (EXM-01)"),
    row("REQ-008", "경계값", 3, "79 / 80 / 81%"),
    row("REQ-009", "정상", 1, "발급"),
  ],
  budget: [{ platform: "Web", estimated: 17, cap: 23, rationale: "진행 REQ 9개. 판정 기준(합격선·출석률·최종 점수)의 경계값에 TC를 집중 배정." }],
  testCases: () => buildTcs("수료 시험", seeds),
};
