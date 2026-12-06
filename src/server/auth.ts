import "server-only";
import { z } from "zod";
import { db } from "@/db";
import { findLoginCandidate, insertMember } from "@/data/users";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { hashPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, verifyPassword } from "@/lib/auth/password";
import { USER_STATUSES, type Role } from "@/lib/auth/roles";
import { createSession, deleteSessionByToken } from "@/lib/auth/session";
import type { RequestCtx } from "@/lib/auth/types";
import { enforceRateLimit } from "@/lib/redis/rate-limit";
import { rateLimitKey } from "@/lib/redis/keys";
import { AppError, parseInput, runUseCase, type Result } from "@/lib/result";

const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

// No `role` (or any other) field: unknown keys are stripped, the insert hardcodes MEMBER.
export const registerSchema = z.object({
  email: emailSchema,
  password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});
export type LoginInput = z.infer<typeof loginSchema>;

const LIMITS = {
  loginPerIp: { limit: 20, windowMs: 15 * 60 * 1000 },
  loginPerEmail: { limit: 5, windowMs: 15 * 60 * 1000 },
  registerPerIp: { limit: 5, windowMs: 60 * 60 * 1000 },
} as const;

const INVALID_CREDENTIALS = "Invalid email or password.";

export type SignedIn = { token: string; expiresAt: Date; role: Role };

export function register(ctx: RequestCtx, input: unknown): Promise<Result<{ id: string }>> {
  return runUseCase(async () => {
    assertSameOrigin(ctx);
    await enforceRateLimit(rateLimitKey("register", "ip", ctx.ip ?? "unknown"), LIMITS.registerPerIp);
    const data = parseInput(registerSchema, input);
    const passwordHash = await hashPassword(data.password);
    const user = await insertMember({ email: data.email, passwordHash });
    return { id: user.id };
  });
}

/**
 * Login. Unknown, disabled and wrong-password all take the same argon2 verify path and return
 * the same error. On success the presented session (if any) is replaced: rotation.
 */
export function login(ctx: RequestCtx, input: unknown): Promise<Result<SignedIn>> {
  return runUseCase(async () => {
    assertSameOrigin(ctx);
    const data = parseInput(loginSchema, input);
    await enforceRateLimit(rateLimitKey("login", "ip", ctx.ip ?? "unknown"), LIMITS.loginPerIp);
    await enforceRateLimit(rateLimitKey("login", "email", data.email), LIMITS.loginPerEmail);

    const candidate = await findLoginCandidate(data.email);
    const usable = candidate && candidate.status === USER_STATUSES.ACTIVE ? candidate : null;
    const valid = await verifyPassword(usable?.passwordHash ?? null, data.password);
    if (!usable || !valid) throw new AppError("INVALID_CREDENTIALS", INVALID_CREDENTIALS);

    const session = await db.transaction(async (tx) => {
      await deleteSessionByToken(ctx.sessionToken, tx);
      return createSession(usable.id, tx);
    });
    return { token: session.token, expiresAt: session.expiresAt, role: usable.role };
  });
}

export function logout(ctx: RequestCtx): Promise<Result<null>> {
  return runUseCase(async () => {
    assertSameOrigin(ctx);
    await deleteSessionByToken(ctx.sessionToken);
    return null;
  });
}
