import type { Action, Analysis, Budget, MatrixRow, Requirement, TestCase } from "./types";

// ─────────────────────────────────────────────────────────────
// 샘플 과제: "장바구니 쿠폰 적용" (가상의 커머스 기능)
// API 키 없이도 전체 파이프라인을 시연할 수 있도록
// 분석·설계·TC 결과를 미리 만들어 둔 '데모 엔진'용 데이터.
// 데모 쇼핑몰(/demo-shop)에는 의도적인 결함 2개가 심어져 있다.
// ─────────────────────────────────────────────────────────────

export const SAMPLE_NAME = "장바구니 쿠폰 적용 v1.2";

export const SAMPLE_SPEC = `# 장바구니 쿠폰 적용 기획서 v1.2

## 배경
신규 회원의 첫 구매 전환율을 높이기 위해 장바구니에서 바로 쿠폰 코드를 입력해 할인받을 수 있게 한다.

## 요구사항
1. 장바구니 하단에 쿠폰 코드 입력란과 [적용] 버튼을 제공한다.
2. 쿠폰 코드는 대소문자를 구분하지 않는다.
3. WELCOME10 쿠폰은 상품 금액의 10%를 할인하며, 최대 할인 금액은 5,000원이다.
4. 쿠폰은 상품 금액 20,000원 이상일 때만 적용할 수 있다. 미달 시 "최소 주문금액 20,000원 이상부터 사용 가능합니다." 문구를 노출한다.
5. 만료된 쿠폰(EXPIRED5)을 입력하면 "만료된 쿠폰입니다." 문구를 노출한다.
6. 존재하지 않는 코드를 입력하면 "유효하지 않은 쿠폰 코드입니다." 문구를 노출한다.
7. 쿠폰은 주문당 1장만 적용할 수 있으며, 쿠폰 적용 중에는 입력란이 비활성화된다. 다른 쿠폰으로 바꾸는 경우의 처리는 추후 정의한다.
8. 결제 예정 금액 = 상품 금액 - 쿠폰 할인 + 배송비. 결제 금액 30,000원 이상이면 무료배송, 미만이면 배송비 3,000원.
9. 쿠폰 코드가 비어 있으면 [적용] 버튼은 비활성화된다.
10. 적용된 쿠폰은 [삭제] 버튼으로 해제할 수 있으며, 해제 시 금액은 쿠폰 적용 전으로 돌아간다.
11. 신규 가입 시 앱 푸시로 쿠폰 코드를 발송한다. (마케팅 과제에서 별도 진행)

## 화면
- 장바구니 > 주문 금액 영역 > 쿠폰 입력 영역 (Figma: Cart / Coupon v3)
`;

export const SAMPLE_POLICY = `# 도메인 마스터 정책 — 쿠폰·결제

- [CPN-01] 할인 금액은 원 단위 미만을 절사(내림)한다.
- [CPN-02] 쿠폰은 주문당 1장만 사용할 수 있으며 중복 적용은 불가하다.
- [CPN-03] 쿠폰 코드 비교 시 앞뒤 공백은 제거(trim)하고 대소문자를 구분하지 않는다.
- [CPN-04] 정률 쿠폰의 최대 할인 금액에 도달하면 "최대 할인 금액이 적용되었습니다." 안내를 노출한다.
- [DLV-01] 무료배송 기준 금액은 쿠폰 할인이 적용된 후의 금액으로 판단한다.
- [DLV-02] 기본 배송비는 3,000원이다.
- [ORD-01] 장바구니 금액이 바뀌어 쿠폰 최소 주문금액 미만이 되면 쿠폰을 자동 해제하고 안내한다.
`;

export const SAMPLE_SCREEN_MAP = `경로: /demo-shop?amount={상품금액}  (테스트 데이터 시드: 장바구니에 해당 금액 상품 1개)
coupon-input    쿠폰 코드 입력란
coupon-apply    [적용] 버튼
coupon-message  적용 결과/오류 문구
applied-coupon  적용된 쿠폰 표시 영역
coupon-remove   [삭제] 버튼
subtotal        상품 금액
discount        쿠폰 할인 금액 (예: 2,500원)
shipping        배송비 (예: 3,000원 / 0원)
total           결제 예정 금액`;

