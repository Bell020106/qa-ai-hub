import Link from "next/link";
import type { ReactNode } from "react";

export default function TopBar({ children }: { children?: ReactNode }) {
  return (
    <div className="topbar">
      <a className="skip" href="#stage">본문으로 건너뛰기</a>
      <div className="topbar-in">
        <Link href="/" className="brand">
          <span className="brand-mark">QA</span> QA AI Hub
        </Link>
        <span className="muted small flow">기획서 → 문의표 → 설계 → TC → 실행 → 결함</span>
        <span className="spacer" />
        {children}
      </div>
    </div>
  );
}
