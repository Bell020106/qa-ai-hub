import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "QA AI Hub",
  description: "기획서에서 결함까지 — AI가 쓰고 QA가 판정하는 테스트 플랫폼",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