export const SAMPLE_ANALYSIS: Omit<Analysis, "createdAt"> = {
  engine: "demo",
  summary:
    "장바구니에서 쿠폰 코드(WELCOME10, 10% · 최대 5,000원 · 최소 20,000원)를 입력해 할인받는 기능. 결제 예정 금액과 무료배송(30,000원) 계산이 함께 바뀌므로 금액 계산·경계값 리스크가 가장 크다. 기획서 11번(앱 푸시 발송)은 본 과제 범위 밖이다.",
  keyRequirements: [
    "쿠폰 입력 UI와 빈 값일 때 [적용] 비활성화",
    "정률 할인 10%, 최대 5,000원, 원 단위 절사",
    "최소 주문금액 20,000원 '이상' 조건과 미달 문구",
    "만료·미존재 코드 오류 문구",
    "주문당 1장, 적용 중 입력란 비활성화, [삭제]로 해제",
    "결제 예정 금액과 무료배송(30,000원) 계산",
  ],
  policyGaps: [
    "무료배송 기준이 할인 전/후 금액 중 무엇인지 기획서에 없음 → 정책 DLV-01은 '할인 후' 기준",
    "할인 금액 절사 규칙이 기획서에 없음 → 정책 CPN-01 (원 단위 미만 내림)",
    "공백(trim) 처리 언급 없음 → 정책 CPN-03",
    "최대 할인 도달 안내 문구가 기획서에 없음 → 정책 CPN-04",
    "장바구니 금액 변경 시 쿠폰 자동 해제가 기획서에 없음 → 정책 ORD-01",
  ],
  questions: [
    {
      id: "Q-01", priority: "P0", category: "정책 갭", reqRef: "REQ-008", status: "open",
      question: "무료배송 기준 30,000원은 쿠폰 할인 전 상품 금액인가요, 할인 후 금액인가요?",
      reason: "기획서 8번은 '결제 금액'으로만 표기. 정책 DLV-01은 할인 후 기준. 할인으로 30,000원 아래로 내려가는 구간(30,000~33,333원)에서 결제 금액이 3,000원 달라진다.",
    },
    {
      id: "Q-02", priority: "P0", category: "정의 누락", reqRef: "REQ-007", status: "open",
      question: "쿠폰 적용 중 다른 쿠폰으로 교체하는 흐름(확인 팝업, 문구, 기존 쿠폰 반환)을 정의해 주세요.",
      reason: "기획서 7번이 '추후 정의'로 남아 있어 TC를 쓸 수 없음. 현재는 '보류'로 설계하고 입력란 비활성화만 검증한다.",
    },
    {
      id: "Q-03", priority: "P1", category: "정책 갭", reqRef: "REQ-004", status: "open",
      question: "쿠폰 적용 후 장바구니 수량을 줄여 20,000원 미만이 되면 쿠폰을 자동 해제하나요? 안내 문구는 무엇인가요?",
      reason: "정책 ORD-01은 자동 해제를 요구하지만 기획서에 화면 동작과 문구가 없다.",
    },
    {
      id: "Q-04", priority: "P1", category: "UI/문구", reqRef: "REQ-003", status: "open",
      question: "최대 할인 5,000원에 도달했을 때 '최대 할인 금액이 적용되었습니다.' 안내를 노출하나요?",
      reason: "정책 CPN-04에는 있지만 기획서와 Figma에 해당 문구가 없다.",
    },
    {
      id: "Q-05", priority: "P1", category: "경계값", reqRef: "REQ-002", status: "open",
      question: "코드 앞뒤 공백(예: ' WELCOME10 ')을 입력하면 정상 적용되나요?",
      reason: "기획서는 대소문자만 언급. 정책 CPN-03은 trim을 요구한다. 복사-붙여넣기 입력에서 자주 발생.",
    },
    {
      id: "Q-06", priority: "P2", category: "UI/문구", reqRef: "REQ-005", status: "open",
      question: "오류 문구의 노출 위치(입력란 하단/토스트)와 다시 입력할 때 문구가 사라지는 시점을 알려 주세요.",
      reason: "문구 내용은 정의되어 있으나 노출 방식이 없어 UI TC의 기대 결과를 확정할 수 없다.",
    },
  ],
};

const R = (
  id: string, title: string, description: string, scope: Requirement["scope"],
  conditions: string[], expected: string, risk: Requirement["risk"],
): Requirement => ({ id, title, description, scope, conditions, expected, risk });

