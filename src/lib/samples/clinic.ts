import type { Action } from "../types";
import { buildTcs, click, disabled, fill, goto, hidden, req, row, see, select, visible, type Sample, type TcSeed } from "./kit";

// ─────────────────────────────────────────────────────────────
// 샘플 과제(의료): "진료 예약 신청" (가상의 병원)
// 데모 화면에는 data-testid가 없다. 라벨·버튼 이름·id만으로 실행되는지 보여 주는 샘플.
// 의도적인 결함 2개는 demo-clinic/ClinicForm.tsx 참고.
// ─────────────────────────────────────────────────────────────

const spec = `# 진료 예약 신청 기획서 v1.0

## 배경
전화 예약에 몰리는 문의를 줄이기 위해 환자가 웹에서 직접 진료를 예약하고 취소할 수 있게 한다.

## 요구사항
1. 환자 이름, 생년월일, 진료과, 진료 희망일, 보호자 연락처 입력란과 [예약 신청] 버튼을 제공한다.
2. 환자 이름, 생년월일, 진료 희망일이 모두 입력되어야 [예약 신청] 버튼이 활성화된다.
3. 예약이 끝나면 "예약이 완료되었습니다." 문구를 노출하고, 예약 내역에 환자 이름과 진료과·날짜를 보여 준다.
4. 만 14세 미만 환자는 보호자 연락처가 필수다. 없으면 "만 14세 미만은 보호자 연락처가 필요합니다." 문구를 노출한다.
5. 예약은 오늘부터 30일 이내만 가능하다. 넘으면 "예약은 30일 이내만 가능합니다.", 지난 날짜면 "지난 날짜는 예약할 수 없습니다." 문구를 노출한다.
6. 같은 환자가 같은 날 같은 진료과를 두 번 예약하면 "이미 같은 날 같은 진료과 예약이 있습니다." 문구를 노출한다.
7. 예약 내역의 [예약 취소] 버튼으로 취소할 수 있으며, "예약이 취소되었습니다." 문구를 노출하고 내역에서 지운다.
8. 예약한 날짜를 변경하는 기능은 추후 정의한다.
9. 진료 하루 전 알림톡을 발송한다. (알림 과제에서 별도 진행)

## 화면
- 진료 예약 > 예약 신청서 / 예약 내역
`;

const policy = `# 도메인 마스터 정책 — 진료 예약

- [PAT-01] 만 나이는 예약 신청일을 기준으로, 생일이 지났는지까지 따져 계산한다.
- [PAT-02] 환자 이름은 내역 화면에서 마스킹한다. 세 글자 이상은 첫 글자와 마지막 글자만(홍*동), 두 글자는 첫 글자만(김*) 보여 준다.
- [CLN-01] 예약 가능 기간은 신청일을 0일로 보고 30일째 되는 날까지다.
- [CLN-02] 일요일은 휴진이며, 선택하면 "일요일은 휴진입니다." 문구를 노출한다.
`;

const screenMap = `경로: /demo-clinic?today={오늘 날짜}  (테스트 데이터 시드: 화면이 '오늘'로 볼 날짜)
label=환자 이름         환자 이름 입력란
label=생년월일         생년월일 (YYYY-MM-DD)
label=진료과           진료과 선택 (내과 / 소아청소년과 / 정형외과)
label=진료 희망일       진료 희망일 (YYYY-MM-DD)
label=보호자 연락처     보호자 연락처 입력란
role=button:예약 신청   [예약 신청] 버튼
role=status            결과·오류 문구
css=#booking-patient   예약 내역의 환자 이름
css=#booking-visit     예약 내역의 진료과·날짜
role=button:예약 취소   [예약 취소] 버튼`;

// 화면의 '오늘'은 2026-03-10(화)로 고정한다. 30일째 = 2026-04-09(목)
const TODAY = "2026-03-10";
const open = goto(`/demo-clinic?today=${TODAY}`);
const book = (name: string, birth: string, date: string, dept = "내과", guardian = ""): Action[] => [
  fill("label=환자 이름", name),
  fill("label=생년월일", birth),
  select("label=진료과", dept),
  fill("label=진료 희망일", date),
  ...(guardian ? [fill("label=보호자 연락처", guardian)] : []),
  click("role=button:예약 신청"),
];
const msg = (t: string) => see("role=status", t);
const DONE = "예약이 완료되었습니다.";
const GUARD = "만 14세 미만은 보호자 연락처가 필요합니다.";
const BASE = `오늘 날짜가 ${TODAY}(화)로 설정된 예약 화면`;
const STEPS = "1. 진료 예약 화면에서 테스트 데이터를 입력한다\n2. [예약 신청]을 누른다";

