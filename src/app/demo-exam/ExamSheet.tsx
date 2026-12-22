"use client";

import { useState } from "react";

// ─────────────────────────────────────────────────────────────
// 데모 시험장 수료 시험 — 시연용 테스트 대상 (data-testid 없음)
// ⚠ 의도적으로 심어 둔 결함 2개 (QA AI Hub가 찾아내야 함)
//   BUG-1: 최종 점수로 최고점이 아니라 마지막 점수를 보여 줌 (정책 EXM-01)
//   BUG-2: 출석률 비교에 '>'를 써서 정확히 80%면 수료할 수 없음 (정책 CRT-01)
// ─────────────────────────────────────────────────────────────

const QUESTIONS = [
  { q: "경계값 분석은 기준값과 그 앞뒤 값을 함께 시험한다.", a: "O" },
  { q: "테스트를 모두 통과하면 결함이 없다고 증명된다.", a: "X" },
  { q: "회귀 테스트는 바뀐 코드가 기존 기능을 망가뜨리지 않았는지 확인한다.", a: "O" },
  { q: "기대 결과는 실행한 뒤에 정하는 것이 좋다.", a: "X" },
  { q: "결함 리포트에는 재현 절차가 필요하다.", a: "O" },
];
const MAX = 3;
const EMPTY = QUESTIONS.map(() => "");

export default function ExamSheet({ attendance }: { attendance: number }) {
  const [answers, setAnswers] = useState<string[]>(EMPTY);
  const [scores, setScores] = useState<number[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [issued, setIssued] = useState(false);

  const last = scores[scores.length - 1];
  const final = last; // BUG-1: Math.max(...scores) 이어야 함
  const passed = scores.some((s) => s >= 60);
  const attended = attendance > 80; // BUG-2: '>=' 이어야 함
  const message = issued
    ? "수료증이 발급되었습니다."
    : passed && !attended
      ? "출석률 80% 이상이어야 수료할 수 있습니다."
      : submitted && !passed && scores.length >= MAX
        ? "응시 횟수를 모두 사용했습니다."
        : "";

  function submit() {
    setScores([...scores, QUESTIONS.filter((x, i) => x.a === answers[i]).length * 20]);
    setSubmitted(true);
  }

  return (
    <div className="shop demo-exam">
      <header className="shop-head">
        <span className="shop-logo">🎓 데모아카데미</span>
        <span className="shop-badge">QA 시연용 테스트 대상 · 출석률 {attendance}%</span>
      </header>
      <main className="shop-main">
        <h1>수료 시험</h1>
        <section className="shop-card demo-form">
          <h2>시험지</h2>
          {QUESTIONS.map((x, i) => (
            <div className="demo-q" key={i}>
              <label htmlFor={`q${i + 1}`}>{i + 1}번 문제</label>
              <span>{x.q}</span>
              <select id={`q${i + 1}`} disabled={submitted} value={answers[i]} onChange={(e) => setAnswers(answers.map((a, j) => (j === i ? e.target.value : a)))}>
                <option value="">선택</option><option>O</option><option>X</option>
              </select>
            </div>
          ))}
          <button className="demo-btn" disabled={submitted || answers.some((a) => !a)} onClick={submit}>제출</button>
        </section>
        <section className="shop-card shop-sum">
          <h2>결과</h2>
          <div><span>이번 점수</span><b id="last-score">{scores.length ? `${last}점` : "-"}</b></div>
          <div><span>최종 점수</span><b id="final-score">{scores.length ? `${final}점` : "-"}</b></div>
          <div><span>판정</span><b id="result">{scores.length ? (passed ? "합격" : "불합격") : "-"}</b></div>
          <div><span>남은 응시 횟수</span><b id="remaining">{MAX - scores.length}회</b></div>
          <p role="status" className={issued ? "ok" : "err"}>{message}</p>
          <div className="demo-actions">
            {submitted && !passed && <button className="demo-btn" disabled={scores.length >= MAX} onClick={() => { setAnswers(EMPTY); setSubmitted(false); }}>다시 응시</button>}
            <button className="demo-btn" disabled={!passed || !attended || issued} onClick={() => setIssued(true)}>수료증 발급</button>
          </div>
        </section>
      </main>
    </div>
  );
}