export const SAMPLE_REQUIREMENTS: Requirement[] = [
  R("REQ-001", "쿠폰 입력 영역 노출", "장바구니 하단에 쿠폰 코드 입력란과 [적용] 버튼 제공", "진행", ["장바구니에 상품 1개 이상"], "입력란과 [적용] 버튼이 보인다", "R4"),
  R("REQ-002", "코드 대소문자 무시", "쿠폰 코드는 대소문자를 구분하지 않음", "진행", ["소문자/대소문자 혼합 입력"], "WELCOME10과 같은 할인이 적용된다", "R3"),
  R("REQ-003", "정률 할인과 최대 할인", "상품 금액의 10%, 최대 5,000원, 원 단위 미만 절사(CPN-01)", "진행", ["상품 금액 20,000원 이상"], "할인 금액 = min(내림(상품 금액×10%), 5,000)", "R1"),
  R("REQ-004", "최소 주문금액", "상품 금액 20,000원 이상일 때만 적용", "진행", ["19,999 / 20,000 / 20,001원"], "20,000원 이상 적용, 미만은 안내 문구", "R1"),
  R("REQ-005", "만료 쿠폰", "EXPIRED5 입력 시 만료 문구", "진행", ["만료 코드"], "'만료된 쿠폰입니다.' 노출, 할인 0원", "R3"),
  R("REQ-006", "존재하지 않는 코드", "등록되지 않은 코드 입력 시 오류 문구", "진행", ["임의 문자열"], "'유효하지 않은 쿠폰 코드입니다.' 노출", "R3"),
  R("REQ-007", "주문당 1장", "쿠폰 적용 중 입력란 비활성화 (교체 흐름은 Q-02 답변 후)", "진행", ["쿠폰 적용 완료 상태"], "입력란이 비활성화된다", "R2"),
  R("REQ-008", "결제 예정 금액·배송비", "상품 - 할인 + 배송비. 할인 후 30,000원 이상 무료배송(DLV-01), 미만 3,000원", "진행", ["할인 후 29,999 / 30,000원 경계", "할인으로 30,000원 미만이 되는 구간"], "결제 예정 금액과 배송비가 정책대로 계산된다", "R1"),
  R("REQ-009", "빈 값 버튼 비활성화", "쿠폰 코드가 비어 있으면 [적용] 비활성화", "진행", ["입력란 빈 값"], "[적용] 버튼이 비활성화", "R4"),
  R("REQ-010", "쿠폰 삭제", "[삭제]로 해제, 금액 원복", "진행", ["쿠폰 적용 완료 상태"], "할인 0원, 결제 금액이 적용 전으로 돌아간다", "R2"),
  R("REQ-011", "쿠폰 교체 흐름", "다른 쿠폰으로 교체 시 처리", "보류", ["Q-02 답변 대기"], "PM 답변 후 정의", "R2"),
  R("REQ-012", "가입 쿠폰 앱 푸시", "신규 가입 시 앱 푸시로 코드 발송", "제외", ["마케팅 과제"], "본 과제 범위 아님", "R4"),
  R("REQ-013", "쿠폰 미사용 결제 금액", "쿠폰이 없을 때 기존 결제 금액 계산이 바뀌지 않음", "회귀", ["쿠폰 미적용"], "상품 금액 + 배송비 그대로", "R2"),
];

const M = (reqId: string, axis: MatrixRow["axis"], planned: number, note: string): MatrixRow => ({ reqId, axis, platform: "Web", planned, note });

export const SAMPLE_MATRIX: MatrixRow[] = [
  M("REQ-001", "UI", 1, "입력란·버튼 노출"),
  M("REQ-002", "정상", 1, "소문자 입력"),
  M("REQ-003", "정상", 1, "일반 구간 10%"),
  M("REQ-003", "경계값", 3, "최대 할인 도달(50,000) / 초과(80,000) / 절사(23,456)"),
  M("REQ-004", "경계값", 3, "19,999 / 20,000 / 20,001"),
  M("REQ-005", "예외", 1, "만료 코드"),
  M("REQ-006", "예외", 1, "미존재 코드"),
  M("REQ-007", "정상", 1, "적용 후 입력란 비활성"),
  M("REQ-008", "정상", 2, "배송비 부과 / 무료배송"),
  M("REQ-008", "경계값", 1, "할인으로 30,000원 미만이 되는 구간 (DLV-01)"),
  M("REQ-009", "UI", 1, "빈 값 비활성"),
  M("REQ-010", "정상", 1, "삭제 후 원복"),
  M("REQ-013", "회귀", 1, "쿠폰 미적용 무료배송 경계"),
];

