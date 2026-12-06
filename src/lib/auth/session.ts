import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import { sessions, users } from "@/db/schema";
import { env } from "@/lib/env";
import { USER_STATUSES } from "./roles";
import type { SessionUser } from "./types";

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LAST_SEEN_UPDATE_INTERVAL_MS = 5 * 60 * 1000;

// __Host- prefix forces Secure + Path=/ + no Domain in browsers; only usable over HTTPS.
export const SESSION_COOKIE = env.NODE_ENV === "production" ? "__Host-gym_session" : "gym_session";

// 32 random bytes as base64url = 43 chars.
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function sessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
  };
}

/** Creates a session row; returns the raw token for the cookie. Only the hash is stored. */
export async function createSession(userId: string, conn: DbOrTx = db): Promise<{ token: string; expiresAt: Date }> {
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await conn.insert(sessions).values({ userId, tokenHash: hashSessionToken(token), expiresAt });
  return { token, expiresAt };
}

/**
 * Resolves a cookie token to its user. Returns null for unknown, expired, disabled or deleted.
 * Expired rows are deleted on sight.
 */
export async function validateSessionToken(token: string | null | undefined): Promise<SessionUser | null> {
  if (!token || !TOKEN_PATTERN.test(token)) return null;
  const tokenHash = hashSessionToken(token);

  const [row] = await db
    .select({
      sessionId: sessions.id,
      expired: sql<boolean>`${sessions.expiresAt} <= now()`,
      stale: sql<boolean>`${sessions.lastSeenAt} < now() - make_interval(secs => ${LAST_SEEN_UPDATE_INTERVAL_MS / 1000})`,
      userId: users.id,
      email: users.email,
      role: users.role,
      status: users.status,
    })
    .from(sessions)
    .innerJoin(users, and(eq(users.id, sessions.userId), isNull(users.deletedAt)))
    .where(eq(sessions.tokenHash, tokenHash))
    .limit(1);

  if (!row) return null;
  if (row.expired) {
    await db.delete(sessions).where(eq(sessions.id, row.sessionId));
    return null;
  }
  if (row.status !== USER_STATUSES.ACTIVE) return null;

  if (row.stale) {
    await db.update(sessions).set({ lastSeenAt: sql`now()` }).where(eq(sessions.id, row.sessionId));
  }
  return { id: row.userId, email: row.email, role: row.role };
}

export async function deleteSessionByToken(token: string | null | undefined, conn: DbOrTx = db): Promise<void> {
  if (!token || !TOKEN_PATTERN.test(token)) return;
  await conn.delete(sessions).where(eq(sessions.tokenHash, hashSessionToken(token)));
}

/** Revokes every session of a user. Call inside the same transaction as the role/status change. */
export async function revokeAllSessions(userId: string, conn: DbOrTx = db): Promise<void> {
  await conn.delete(sessions).where(eq(sessions.userId, userId));
}

/** Deletes expired sessions in batches. Safe to call from a cron job or script. */
export async function cleanupExpiredSessions(batchSize = 1000): Promise<number> {
  let total = 0;
  for (;;) {
    const expired = db
      .select({ id: sessions.id })
      .from(sessions)
      .where(lte(sessions.expiresAt, sql`now()`))
      .limit(batchSize);
    const deleted = await db.delete(sessions).where(inArray(sessions.id, expired)).returning({ id: sessions.id });
    total += deleted.length;
    if (deleted.length < batchSize) return total;
  }
}
