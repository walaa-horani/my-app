import "server-only";
import { env } from "@/lib/env";
import { AppError } from "@/lib/result";
import type { RequestCtx } from "./types";

/**
 * Same-origin check for every mutating action and handler.
 * A missing Origin is rejected: Next's built-in Server Action check skips requests without one.
 */
export function assertSameOrigin(ctx: Pick<RequestCtx, "origin">): void {
  if (!ctx.origin) throw new AppError("CSRF", "Request origin could not be verified.");
  let origin: string;
  try {
    origin = new URL(ctx.origin).origin;
  } catch {
    throw new AppError("CSRF", "Request origin could not be verified.");
  }
  if (origin !== env.APP_ORIGIN) throw new AppError("CSRF", "Request origin could not be verified.");
}
