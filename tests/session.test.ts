import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { sessions } from "@/db/schema";
import { ROLES } from "@/lib/auth/roles";
import {
  cleanupExpiredSessions,
  createSession,
  hashSessionToken,
  SESSION_TTL_MS,
  sessionCookieOptions,
  validateSessionToken,
} from "@/lib/auth/session";
import { env } from "@/lib/env";
import { setUserRole, setUserStatus } from "@/server/admin";
import { login, logout } from "@/server/auth";
import { ctxFor, createUser, resetDb, resetRateLimits, signedIn, TEST_PASSWORD } from "./helpers";

const sessionCount = async (userId: string) =>
  (await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId))).length;

describe("sessions", () => {
  beforeEach(async () => {
    await resetDb();
    await resetRateLimits();
  });

  it("cookie options: HttpOnly, SameSite=Lax, Path=/, explicit 7-day expiry, Secure in production", () => {
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    const options = sessionCookieOptions(expiresAt);
    expect(options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", expires: expiresAt });
    expect(options.secure).toBe(env.NODE_ENV === "production");
    expect(SESSION_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("stores only the SHA-256 hash of the token", async () => {
    const user = await createUser();
    const { token } = await createSession(user.id);
    const rows = await db.select({ tokenHash: sessions.tokenHash }).from(sessions);
    expect(rows).toEqual([{ tokenHash: hashSessionToken(token) }]);
    expect(rows[0].tokenHash).not.toContain(token);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("login rotates: the presented session is deleted and a new one issued", async () => {
    const user = await createUser({ role: ROLES.MEMBER });
    const { token: oldToken } = await createSession(user.id);

    const result = await login(ctxFor(oldToken), { email: user.email, password: TEST_PASSWORD });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.token).not.toBe(oldToken);
    expect(await validateSessionToken(oldToken)).toBeNull();
    expect(await validateSessionToken(result.data.token)).toMatchObject({ id: user.id });
    expect(await sessionCount(user.id)).toBe(1);
  });

  it("logout deletes the session row", async () => {
    const { user, token, ctx } = await signedIn(ROLES.MEMBER);
    expect(await logout(ctx)).toEqual({ ok: true, data: null });
    expect(await validateSessionToken(token)).toBeNull();
    expect(await sessionCount(user.id)).toBe(0);
  });

  it("disabling a user revokes all their sessions", async () => {
    const admin = await signedIn(ROLES.ADMIN);
    const target = await createUser();
    const s1 = await createSession(target.id);
    const s2 = await createSession(target.id);

    expect(await setUserStatus(admin.ctx, { userId: target.id, status: "disabled" })).toMatchObject({ ok: true });
    expect(await validateSessionToken(s1.token)).toBeNull();
    expect(await validateSessionToken(s2.token)).toBeNull();
    expect(await sessionCount(target.id)).toBe(0);
  });

  it("changing a role revokes all sessions (no stale role in a live session)", async () => {
    const admin = await signedIn(ROLES.ADMIN);
    const target = await createUser({ role: ROLES.MEMBER });
    const s = await createSession(target.id);

    expect(await setUserRole(admin.ctx, { userId: target.id, role: ROLES.TRAINER })).toMatchObject({ ok: true });
    expect(await validateSessionToken(s.token)).toBeNull();
  });

  it("expired sessions are rejected and deleted; cleanup removes the rest", async () => {
    const user = await createUser();
    const { token } = await createSession(user.id);
    await db.update(sessions).set({ expiresAt: sql`now() - interval '1 second'` });

    expect(await validateSessionToken(token)).toBeNull();
    expect(await sessionCount(user.id)).toBe(0);

    await createSession(user.id);
    await createSession(user.id);
    await createSession(user.id);
    await db.update(sessions).set({ expiresAt: sql`now() - interval '1 second'` });
    const live = await createSession(user.id);

    expect(await cleanupExpiredSessions(2)).toBe(3);
    expect(await validateSessionToken(live.token)).toMatchObject({ id: user.id });
  });

  it("garbage and unknown tokens are rejected without errors", async () => {
    for (const token of [null, "", "x", "a".repeat(43), "' or 1=1 --"]) {
      expect(await validateSessionToken(token)).toBeNull();
    }
  });
});
