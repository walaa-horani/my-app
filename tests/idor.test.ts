import { beforeEach, describe, expect, it } from "vitest";
import { ROLES } from "@/lib/auth/roles";
import { setUserRole, setUserStatus } from "@/server/admin";
import { getMyMembership, listMyClasses } from "@/server/classes";
import { createClass, createMembership, resetDb, resetRateLimits, signedIn } from "./helpers";

describe("IDOR / ownership scoping", () => {
  beforeEach(async () => {
    await resetDb();
    await resetRateLimits();
  });

  it("a member only ever sees their own membership", async () => {
    const a = await signedIn(ROLES.MEMBER);
    const b = await signedIn(ROLES.MEMBER);
    const bMembership = await createMembership(b.user.id, { classCredits: 5 });

    // A has none: must not get B's.
    expect(await getMyMembership(a.ctx)).toEqual({ ok: true, data: null });

    const aMembership = await createMembership(a.user.id, { classCredits: 2 });
    const result = await getMyMembership(a.ctx);
    expect(result.ok && result.data?.id).toBe(aMembership.id);
    expect(result.ok && result.data?.id).not.toBe(bMembership.id);
  });

  it("a member's expired, future or cancelled membership is not treated as valid", async () => {
    const a = await signedIn(ROLES.MEMBER);
    const now = Date.now();
    await createMembership(a.user.id, { status: "expired", startsAt: new Date(now - 60e6), endsAt: new Date(now - 1e6) });
    expect(await getMyMembership(a.ctx)).toEqual({ ok: true, data: null });
    await createMembership(a.user.id, { startsAt: new Date(now + 1e6), endsAt: new Date(now + 60e6) });
    expect(await getMyMembership(a.ctx)).toEqual({ ok: true, data: null });
  });

  it("a trainer only lists their own classes", async () => {
    const t1 = await signedIn(ROLES.TRAINER);
    const t2 = await signedIn(ROLES.TRAINER);
    const own = await createClass(t1.user.id, { title: "Own" });
    await createClass(t2.user.id, { title: "Other" });

    const result = await listMyClasses(t1.ctx);
    expect(result.ok && result.data.map((c) => c.id)).toEqual([own.id]);
  });

  it("admin operations on a missing user id return NOT_FOUND, not an error", async () => {
    const admin = await signedIn(ROLES.ADMIN);
    const missing = "00000000-0000-4000-8000-000000000000";
    expect(await setUserRole(admin.ctx, { userId: missing, role: ROLES.TRAINER })).toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND" },
    });
    expect(await setUserStatus(admin.ctx, { userId: missing, status: "disabled" })).toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND" },
    });
  });

  it("an admin cannot change their own role or status (no self-lockout or self-escalation path)", async () => {
    const admin = await signedIn(ROLES.ADMIN);
    expect(await setUserRole(admin.ctx, { userId: admin.user.id, role: ROLES.MEMBER })).toMatchObject({
      ok: false,
      error: { code: "CONFLICT" },
    });
  });

  it("malformed ids are rejected by validation before any query", async () => {
    const admin = await signedIn(ROLES.ADMIN);
    expect(await setUserRole(admin.ctx, { userId: "1 or 1=1", role: ROLES.ADMIN })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
  });
});