const seeds: TcSeed[] = [
  {
    reqId: "REQ-001", depth2: "예약 신청서", depth3: "입력란 노출", type: "UI", priority: "Medium", risk: "R4",
    precondition: BASE, testData: "없음", steps: "1. 진료 예약 화면에 진입한다\n2. 신청서 영역을 확인한다",
    expected: "환자 이름·생년월일·진료과·진료 희망일·보호자 연락처 입력란과 [예약 신청] 버튼이 노출된다",
    actions: [open, visible("label=환자 이름"), visible("label=생년월일"), visible("label=진료과"), visible("label=진료 희망일"), visible("label=보호자 연락처"), visible("role=button:예약 신청")],
  },
  {
    reqId: "REQ-002", depth2: "예약 신청서", depth3: "필수값 누락", type: "예외", priority: "Medium", risk: "R3",
    precondition: BASE, testData: "환자 이름 '홍길동', 생년월일·희망일은 빈 값", steps: "1. 환자 이름만 입력한다\n2. [예약 신청] 버튼 상태를 확인한다",
    expected: "[예약 신청] 버튼이 비활성화되어 누를 수 없다",
    actions: [open, fill("label=환자 이름", "홍길동"), disabled("role=button:예약 신청")],
  },
  {
    reqId: "REQ-003", depth2: "예약 완료", depth3: "성인 환자 예약", type: "기능", priority: "High", risk: "R2",
    precondition: BASE, testData: "홍길동 / 1990-05-20 / 정형외과 / 2026-03-12", steps: STEPS,
    expected: "'예약이 완료되었습니다.' 문구와 함께 예약 내역에 '정형외과 · 2026-03-12'가 표시된다",
    actions: [open, ...book("홍길동", "1990-05-20", "2026-03-12", "정형외과"), msg(DONE), see("css=#booking-visit", "정형외과 · 2026-03-12")],
  },
  {
    reqId: "REQ-004", depth2: "보호자 확인", depth3: "만 14세 생일 당일", type: "경계값", priority: "High", risk: "R1",
    precondition: BASE, testData: "생년월일 2012-03-10 (오늘 만 14세가 됨), 보호자 연락처 없음", steps: STEPS,
    expected: "보호자 연락처 없이도 '예약이 완료되었습니다.' 문구가 노출된다",
    actions: [open, ...book("이하늘", "2012-03-10", "2026-03-12"), msg(DONE)], note: "정책 PAT-01",
  },
  {
    reqId: "REQ-004", depth2: "보호자 확인", depth3: "만 14세 생일 하루 전", type: "경계값", priority: "High", risk: "R1",
    precondition: BASE, testData: "생년월일 2012-03-11 (내일 만 14세, 오늘은 만 13세), 보호자 연락처 없음", steps: STEPS,
    expected: "'만 14세 미만은 보호자 연락처가 필요합니다.' 문구가 노출되고 예약되지 않는다",
    actions: [open, ...book("이하늘", "2012-03-11", "2026-03-12"), msg(GUARD)], note: "정책 PAT-01 (Q-01)",
  },
  {
    reqId: "REQ-004", depth2: "보호자 확인", depth3: "보호자 연락처 누락", type: "예외", priority: "High", risk: "R1",
    precondition: BASE, testData: "생년월일 2018-07-01 (만 7세), 보호자 연락처 없음", steps: STEPS,
    expected: "'만 14세 미만은 보호자 연락처가 필요합니다.' 문구가 노출되고 예약 내역이 생기지 않는다",
    actions: [open, ...book("박서준", "2018-07-01", "2026-03-12", "소아청소년과"), msg(GUARD), hidden("css=#booking-patient")],
  },
  {
    reqId: "REQ-004", depth2: "보호자 확인", depth3: "보호자 연락처 입력", type: "기능", priority: "High", risk: "R1",
    precondition: BASE, testData: "생년월일 2018-07-01 (만 7세), 보호자 연락처 010-0000-0000", steps: STEPS,
    expected: "'예약이 완료되었습니다.' 문구가 노출된다",
    actions: [open, ...book("박서준", "2018-07-01", "2026-03-12", "소아청소년과", "010-0000-0000"), msg(DONE)],
  },
  {
    reqId: "REQ-005", depth2: "예약 가능 기간", depth3: "지난 날짜 (어제)", type: "경계값", priority: "Medium", risk: "R2",
    precondition: BASE, testData: "진료 희망일 2026-03-09", steps: STEPS,
    expected: "'지난 날짜는 예약할 수 없습니다.' 문구가 노출된다",
    actions: [open, ...book("홍길동", "1990-05-20", "2026-03-09"), msg("지난 날짜는 예약할 수 없습니다.")],
  },
  {
    reqId: "REQ-005", depth2: "예약 가능 기간", depth3: "오늘", type: "경계값", priority: "Medium", risk: "R2",
    precondition: BASE, testData: "진료 희망일 2026-03-10", steps: STEPS,
    expected: "'예약이 완료되었습니다.' 문구가 노출된다",
    actions: [open, ...book("홍길동", "1990-05-20", "2026-03-10"), msg(DONE)],
  },
  {
    reqId: "REQ-005", depth2: "예약 가능 기간", depth3: "30일째", type: "경계값", priority: "Medium", risk: "R2",
    precondition: BASE, testData: "진료 희망일 2026-04-09 (신청일 + 30일)", steps: STEPS,
    expected: "'예약이 완료되었습니다.' 문구가 노출된다",
    actions: [open, ...book("홍길동", "1990-05-20", "2026-04-09"), msg(DONE)], note: "정책 CLN-01",
  },
  {
    reqId: "REQ-005", depth2: "예약 가능 기간", depth3: "31일째", type: "경계값", priority: "Medium", risk: "R2",
    precondition: BASE, testData: "진료 희망일 2026-04-10 (신청일 + 31일)", steps: STEPS,
    expected: "'예약은 30일 이내만 가능합니다.' 문구가 노출된다",
    actions: [open, ...book("홍길동", "1990-05-20", "2026-04-10"), msg("예약은 30일 이내만 가능합니다.")], note: "정책 CLN-01",
  },
  {
    reqId: "REQ-006", depth2: "예약 제한", depth3: "일요일 휴진", type: "예외", priority: "Medium", risk: "R2",
    precondition: BASE, testData: "진료 희망일 2026-03-15 (일요일)", steps: STEPS,
    expected: "'일요일은 휴진입니다.' 문구가 노출된다",
    actions: [open, ...book("홍길동", "1990-05-20", "2026-03-15"), msg("일요일은 휴진입니다.")], note: "정책 CLN-02 (Q-03)",
  },
  {
    reqId: "REQ-007", depth2: "예약 제한", depth3: "같은 날 중복 예약", type: "예외", priority: "Medium", risk: "R2",
    precondition: "홍길동 환자가 2026-03-12 내과를 이미 예약했다", testData: "홍길동 / 내과 / 2026-03-12", steps: "1. 2026-03-12 내과를 예약한다\n2. 같은 내용으로 [예약 신청]을 한 번 더 누른다",
    expected: "'이미 같은 날 같은 진료과 예약이 있습니다.' 문구가 노출된다",
    actions: [open, ...book("홍길동", "1990-05-20", "2026-03-12"), msg(DONE), click("role=button:예약 신청"), msg("이미 같은 날 같은 진료과 예약이 있습니다.")],
  },
  {
    reqId: "REQ-008", depth2: "예약 내역", depth3: "예약 취소", type: "기능", priority: "Medium", risk: "R2",
    precondition: "홍길동 환자가 2026-03-12 내과를 이미 예약했다", testData: "홍길동 / 내과 / 2026-03-12", steps: "1. 예약 내역에서 [예약 취소]를 누른다",
    expected: "'예약이 취소되었습니다.' 문구가 노출되고 내역에서 해당 예약이 사라진다",
    actions: [open, ...book("홍길동", "1990-05-20", "2026-03-12"), msg(DONE), click("role=button:예약 취소"), msg("예약이 취소되었습니다."), hidden("css=#booking-patient")],
  },
  {
    reqId: "REQ-009", depth2: "예약 내역", depth3: "이름 마스킹 (세 글자)", type: "기능", priority: "High", risk: "R1",
    precondition: BASE, testData: "환자 이름 '홍길동'", steps: STEPS,
    expected: "예약 내역의 환자 이름이 '홍*동'으로 표시된다",
    actions: [open, ...book("홍길동", "1990-05-20", "2026-03-12"), see("css=#booking-patient", "홍*동")], note: "정책 PAT-02",
  },
  {
    reqId: "REQ-009", depth2: "예약 내역", depth3: "이름 마스킹 (두 글자)", type: "경계값", priority: "High", risk: "R1",
    precondition: BASE, testData: "환자 이름 '김민'", steps: STEPS,
    expected: "예약 내역의 환자 이름이 '김*'으로 표시된다",
    actions: [open, ...book("김민", "1990-05-20", "2026-03-12"), see("css=#booking-patient", "김*")], note: "정책 PAT-02 (Q-02)",
  },
];

