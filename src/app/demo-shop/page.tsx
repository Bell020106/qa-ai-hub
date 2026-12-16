import DemoCart from "./DemoCart";

export const metadata = { title: "데모 쇼핑몰 — 장바구니" };

// 테스트 대상 앱 (시연용). ?amount=25000 처럼 테스트 데이터를 URL로 시드한다.
export default async function Page({ searchParams }: { searchParams: Promise<{ amount?: string }> }) {
  const { amount } = await searchParams;
  const n = Math.max(0, Math.floor(Number(amount) || 25000));
  return <DemoCart initialAmount={n} />;
}
