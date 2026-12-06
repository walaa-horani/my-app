import "server-only";
import { NextResponse } from "next/server";
import { httpStatusOf, type Result } from "@/lib/result";

const MAX_JSON_BODY_BYTES = 4 * 1024;

/** Reads a small JSON object body. Returns undefined for empty, oversized, invalid or non-object bodies. */
export async function readJsonObject(request: Request): Promise<Record<string, unknown> | undefined> {
  const text = await request.text();
  if (text.length === 0 || text.length > MAX_JSON_BODY_BYTES) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** JSON response in the shared result shape. Private data is never cached. */
export function resultResponse(body: Result<unknown>, status = httpStatusOf(body), headers: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}
