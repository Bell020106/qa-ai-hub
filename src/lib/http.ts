import { NextResponse } from "next/server";
import { HttpError } from "./db";

export function ok(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export async function handle(fn: () => Promise<unknown> | unknown) {
  try {
    return ok(await fn());
  } catch (e) {
    if (e instanceof HttpError) return ok({ error: e.message, code: e.code }, e.status);
    console.error(e);
    return ok({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}