export const SAMPLE_BUDGET: Budget[] = [
  { platform: "Web", estimated: 18, cap: 24, rationale: "진행 REQ 10개 × 평균 1.6축. R1(금액 계산) 3개에 경계값 TC를 집중 배정하고, UI 상태 조합은 2건으로 제한." },
];

// ── TC 정의 ─────────────────────────────────────────────────
const go = (amount: number): Action => ({ type: "goto", target: `/demo-shop?amount=${amount}` });
const apply = (code: string): Action[] => [
  { type: "fill", target: "coupon-input", value: code },
  { type: "click", target: "coupon-apply" },
];
const see = (target: string, value: string): Action => ({ type: "expectText", target, value });

type TcSeed = Pick<TestCase, "reqId" | "depth2" | "depth3" | "type" | "priority" | "risk" | "precondition" | "testData" | "steps" | "expected"> & { actions: Action[]; note?: string };

const seeds: TcSeed[] = [
  {
    reqId: "REQ-001", depth2: "쿠폰 입력", depth3: "영역 노출", type: "UI", priority: "Medium", risk: "R4",
    precondition: "장바구니에 25,000원 상품이 담겨 있다", testData: "상품 금액 25,000원",
    steps: "1. 장바구니 화면에 진입한다\n2. 주문 금액 영역 하단을 확인한다",
    expected: "쿠폰 코드 입력란과 [적용] 버튼이 노출된다",
    actions: [go(25000), { type: "expectVisible", target: "coupon-input" }, { type: "expectVisible", target: "coupon-apply" }],
  },
  {
    reqId: "REQ-009", depth2: "쿠폰 입력", depth3: "빈 값 비활성", type: "UI", priority: "Low", risk: "R4",
    precondition: "장바구니에 25,000원 상품이 담겨 있다", testData: "쿠폰 코드: (빈 값)",
    steps: "1. 장바구니 화면에 진입한다\n2. 쿠폰 입력란을 비워 둔다",
    expected: "[적용] 버튼이 비활성화되어 누를 수 없다",
    actions: [go(25000), { type: "expectDisabled", target: "coupon-apply" }],
  },
  {
    reqId: "REQ-002", depth2: "쿠폰 적용", depth3: "대소문자 무시", type: "기능", priority: "Medium", risk: "R3",
    precondition: "장바구니에 25,000원 상품이 담겨 있다", testData: "쿠폰 코드: welcome10 (소문자)",
    steps: "1. 쿠폰 입력란에 'welcome10'을 입력한다\n2. [적용]을 누른다",
    expected: "'쿠폰이 적용되었습니다.' 문구가 노출되고 쿠폰 할인 2,500원이 표시된다",
    actions: [go(25000), ...apply("welcome10"), see("coupon-message", "쿠폰이 적용되었습니다."), see("discount", "2,500원")],
  },
  {
    reqId: "REQ-003", depth2: "할인 계산", depth3: "정률 10%", type: "기능", priority: "High", risk: "R1",
    precondition: "장바구니에 25,000원 상품이 담겨 있다", testData: "상품 25,000원 / WELCOME10",
    steps: "1. 쿠폰 입력란에 'WELCOME10'을 입력한다\n2. [적용]을 누른다",
    expected: "쿠폰 할인 금액이 2,500원으로 표시된다",
    actions: [go(25000), ...apply("WELCOME10"), see("discount", "2,500원")],
  },
  {
    reqId: "REQ-003", depth2: "할인 계산", depth3: "최대 할인 도달", type: "경계값", priority: "High", risk: "R1",
    precondition: "장바구니에 50,000원 상품이 담겨 있다", testData: "상품 50,000원 / WELCOME10 (10% = 5,000원)",
    steps: "1. 쿠폰 입력란에 'WELCOME10'을 입력한다\n2. [적용]을 누른다",
    expected: "쿠폰 할인 금액이 5,000원으로 표시된다",
    actions: [go(50000), ...apply("WELCOME10"), see("discount", "5,000원")],
  },
  {
    reqId: "REQ-003", depth2: "할인 계산", depth3: "최대 할인 초과", type: "경계값", priority: "High", risk: "R1",
    precondition: "장바구니에 80,000원 상품이 담겨 있다", testData: "상품 80,000원 / WELCOME10 (10% = 8,000원)",
    steps: "1. 쿠폰 입력란에 'WELCOME10'을 입력한다\n2. [적용]을 누른다",
    expected: "쿠폰 할인 금액이 8,000원이 아닌 최대 5,000원으로 표시된다",
    actions: [go(80000), ...apply("WELCOME10"), see("discount", "5,000원")],
  },
  {
    reqId: "REQ-003", depth2: "할인 계산", depth3: "원 단위 절사", type: "경계값", priority: "Medium", risk: "R1",
    precondition: "장바구니에 23,456원 상품이 담겨 있다", testData: "상품 23,456원 / WELCOME10 (10% = 2,345.6원)",
    steps: "1. 쿠폰 입력란에 'WELCOME10'을 입력한다\n2. [적용]을 누른다",
    expected: "쿠폰 할인 금액이 2,345원(원 단위 미만 내림)으로 표시된다",
    actions: [go(23456), ...apply("WELCOME10"), see("discount", "2,345원")], note: "정책 CPN-01",
  },
  {
    reqId: "REQ-004", depth2: "적용 조건", depth3: "최소 금액 미만", type: "경계값", priority: "High", risk: "R1",
    precondition: "장바구니에 19,999원 상품이 담겨 있다", testData: "상품 19,999원 / WELCOME10",
    steps: "1. 쿠폰 입력란에 'WELCOME10'을 입력한다\n2. [적용]을 누른다",
    expected: "'최소 주문금액 20,000원 이상부터 사용 가능합니다.' 문구가 노출되고 할인 0원이 유지된다",
    actions: [go(19999), ...apply("WELCOME10"), see("coupon-message", "최소 주문금액 20,000원 이상부터 사용 가능합니다."), see("discount", "0원")],
  },
  {
    reqId: "REQ-004", depth2: "적용 조건", depth3: "최소 금액 정확히 일치", type: "경계값", priority: "High", risk: "R1",
    precondition: "장바구니에 20,000원 상품이 담겨 있다", testData: "상품 20,000원 / WELCOME10",
    steps: "1. 쿠폰 입력란에 'WELCOME10'을 입력한다\n2. [적용]을 누른다",
    expected: "'쿠폰이 적용되었습니다.' 문구가 노출되고 쿠폰 할인 2,000원이 표시된다",
    actions: [go(20000), ...apply("WELCOME10"), see("coupon-message", "쿠폰이 적용되었습니다."), see("discount", "2,000원")],
  },
  {
    reqId: "REQ-004", depth2: "적용 조건", depth3: "최소 금액 초과", type: "경계값", priority: "Medium", risk: "R1",
    precondition: "장바구니에 20,001원 상품이 담겨 있다", testData: "상품 20,001원 / WELCOME10",
    steps: "1. 쿠폰 입력란에 'WELCOME10'을 입력한다\n2. [적용]을 누른다",
    expected: "쿠폰 할인 2,000원(2,000.1원 내림)이 표시된다",
    actions: [go(20001), ...apply("WELCOME10"), see("discount", "2,000원")],
  },
  {
    reqId: "REQ-005", depth2: "오류 처리", depth3: "만료 쿠폰", type: "예외", priority: "Medium", risk: "R3",
    precondition: "장바구니에 25,000원 상품이 담겨 있다", testData: "쿠폰 코드: EXPIRED5",
    steps: "1. 쿠폰 입력란에 'EXPIRED5'를 입력한다\n2. [적용]을 누른다",
    expected: "'만료된 쿠폰입니다.' 문구가 노출되고 할인 0원이 유지된다",
    actions: [go(25000), ...apply("EXPIRED5"), see("coupon-message", "만료된 쿠폰입니다."), see("discount", "0원")],
  },
  {
    reqId: "REQ-006", depth2: "오류 처리", depth3: "미존재 코드", type: "예외", priority: "Medium", risk: "R3",
    precondition: "장바구니에 25,000원 상품이 담겨 있다", testData: "쿠폰 코드: NOPE123",
    steps: "1. 쿠폰 입력란에 'NOPE123'을 입력한다\n2. [적용]을 누른다",
    expected: "'유효하지 않은 쿠폰 코드입니다.' 문구가 노출된다",
    actions: [go(25000), ...apply("NOPE123"), see("coupon-message", "유효하지 않은 쿠폰 코드입니다.")],
  },
  {
    reqId: "REQ-007", depth2: "쿠폰 적용", depth3: "주문당 1장", type: "기능", priority: "Medium", risk: "R2",
    precondition: "장바구니에 25,000원 상품, WELCOME10 적용 완료", testData: "WELCOME10",
    steps: "1. 'WELCOME10'을 적용한다\n2. 쿠폰 입력란 상태를 확인한다",
    expected: "쿠폰 입력란이 비활성화되어 추가 코드를 입력할 수 없다",
    actions: [go(25000), ...apply("WELCOME10"), { type: "expectDisabled", target: "coupon-input" }],
    note: "교체 흐름은 Q-02 답변 후 REQ-011로 추가",
  },
  {
    reqId: "REQ-008", depth2: "결제 금액", depth3: "배송비 부과", type: "기능", priority: "High", risk: "R1",
    precondition: "장바구니에 25,000원 상품이 담겨 있다", testData: "상품 25,000원 / WELCOME10 → 할인 후 22,500원",
    steps: "1. 'WELCOME10'을 적용한다\n2. 배송비와 결제 예정 금액을 확인한다",
    expected: "배송비 3,000원, 결제 예정 금액 25,500원이 표시된다",
    actions: [go(25000), ...apply("WELCOME10"), see("shipping", "3,000원"), see("total", "25,500원")],
  },
  {
    reqId: "REQ-008", depth2: "결제 금액", depth3: "무료배송", type: "기능", priority: "High", risk: "R1",
    precondition: "장바구니에 40,000원 상품이 담겨 있다", testData: "상품 40,000원 / WELCOME10 → 할인 후 36,000원",
    steps: "1. 'WELCOME10'을 적용한다\n2. 배송비와 결제 예정 금액을 확인한다",
    expected: "배송비 0원(무료배송), 결제 예정 금액 36,000원이 표시된다",
    actions: [go(40000), ...apply("WELCOME10"), see("shipping", "0원"), see("total", "36,000원")],
  },
  {
    reqId: "REQ-008", depth2: "결제 금액", depth3: "할인 후 무료배송 기준 미달", type: "경계값", priority: "High", risk: "R1",
    precondition: "장바구니에 32,000원 상품이 담겨 있다", testData: "상품 32,000원 / WELCOME10 → 할인 3,200원, 할인 후 28,800원",
    steps: "1. 'WELCOME10'을 적용한다\n2. 배송비와 결제 예정 금액을 확인한다",
    expected: "할인 후 금액이 30,000원 미만이므로 배송비 3,000원, 결제 예정 금액 31,800원이 표시된다",
    actions: [go(32000), ...apply("WELCOME10"), see("discount", "3,200원"), see("shipping", "3,000원"), see("total", "31,800원")],
    note: "정책 DLV-01 (Q-01)",
  },
  {
    reqId: "REQ-010", depth2: "쿠폰 해제", depth3: "삭제 후 원복", type: "기능", priority: "Medium", risk: "R2",
    precondition: "장바구니에 25,000원 상품, WELCOME10 적용 완료", testData: "WELCOME10",
    steps: "1. 'WELCOME10'을 적용한다\n2. [삭제]를 누른다",
    expected: "쿠폰 할인 0원, 결제 예정 금액 28,000원으로 돌아가고 입력란이 다시 활성화된다",
    actions: [go(25000), ...apply("WELCOME10"), { type: "click", target: "coupon-remove" }, see("discount", "0원"), see("total", "28,000원"), { type: "expectHidden", target: "applied-coupon" }],
  },
  {
    reqId: "REQ-013", depth2: "결제 금액", depth3: "쿠폰 미적용 회귀", type: "회귀", priority: "Medium", risk: "R2",
    precondition: "장바구니에 30,000원 상품이 담겨 있다", testData: "상품 30,000원 / 쿠폰 없음",
    steps: "1. 쿠폰을 적용하지 않고 결제 금액 영역을 확인한다",
    expected: "배송비 0원, 결제 예정 금액 30,000원이 표시된다",
    actions: [go(30000), see("shipping", "0원"), see("total", "30,000원")],
  },
];

export function sampleTestCases(): TestCase[] {
  return seeds.map((s, i) => ({
    id: `TC-${String(i + 1).padStart(3, "0")}`,
    platform: "Web",
    depth1: "장바구니",
    automatable: true,
    status: "draft",
    note: s.note ?? "",
    origin: "ai",
    ...s,
  }));
}
