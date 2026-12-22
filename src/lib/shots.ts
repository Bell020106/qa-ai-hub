import fs from "node:fs";
import path from "node:path";
import { HttpError, SCREEN_DIR } from "./db";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** 직접 확인하며 붙인 화면을 저장하고 주소를 돌려준다 */
export function saveShot(runId: string, tcId: string, dataUrl: string): string {
  const bytes = Buffer.from(dataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/)?.[1] ?? "", "base64");
  if (!bytes.subarray(0, 8).equals(PNG)) throw new HttpError(400, "이미지 파일만 붙일 수 있습니다.");
  if (bytes.length > 15 * 1024 * 1024) throw new HttpError(400, "이미지가 너무 큽니다. 15MB보다 작은 것을 붙여 주세요.");
  const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "");
  const dir = path.join(SCREEN_DIR, safe(runId));
  const name = `${safe(tcId)}-${Date.now().toString(36)}.png`;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), bytes);
  return `/api/screens/${safe(runId)}/${name}`;
}

/** 결함에 직접 붙인 화면이 있는 자리인가. 실행하며 찍은 화면은 실행 기록에도 쓰이므로 지우지 않는다 */
export const ownShot = (projectId: string, url?: string) => !!url?.startsWith(`/api/screens/${projectId}/`);

/** 바꾸거나 뺀 화면을 지운다 */
export function dropShot(url?: string) {
  const m = url?.match(/^\/api\/screens\/([\w-]+)\/([\w-]+\.png)$/);
  if (m) fs.rmSync(path.join(SCREEN_DIR, m[1], m[2]), { force: true });
}
