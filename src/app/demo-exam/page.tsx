import ExamSheet from "./ExamSheet";

export const metadata = { title: "데모 시험장 — 수료 시험" };

// 테스트 대상 앱 (시연용). ?attendance=80 처럼 수강생의 출석률을 URL로 시드한다.
export default async function Page({ searchParams }: { searchParams: Promise<{ attendance?: string }> }) {
  const { attendance } = await searchParams;
  const n = Number(attendance ?? 90);
  return <ExamSheet attendance={Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 90} />;
}
