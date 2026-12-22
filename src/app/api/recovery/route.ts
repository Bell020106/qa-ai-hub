import { clearRecovery, getRecovery } from "@/lib/db";
import { handle } from "@/lib/http";

export const dynamic = "force-dynamic";

/** 깨진 데이터 파일을 되살린 일이 있는지 */
export const GET = () => handle(getRecovery);

export const DELETE = () => handle(() => {
  clearRecovery();
  return { ok: true };
});
