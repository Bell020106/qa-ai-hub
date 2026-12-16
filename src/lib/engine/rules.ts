import type { Analysis, Budget, MatrixRow, Platform, Question, Requirement, TestCase } from "../types";

// ─────────────────────────────────────────────────────────────
// 규칙 엔진 (API 키 없이 임의의 기획서에 동작)
// 문장 패턴으로 요구사항을 뽑고, 모호한 표현·경계값·예외 누락을 찾아 문의표를 만든다.
// LLM만큼 똑똑하지는 않지만 '항상 같은 결과'를 내는 기준선 역할을 한다.
// ─────────────────────────────────────────────────────────────

const VAGUE = ["적절히", "적절한", "적당히", "추후", "TBD", "미정", "필요시", "필요 시", "등", "빠르게", "일부", "협의", "검토 예정", "가능하면", "기타"];
const BOUNDARY = /(\d[\d,]*)\s*(원|개|자|회|일|초|분|%|건|명)?\s*(이상|이하|초과|미만|까지|부터|최대|최소)/;
const ERROR_WORDS = /(실패|오류|에러|불가|만료|잘못|예외|유효하지|없는|미달)/;
const MONEY = /(결제|금액|할인|가격|포인트|환불|정산|쿠폰|배송비)/;
const AUTH = /(권한|로그인|인증|개인정보|비밀번호|관리자)/;
const UI_ONLY = /(노출|표시|문구|버튼|화면|레이아웃|색상|아이콘)/;
const OUT_OF_SCOPE = /(별도 진행|별도 과제|범위 외|제외|차기|추후 진행)/;

function splitRequirements(spec: string): string[] {
  const lines = spec.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: string[] = [];
  for (const l of lines) {
    if (l.startsWith("#")) continue;
    const m = l.match(/^(?:\d+[.)]|[-*•]|\[[^\]]+\])\s*(.+)$/);
    const body = (m ? m[1] : l).trim();
    const looksLikeReq = m || /(한다|된다|있다|없다|제공|노출|가능|불가|해야)/.test(body);
    if (looksLikeReq && body.length >= 8) out.push(body);
  }
  return out;
}

