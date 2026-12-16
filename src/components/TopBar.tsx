import Link from "next/link";
import type { ReactNode } from "react";

export default function TopBar({ children }: { children?: ReactNode }) {
  return (
    <div className="topbar">
      <div className="topbar-in">
        <Link href="/" className="brand">
          <span className="brand-mark">QA</span> QA AI Hub
        </Link>
        <span className="muted small">기획서 → 문의표 → 설계 → TC → 실행 → 결함</span>
        <span className="spacer" />
        {children}
        <Link className="btn sm" href="/demo-shop" target="_blank">데모 쇼핑몰 ↗</Link>
      </div>
    </div>
  );
}
