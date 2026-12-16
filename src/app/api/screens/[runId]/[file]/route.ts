import fs from "node:fs";
import path from "node:path";
import { SCREEN_DIR } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ runId: string; file: string }> }) {
  const { runId, file } = await params;
  const safe = (s: string) => s.replace(/[^A-Za-z0-9_.-]/g, "").replace(/\.\./g, "");
  const p = path.join(SCREEN_DIR, safe(runId), safe(file));
  if (!p.startsWith(SCREEN_DIR) || !fs.existsSync(p)) return new Response("not found", { status: 404 });
  return new Response(new Uint8Array(fs.readFileSync(p)), { headers: { "Content-Type": "image/png", "Cache-Control": "no-store" } });
}
