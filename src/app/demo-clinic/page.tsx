import ClinicForm from "./ClinicForm";

export const metadata = { title: "데모 병원 — 진료 예약" };

// 테스트 대상 앱 (시연용). ?today=2026-03-10 처럼 화면이 '오늘'로 볼 날짜를 URL로 시드한다.
export default async function Page({ searchParams }: { searchParams: Promise<{ today?: string }> }) {
  const { today } = await searchParams;
  const valid = today && /^\d{4}-\d{2}-\d{2}$/.test(today) && !Number.isNaN(Date.parse(today));
  return <ClinicForm today={valid ? today : new Date().toISOString().slice(0, 10)} />;
}
