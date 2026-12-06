import "server-only";
import { cookies, headers } from "next/headers";
import { SESSION_COOKIE } from "@/lib/auth/session";
import type { RequestCtx } from "@/lib/auth/types";

/**
 * Adapts the Next request (Server Action, Route Handler or Server Component) to RequestCtx.
 * IP comes from proxy headers: only trustworthy behind a proxy that overwrites them.
 */
export async function getRequestCtx(): Promise<RequestCtx> {
  const cookieStore = await cookies();
  const headerStore = await headers();
  const forwarded = headerStore.get("x-forwarded-for")?.split(",")[0]?.trim();
  return {
    sessionToken: cookieStore.get(SESSION_COOKIE)?.value ?? null,
    origin: headerStore.get("origin"),
    ip: forwarded || headerStore.get("x-real-ip") || null,
  };
}
