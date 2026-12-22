"use client";

import { useState } from "react";

// ─────────────────────────────────────────────────────────────
// 데모 병원 진료 예약 — 시연용 테스트 대상 (data-testid 없음)
// ⚠ 의도적으로 심어 둔 결함 2개 (QA AI Hub가 찾아내야 함)
//   BUG-1: 만 나이를 연도 차이로만 계산해 생일 전 환자를 한 살 많게 봄 (정책 PAT-01)
//   BUG-2: 두 글자 이름은 마스킹하지 않음 (정책 PAT-02)
// ─────────────────────────────────────────────────────────────

const DAY = 86400000;
const DEPTS = ["내과", "소아청소년과", "정형외과"];

const ageOf = (birth: string, today: string) => Number(today.slice(0, 4)) - Number(birth.slice(0, 4)); // BUG-1: 생일이 안 지났으면 1을 빼야 함
const mask = (name: string) => (name.length < 3 ? name : name[0] + "*".repeat(name.length - 2) + name[name.length - 1]); // BUG-2: 두 글자는 '김*'

type Booking = { name: string; dept: string; date: string };

export default function ClinicForm({ today }: { today: string }) {
  const [f, setF] = useState({ name: "", birth: "", dept: DEPTS[0], date: "", guardian: "" });
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const ready = f.name.trim() && f.birth && f.date;

  function submit() {
    const err = (text: string) => setMessage({ text, ok: false });
    const days = (Date.parse(f.date) - Date.parse(today)) / DAY;
    const name = f.name.trim();
    if (days < 0) return err("지난 날짜는 예약할 수 없습니다.");
    if (days > 30) return err("예약은 30일 이내만 가능합니다.");
    if (new Date(f.date).getUTCDay() === 0) return err("일요일은 휴진입니다.");
    if (ageOf(f.birth, today) < 14 && !f.guardian.trim()) return err("만 14세 미만은 보호자 연락처가 필요합니다.");
    if (bookings.some((b) => b.name === name && b.date === f.date && b.dept === f.dept)) return err("이미 같은 날 같은 진료과 예약이 있습니다.");
    setBookings([{ name, dept: f.dept, date: f.date }, ...bookings]);
    setMessage({ text: "예약이 완료되었습니다.", ok: true });
  }

  return (
    <div className="shop demo-clinic">
      <header className="shop-head">
        <span className="shop-logo">🏥 데모병원</span>
        <span className="shop-badge">QA 시연용 테스트 대상 · 오늘 {today}</span>
      </header>
      <main className="shop-main">
        <h1>진료 예약</h1>
        <section className="shop-card demo-form">
          <h2>예약 신청서</h2>
          <label htmlFor="name">환자 이름</label>
          <input type="text" id="name" value={f.name} onChange={set("name")} />
          <label htmlFor="birth">생년월일</label>
          <input id="birth" type="date" value={f.birth} onChange={set("birth")} />
          <label htmlFor="dept">진료과</label>
          <select id="dept" value={f.dept} onChange={set("dept")}>{DEPTS.map((d) => <option key={d}>{d}</option>)}</select>
          <label htmlFor="date">진료 희망일</label>
          <input id="date" type="date" value={f.date} onChange={set("date")} />
          <label htmlFor="guardian">보호자 연락처</label>
          <input type="text" id="guardian" placeholder="만 14세 미만은 필수" value={f.guardian} onChange={set("guardian")} />
          <button className="demo-btn" disabled={!ready} onClick={submit}>예약 신청</button>
          <p role="status" className={message ? (message.ok ? "ok" : "err") : ""}>{message?.text ?? ""}</p>
        </section>
        <section className="shop-card">
          <h2>예약 내역</h2>
          {bookings.length === 0 && <p className="shop-hint">예약이 없습니다.</p>}
          {bookings.map((b, i) => (
            <div className="shop-applied" key={`${b.date}-${b.dept}-${b.name}`}>
              <span><b id={i === 0 ? "booking-patient" : undefined}>{mask(b.name)}</b> <span id={i === 0 ? "booking-visit" : undefined}>{b.dept} · {b.date}</span></span>
              <button onClick={() => { setBookings(bookings.filter((x) => x !== b)); setMessage({ text: "예약이 취소되었습니다.", ok: true }); }}>예약 취소</button>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
