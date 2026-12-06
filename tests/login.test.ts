import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { users } from "@/db/schema";
import * as password from "@/lib/auth/password";
import { ROLES } from "@/lib/auth/roles";
import { login, register } from "@/server/auth";
import { anonCtx, createUser, resetDb, resetRateLimits, TEST_PASSWORD } from "./helpers";

// Wrap verifyPassword (real implementation) so tests can see which path ran.
vi.mock("@/lib/auth/password", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/password")>();
  return { ...actual, verifyPassword: vi.fn(actual.verifyPassword) };
});

describe("login", () => {
  beforeEach(async () => {
    await resetDb();
    await resetRateLimits();
    vi.mocked(password.verifyPassword).mockClear();
  });

  it("no user enumeration: unknown, wrong password and disabled get the same response", async () => {
    const active = await createUser({ email: "active@test.local" });
    const disabled = await createUser({ email: "disabled@test.local", status: "disabled" });

    const unknown = await login(anonCtx(), { email: "nobody@test.local", password: "whatever-pass" });
    const wrong = await login(anonCtx({ ip: "203.0.113.11" }), { email: active.email, password: "wrong-password" });
    const off = await login(anonCtx({ ip: "203.0.113.12" }), { email: disabled.email, password: TEST_PASSWORD });

    expect(unknown).toEqual(wrong);
    expect(wrong).toEqual(off);
    expect(unknown).toMatchObject({ ok: false, error: { code: "INVALID_CREDENTIALS" } });
  });

  it("unknown and disabled users still run a full argon2 verify (same timing path)", async () => {
    const disabled = await createUser({ email: "disabled2@test.local", status: "disabled" });
    await login(anonCtx(), { email: "ghost@test.local", password: "whatever-pass" });
    await login(anonCtx(), { email: disabled.email, password: TEST_PASSWORD });

    const verify = vi.mocked(password.verifyPassword);
    expect(verify).toHaveBeenCalledTimes(2);
    // null hash = verify against the dummy argon2id hash.
    expect(verify.mock.calls.map((c) => c[0])).toEqual([null, null]);
  });

  it("email lookup is case-insensitive", async () => {
    const user = await createUser({ email: "Mixed.Case@Test.local" });
    const result = await login(anonCtx(), { email: "MIXED.case@test.LOCAL", password: TEST_PASSWORD });
    expect(result).toMatchObject({ ok: true, data: { role: user.role } });
  });

  it("rate limit per email: the 6th attempt in the window is refused, even with the right password", async () => {
    const user = await createUser({ email: "target@test.local" });
    for (let i = 0; i < 5; i++) {
      const r = await login(anonCtx({ ip: `198.51.100.${i}` }), { email: user.email, password: "wrong-password" });
      expect(r).toMatchObject({ ok: false, error: { code: "INVALID_CREDENTIALS" } });
    }
    const blocked = await login(anonCtx({ ip: "198.51.100.99" }), { email: user.email, password: TEST_PASSWORD });
    expect(blocked).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
  });

  it("rate limit per IP: spraying many emails from one IP is refused after 20", async () => {
    for (let i = 0; i < 20; i++) {
      await login(anonCtx(), { email: `spray${i}@test.local`, password: "wrong-password" });
    }
    const blocked = await login(anonCtx(), { email: "spray-last@test.local", password: "wrong-password" });
    expect(blocked).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
  });

  it("login requires a same-origin request", async () => {
    const user = await createUser();
    expect(await login(anonCtx({ origin: null }), { email: user.email, password: TEST_PASSWORD })).toMatchObject({
      ok: false,
      error: { code: "CSRF" },
    });
  });
});

describe("register", () => {
  beforeEach(async () => {
    await resetDb();
    await resetRateLimits();
  });

  it("cannot set a role: extra fields are ignored and the user is MEMBER", async () => {
    const result = await register(anonCtx(), {
      email: "new@test.local",
      password: "long-enough-password",
      role: ROLES.ADMIN,
      status: "active",
    });
    expect(result.ok).toBe(true);
    const [row] = await db.select({ role: users.role }).from(users).where(eq(users.email, "new@test.local"));
    expect(row.role).toBe(ROLES.MEMBER);
  });

  it("stores an argon2id hash, never the password", async () => {
    await register(anonCtx(), { email: "hash@test.local", password: "long-enough-password" });
    const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.email, "hash@test.local"));
    expect(row.hash.startsWith("$argon2id$")).toBe(true);
    expect(row.hash).not.toContain("long-enough-password");
  });

  it("a case-variant duplicate email is a clean CONFLICT, not a 500", async () => {
    await register(anonCtx(), { email: "dup@test.local", password: "long-enough-password" });
    const again = await register(anonCtx(), { email: "DUP@test.local", password: "long-enough-password" });
    expect(again).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
  });

  it("weak input is a VALIDATION error with field messages", async () => {
    const result = await register(anonCtx(), { email: "not-an-email", password: "short" });
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    if (!result.ok) expect(Object.keys(result.error.fields ?? {}).sort()).toEqual(["email", "password"]);
  });
});
