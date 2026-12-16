"use client";

import { useState } from "react";

// ─────────────────────────────────────────────────────────────
// 데모 쇼핑몰 장바구니 — 시연용 테스트 대상
// ⚠ 의도적으로 심어 둔 결함 2개 (QA AI Hub가 찾아내야 함)
//   BUG-1: 최소 주문금액 비교에 '>'를 써서 정확히 20,000원일 때 쿠폰이 거부됨 (기획: 이상)
//   BUG-2: 무료배송 판단을 할인 '전' 금액으로 함 (정책 DLV-01: 할인 '후' 기준)
// ─────────────────────────────────────────────────────────────

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const COUPONS: Record<string, { rate: number; max: number; min: number; expired?: boolean }> = {
  WELCOME10: { rate: 0.1, max: 5000, min: 20000 },
  EXPIRED5: { rate: 0.05, max: 3000, min: 10000, expired: true },
};

export default function DemoCart({ initialAmount }: { initialAmount: number }) {
  const subtotal = initialAmount;
  const [code, setCode] = useState("");
  const [applied, setApplied] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  const coupon = applied ? COUPONS[applied] : null;
  const discount = coupon ? Math.min(Math.floor(subtotal * coupon.rate), coupon.max) : 0;
  const shipping = subtotal >= 30000 ? 0 : 3000; // BUG-2: (subtotal - discount) 이어야 함
  const total = subtotal - discount + shipping;

  function apply() {
    const key = code.trim().toUpperCase();
    const c = COUPONS[key];
    if (!c) return setMessage({ text: "유효하지 않은 쿠폰 코드입니다.", ok: false });
    if (c.expired) return setMessage({ text: "만료된 쿠폰입니다.", ok: false });
    if (!(subtotal > c.min)) // BUG-1: '>=' 이어야 함
      return setMessage({ text: `최소 주문금액 ${won(c.min)} 이상부터 사용 가능합니다.`, ok: false });
    setApplied(key);
    setMessage({ text: "쿠폰이 적용되었습니다.", ok: true });
  }

  function remove() {
    setApplied(null);
    setCode("");
    setMessage(null);
  }

  return (
    <div className="shop">
      <header className="shop-head">
        <span className="shop-logo">🧺 데모마켓</span>
        <span className="shop-badge">QA 시연용 테스트 대상</span>
      </header>
      <main className="shop-main">
        <h1>장바구니</h1>
        <section className="shop-card">
          <div className="shop-item">
            <div className="shop-thumb">🥗</div>
            <div>
              <div className="shop-name">테스트 상품 (데이터 시드)</div>
              <div className="shop-sub">수량 1개</div>
            </div>
            <div className="shop-price">{won(subtotal)}</div>
          </div>
        </section>

        <section className="shop-card">
          <h2>쿠폰</h2>
          {applied ? (
            <div className="shop-applied" data-testid="applied-coupon">
              <span>🎟 {applied} 적용 중</span>
              <button data-testid="coupon-remove" onClick={remove}>삭제</button>
            </div>
          ) : null}
          <div className="shop-coupon">
            <input
              data-testid="coupon-input"
              placeholder="쿠폰 코드를 입력하세요"
              value={code}
              disabled={!!applied}
              onChange={(e) => setCode(e.target.value)}
            />
            <button data-testid="coupon-apply" disabled={!code.trim() || !!applied} onClick={apply}>
              적용
            </button>
          </div>
          <p data-testid="coupon-message" className={message ? (message.ok ? "ok" : "err") : ""}>
            {message?.text ?? ""}
          </p>
          <p className="shop-hint">시연용 코드: WELCOME10 · EXPIRED5</p>
        </section>

        <section className="shop-card shop-sum">
          <div><span>상품 금액</span><b data-testid="subtotal">{won(subtotal)}</b></div>
          <div><span>쿠폰 할인</span><b data-testid="discount">{won(discount)}</b></div>
          <div><span>배송비</span><b data-testid="shipping">{won(shipping)}</b></div>
          <div className="shop-total"><span>결제 예정 금액</span><b data-testid="total">{won(total)}</b></div>
        </section>
      </main>
    </div>
  );
}