function titleOf(text: string) {
  const t = text.replace(/[".]/g, "").split(/[,，.]| 하며| 이며/)[0];
  return t.length > 28 ? t.slice(0, 28) + "…" : t;
}

export function rulesAnalyze(spec: string, policy: string): Omit<Analysis, "createdAt"> {
  const reqs = splitRequirements(spec);
  const questions: Question[] = [];
  const push = (q: Omit<Question, "id" | "status">) =>
    questions.push({ ...q, id: `Q-${String(questions.length + 1).padStart(2, "0")}`, status: "open" });

  reqs.forEach((r, i) => {
    const ref = `REQ-${String(i + 1).padStart(3, "0")}`;
    const vague = VAGUE.filter((w) => r.includes(w));
    if (vague.some((w) => ["추후", "TBD", "미정", "협의", "검토 예정"].includes(w))) {
      push({ priority: "P0", category: "정의 누락", reqRef: ref, question: `"${titleOf(r)}"의 미정 부분을 정의해 주세요.`, reason: `'${vague.join("', '")}' 표현이 있어 기대 결과를 확정할 수 없습니다.` });
    } else if (vague.length) {
      push({ priority: "P1", category: "모호한 표현", reqRef: ref, question: `"${titleOf(r)}"에서 '${vague[0]}'의 구체 기준은 무엇인가요?`, reason: "검증 가능한 기준(수치·조건·문구)이 없으면 PASS/FAIL을 판정할 수 없습니다." });
    }
    const b = r.match(BOUNDARY);
    if (b) {
      push({ priority: MONEY.test(r) ? "P0" : "P1", category: "경계값", reqRef: ref, question: `"${b[0]}" 경계에서 정확히 같은 값일 때 포함 여부와, 경계를 벗어날 때의 동작·문구를 확인해 주세요.`, reason: "경계값(같음/±1)은 결함이 가장 많이 나는 구간입니다." });
    }
    if (/(입력|선택|업로드|적용|등록)/.test(r) && !ERROR_WORDS.test(r)) {
      push({ priority: "P2", category: "예외 처리", reqRef: ref, question: `"${titleOf(r)}" 실패 시(잘못된 값, 네트워크 오류 등) 보여 줄 동작과 문구는 무엇인가요?`, reason: "정상 흐름만 정의되어 있습니다." });
    }
  });

  if (!ERROR_WORDS.test(spec)) {
    push({ priority: "P0", category: "예외 처리", question: "기획서 전체에 실패·오류 상황 정의가 없습니다. 주요 예외 케이스와 안내 문구를 정의해 주세요.", reason: "예외 정의가 없으면 TC가 해피패스로 편중됩니다." });
  }

  // 정책서에는 있는데 기획서에는 없는 핵심어 → 정책 갭
  const policyLines = policy.split(/\r?\n/).map((l) => l.replace(/^[-*\s]+/, "").trim()).filter((l) => l.length > 6 && !l.startsWith("#"));
  const policyGaps: string[] = [];
  for (const line of policyLines) {
    const keys = (line.match(/[가-힣A-Za-z]{2,}/g) ?? []).filter((k) => k.length >= 2);
    const hit = keys.filter((k) => spec.includes(k)).length;
    if (keys.length && hit / keys.length < 0.5) policyGaps.push(`기획서에 반영되지 않은 정책: ${line}`);
  }
  policyGaps.slice(0, 3).forEach((g) =>
    push({ priority: "P1", category: "정책 갭", question: `${g.replace("기획서에 반영되지 않은 정책: ", "")} — 이 정책이 본 기능에도 적용되나요?`, reason: "도메인 정책과 기획서 대조 결과 누락 가능성이 있습니다." }),
  );

  const order = { P0: 0, P1: 1, P2: 2 };
  questions.sort((a, b) => order[a.priority] - order[b.priority]);
  questions.forEach((q, i) => (q.id = `Q-${String(i + 1).padStart(2, "0")}`));

  return {
    engine: "rules",
    summary: `기획서에서 요구사항 후보 ${reqs.length}개를 추출했습니다. 금액·권한 관련 ${reqs.filter((r) => MONEY.test(r) || AUTH.test(r)).length}개는 고위험으로 분류됩니다. (규칙 엔진 결과 — Claude 엔진을 쓰면 문맥을 이해한 분석이 나옵니다)`,
    keyRequirements: reqs.slice(0, 8).map(titleOf),
    policyGaps,
    questions,
  };
}

function riskOf(text: string): Requirement["risk"] {
  if (MONEY.test(text) || AUTH.test(text)) return "R1";
  if (BOUNDARY.test(text) || /(필수|제한|1장|1회|중복)/.test(text)) return "R2";
  if (UI_ONLY.test(text) && !/(입력|적용|저장|삭제|등록)/.test(text)) return "R4";
  return "R3";
}

export function rulesDesign(spec: string, platforms: Platform[]) {
  const reqs: Requirement[] = splitRequirements(spec).map((text, i) => {
    const b = text.match(BOUNDARY);
    const quoted = text.match(/"([^"]+)"/);
    return {
      id: `REQ-${String(i + 1).padStart(3, "0")}`,
      title: titleOf(text),
      description: text,
      scope: OUT_OF_SCOPE.test(text) ? "제외" : /(추후|미정|TBD)/.test(text) ? "보류" : "진행",
      conditions: b ? [`${b[0]} 경계 (같음 / 직전 / 직후)`] : ["기본 조건"],
      expected: quoted ? `"${quoted[1]}" 문구가 노출된다` : text.replace(/한다\.?$/, "된다").replace(/\.$/, ""),
      risk: riskOf(text),
    };
  });

  const matrix: MatrixRow[] = [];
  for (const r of reqs) {
    if (r.scope !== "진행" && r.scope !== "회귀") continue;
    for (const platform of platforms) {
      const isUi = r.risk === "R4";
      matrix.push({ reqId: r.id, axis: isUi ? "UI" : "정상", platform, planned: 1, note: isUi ? "노출·문구" : "기본 흐름" });
      if (BOUNDARY.test(r.description)) matrix.push({ reqId: r.id, axis: "경계값", platform, planned: 3, note: "같음 / 직전 / 직후" });
      if (ERROR_WORDS.test(r.description) || r.risk === "R1" || /(입력|적용|등록)/.test(r.description))
        matrix.push({ reqId: r.id, axis: "예외", platform, planned: 1, note: "실패·잘못된 입력" });
    }
  }
  const budget: Budget[] = platforms.map((p) => {
    const est = matrix.filter((m) => m.platform === p).reduce((s, m) => s + m.planned, 0);
    return { platform: p, estimated: est, cap: Math.ceil(est * 1.3) + 2, rationale: `진행 REQ ${reqs.filter((r) => r.scope === "진행").length}개 × 축(정상/경계값/예외). 경계값은 3점(같음·직전·직후) 기준.` };
  });
  return { requirements: reqs, matrix, budget };
}

export function rulesTcs(reqs: Requirement[], matrix: MatrixRow[], startNo = 1): TestCase[] {
  const out: TestCase[] = [];
  let n = startNo;
  for (const m of matrix) {
    const r = reqs.find((x) => x.id === m.reqId);
    if (!r) continue;
    const b = r.description.match(BOUNDARY);
    const variants =
      m.axis === "경계값" && b
        ? [`경계값과 같은 값(${b[1]}${b[2] ?? ""})`, `경계 직전 값`, `경계 직후 값`]
        : Array.from({ length: m.planned }, (_, i) => (m.planned > 1 ? `${m.axis} ${i + 1}` : m.axis));
    for (const v of variants) {
      const type: TestCase["type"] = m.axis === "정상" ? "기능" : m.axis === "UI" ? "UI" : m.axis === "회귀" ? "회귀" : m.axis;
      out.push({
        id: `TC-${String(n++).padStart(3, "0")}`,
        reqId: r.id,
        platform: m.platform,
        depth1: "기능",
        depth2: r.title,
        depth3: v,
        type,
        priority: r.risk === "R1" ? "High" : r.risk === "R4" ? "Low" : "Medium",
        risk: r.risk,
        precondition: r.conditions[0] ?? "기본 조건",
        testData: m.axis === "예외" ? "잘못된 값 / 빈 값" : m.axis === "경계값" ? v : "유효한 값",
        steps:
          m.axis === "예외"
            ? `1. ${r.title} 화면에 진입한다\n2. 잘못된 값 또는 빈 값으로 시도한다`
            : `1. ${r.title} 화면에 진입한다\n2. ${v} 조건으로 수행한다`,
        expected: m.axis === "예외" ? `${r.title} 처리가 되지 않고 실패 안내 문구가 노출된다` : r.expected,
        automatable: false,
        status: "draft",
        note: "규칙 엔진 초안 — 화면 요소 정보가 없어 실행 시 AI 에이전트 모드가 필요",
        actions: [],
        origin: "ai",
      });
    }
  }
  return out;
}
