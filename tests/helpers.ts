import { sql } from "drizzle-orm";
import { db } from "@/db";
import { gymClasses, memberships, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { ROLES, type Role, type UserStatus } from "@/lib/auth/roles";
import { createSession } from "@/lib/auth/session";
import type { RequestCtx } from "@/lib/auth/types";
import { env } from "@/lib/env";
import { getRedis } from "@/lib/redis/client";
import { resetMemoryRateLimiter } from "@/lib/redis/rate-limit";
import { TEST_DB_NAME } from "./setup/test-env";

export const TEST_PASSWORD = "correct-horse-battery";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

let cachedHash: Promise<string> | null = null;
const testPasswordHash = () => (cachedHash ??= hashPassword(TEST_PASSWORD));

/** Truncates all app tables. Refuses to run against anything but gym_test. */
export async function resetDb(): Promise<void> {
  const [{ name }] = (await db.execute<{ name: string }>(sql`select current_database() as name`)).rows;
  if (name !== TEST_DB_NAME) throw new Error(`resetDb refused: connected to ${name}`);
  const tables = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  );
  const names = tables.rows.map((r) => `"${r.tablename}"`).join(", ");
  if (names) await db.execute(sql.raw(`truncate ${names} restart identity cascade`));
}

/** Deletes this env's test keys (SCAN, test helper only) and the in-memory limiter. */
export async function resetRateLimits(): Promise<void> {
  resetMemoryRateLimiter();
  const redis = getRedis();
  if (!redis) return;
  let cursor = "0";
  do {
    const [next, keys] = await redis.scan(cursor, "MATCH", "gym:test:*", "COUNT", 500);
    if (keys.length > 0) await redis.del(...keys);
    cursor = next;
  } while (cursor !== "0");
}

let counter = 0;
export type TestUser = { id: string; email: string; role: Role };

export async function createUser(opts: { role?: Role; email?: string; status?: UserStatus } = {}): Promise<TestUser> {
  counter += 1;
  const email = opts.email ?? `user${counter}-${Date.now()}@test.local`;
  const [row] = await db
    .insert(users)
    .values({
      email,
      passwordHash: await testPasswordHash(),
      role: opts.role ?? ROLES.MEMBER,
      status: opts.status ?? "active",
    })
    .returning({ id: users.id, email: users.email, role: users.role });
  return row;
}

export const TEST_IP = "203.0.113.10";

export function ctxFor(sessionToken: string | null, overrides: Partial<RequestCtx> = {}): RequestCtx {
  return { sessionToken, origin: env.APP_ORIGIN, ip: TEST_IP, ...overrides };
}

export const anonCtx = (overrides: Partial<RequestCtx> = {}) => ctxFor(null, overrides);

/** Creates a user and a real DB session; returns its request context. */
export async function signedIn(role: Role, opts: { status?: UserStatus } = {}) {
  const user = await createUser({ role, ...opts });
  const { token } = await createSession(user.id);
  return { user, token, ctx: ctxFor(token) };
}

export async function createMembership(
  memberId: string,
  opts: { classCredits?: number | null; startsAt?: Date; endsAt?: Date; status?: "active" | "cancelled" | "expired" } = {},
) {
  const now = Date.now();
  const [row] = await db
    .insert(memberships)
    .values({
      memberId,
      plan: opts.classCredits === null || opts.classCredits === undefined ? "monthly" : "class_pack",
      status: opts.status ?? "active",
      startsAt: opts.startsAt ?? new Date(now - DAY),
      endsAt: opts.endsAt ?? new Date(now + 30 * DAY),
      classCredits: opts.classCredits === undefined ? null : opts.classCredits,
    })
    .returning();
  return row;
}

export async function createClass(trainerId: string, opts: { capacity?: number; startsInMs?: number; title?: string } = {}) {
  const startsAt = new Date(Date.now() + (opts.startsInMs ?? DAY));
  const [row] = await db
    .insert(gymClasses)
    .values({
      trainerId,
      title: opts.title ?? "Test class",
      startsAt,
      endsAt: new Date(startsAt.getTime() + HOUR),
      capacity: opts.capacity ?? 10,
    })
    .returning();
  return row;
}