export const clinicSample: Sample = {
  id: "clinic",
  domain: "medical",
  icon: "🏥",
  name: "진료 예약 신청 v1.0",
  tagline: "만 나이 경계, 예약 기간, 환자 이름 마스킹",
  demoPath: `/demo-clinic?today=${TODAY}`,
  demoLabel: "데모 병원",
  spec,
  policy,
  screenMap,
  analysis: {
    engine: "demo",
    summary:
      "환자가 웹에서 진료를 예약·취소하는 기능. 만 14세 미만 보호자 확인과 환자 이름 노출이 가장 큰 리스크다. 나이 계산 기준일, 이름 마스킹, 휴진일이 기획서에 없고 정책서에만 있어 확인이 필요하다.",
    keyRequirements: ["신청서 입력과 필수값 확인", "만 14세 미만 보호자 연락처 필수", "오늘부터 30일 이내 예약", "같은 날 같은 진료과 중복 예약 방지", "예약 내역 표시와 취소"],
    policyGaps: [
      "만 나이 계산 기준일이 기획서에 없음 → 정책 PAT-01 (신청일 기준, 생일 반영)",
      "예약 내역의 환자 이름 마스킹이 기획서에 없음 → 정책 PAT-02",
      "일요일 휴진 처리가 기획서에 없음 → 정책 CLN-02",
      "30일 계산에 오늘을 포함하는지 기획서에 없음 → 정책 CLN-01 (신청일 = 0일)",
    ],
    questions: [
      { id: "Q-01", priority: "P0", category: "경계값", reqRef: "REQ-004", status: "open", question: "만 14세는 신청일과 진료일 중 어느 날을 기준으로 계산하나요? 생일 하루 전이면 보호자 연락처가 필요한가요?", reason: "기획서는 '만 14세 미만'만 표기. 연도만 빼서 계산하면 생일 전 환자가 보호자 확인 없이 예약된다. 정책 PAT-01은 신청일 기준." },
      { id: "Q-02", priority: "P0", category: "정책 갭", reqRef: "REQ-003", status: "open", question: "예약 내역에 환자 이름을 그대로 보여 주나요, 마스킹하나요? 두 글자 이름은 어떻게 표시하나요?", reason: "기획서는 '환자 이름을 보여 준다'로만 되어 있고, 정책 PAT-02는 마스킹을 요구한다." },
      { id: "Q-03", priority: "P1", category: "정책 갭", reqRef: "REQ-005", status: "open", question: "일요일과 공휴일을 선택하면 어떤 문구를 보여 주나요?", reason: "정책 CLN-02는 일요일 휴진만 정의한다. 공휴일은 정책에도 없다." },
      { id: "Q-04", priority: "P1", category: "정의 누락", reqRef: "REQ-006", status: "open", question: "이름이 같은 다른 환자는 무엇으로 구분하나요?", reason: "중복 예약을 막는 '같은 환자'의 기준이 없다. 동명이인의 예약이 막히거나 섞일 수 있다." },
      { id: "Q-05", priority: "P1", category: "정의 누락", reqRef: "REQ-008", status: "open", question: "예약 날짜 변경의 흐름과 가능 시점을 정의해 주세요.", reason: "기획서 8번이 '추후 정의'로 남아 있어 보류로 설계한다." },
      { id: "Q-06", priority: "P2", category: "예외 처리", reqRef: "REQ-007", status: "open", question: "취소하기 전에 확인 팝업을 띄우나요? 진료 당일에도 취소할 수 있나요?", reason: "취소 가능 시점과 확인 단계가 없다." },
    ],
  },
  requirements: [
    req("REQ-001", "예약 신청서 노출", "입력란 5개와 [예약 신청] 버튼 제공", "진행", ["예약 화면 진입"], "입력란과 버튼이 보인다", "R4"),
    req("REQ-002", "필수값 확인", "이름·생년월일·희망일이 있어야 버튼 활성화", "진행", ["필수값 일부 누락"], "[예약 신청] 비활성화", "R3"),
    req("REQ-003", "예약 완료와 내역", "완료 문구와 예약 내역 표시", "진행", ["성인 환자, 예약 가능한 날짜"], "완료 문구, 내역에 진료과·날짜 표시", "R2"),
    req("REQ-004", "만 14세 미만 보호자 확인", "신청일 기준 만 14세 미만은 보호자 연락처 필수 (PAT-01)", "진행", ["생일 당일 / 하루 전", "연락처 있음 / 없음"], "미만이고 연락처가 없으면 안내 문구, 예약 안 됨", "R1"),
    req("REQ-005", "예약 가능 기간", "오늘(0일)부터 30일째까지 (CLN-01)", "진행", ["어제 / 오늘 / 30일째 / 31일째"], "범위 안은 예약, 밖은 안내 문구", "R2"),
    req("REQ-006", "일요일 휴진", "일요일 선택 시 휴진 안내 (CLN-02)", "진행", ["일요일 선택"], "'일요일은 휴진입니다.' 노출", "R2"),
    req("REQ-007", "중복 예약 방지", "같은 환자·날짜·진료과는 한 번만", "진행", ["이미 예약된 상태"], "중복 안내 문구 노출", "R2"),
    req("REQ-008", "예약 취소", "[예약 취소]로 내역 삭제", "진행", ["예약 완료 상태"], "취소 문구, 내역에서 삭제", "R2"),
    req("REQ-009", "환자 이름 마스킹", "내역 화면의 이름 마스킹 (PAT-02)", "진행", ["세 글자 / 두 글자 이름"], "홍*동 / 김* 으로 표시", "R1"),
    req("REQ-010", "예약 날짜 변경", "변경 흐름", "보류", ["Q-05 답변 대기"], "PM 답변 후 정의", "R2"),
    req("REQ-011", "진료 전 알림톡", "하루 전 알림톡 발송", "제외", ["알림 과제"], "본 과제 범위 아님", "R3"),
  ],
  matrix: [
    row("REQ-001", "UI", 1, "입력란·버튼 노출"),
    row("REQ-002", "예외", 1, "필수값 누락"),
    row("REQ-003", "정상", 1, "성인 예약"),
    row("REQ-004", "경계값", 2, "만 14세 생일 당일 / 하루 전"),
    row("REQ-004", "예외", 1, "보호자 연락처 누락"),
    row("REQ-004", "정상", 1, "보호자 연락처 입력"),
    row("REQ-005", "경계값", 4, "어제 / 오늘 / 30일째 / 31일째"),
    row("REQ-006", "예외", 1, "일요일 선택"),
    row("REQ-007", "예외", 1, "같은 날 같은 진료과"),
    row("REQ-008", "정상", 1, "취소 후 내역 삭제"),
    row("REQ-009", "정상", 1, "세 글자 이름"),
    row("REQ-009", "경계값", 1, "두 글자 이름"),
  ],
  budget: [{ platform: "Web", estimated: 16, cap: 22, rationale: "진행 REQ 9개. R1(보호자 확인·개인정보)과 날짜 경계에 TC를 집중 배정." }],
  testCases: () => buildTcs("진료 예약", seeds),
};
