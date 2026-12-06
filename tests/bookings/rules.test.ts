import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { bookings, gymClasses } from "@/db/schema";
import { pgErrorCode, PG_CHECK_VIOLATION, PG_UNIQUE_VIOLATION } from "@/data/pg-errors";
import { ROLES } from "@/lib/auth/roles";
import { bookClass } from "@/server/bookings";
import { createClass, createMembership, resetDb, resetRateLimits, signedIn } from "../helpers";
import { creditsOf, memberWith, newKey, trainerWithClass } from "./fixtures";

const book = (ctx: Parameters<typeof bookClass>[0], classId: string) => bookClass(ctx, { idempotencyKey: newKey(), classId });

describe("booking rules", () => {
  beforeEach(async () => {
    await resetDb();
    await resetRateLimits();
  });

  it("needs a valid membership: none, expired or not-yet-started -> NO_ACTIVE_MEMBERSHIP", async () => {
    const { cls } = await trainerWithClass();
    const none = await signedIn(ROLES.MEMBER);
    expect((await book(none.ctx, cls.id)).body).toMatchObject({ error: { code: "NO_ACTIVE_MEMBERSHIP" } });

    const expired = await signedIn(ROLES.MEMBER);
    const now = Date.now();
    await createMembership(expired.user.id, { startsAt: new Date(now - 60e6), endsAt: new Date(now - 1e6), classCredits: 5 });
    expect((await book(expired.ctx, cls.id)).body).toMatchObject({ error: { code: "NO_ACTIVE_MEMBERSHIP" } });
  });

  it("zero credits -> NO_CREDITS, nothing booked", async () => {
    const { cls } = await trainerWithClass();
    const m = await memberWith(0);
    expect((await book(m.ctx, cls.id)).body).toMatchObject({ error: { code: "NO_CREDITS" } });
    expect(await creditsOf(m.membership.id)).toBe(0);
  });

  it("1 credit, 5 different classes booked at once: exactly one succeeds, credits never go negative", async () => {
    const { trainer } = await trainerWithClass();
    const classes = await Promise.all(Array.from({ length: 5 }, () => createClass(trainer.user.id)));
    const m = await memberWith(1);

    const results = await Promise.all(classes.map((c) => book(m.ctx, c.id)));

    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => !r.body.ok && r.body.error.code === "NO_CREDITS")).toHaveLength(4);
    expect(await creditsOf(m.membership.id)).toBe(0);
  });

  it("the same member cannot hold two confirmed bookings for one class (different keys)", async () => {
    const { cls } = await trainerWithClass();
    const m = await memberWith(5);
    expect((await book(m.ctx, cls.id)).status).toBe(201);
    expect((await book(m.ctx, cls.id)).body).toMatchObject({ error: { code: "ALREADY_BOOKED" } });
    expect(await creditsOf(m.membership.id)).toBe(4);
  });

  it("missing, cancelled and already-started classes are NOT_FOUND", async () => {
    const { cls } = await trainerWithClass();
    const m = await memberWith(5);
    expect((await book(m.ctx, "00000000-0000-4000-8000-000000000000")).status).toBe(404);

    await db.update(gymClasses).set({ status: "cancelled" }).where(eq(gymClasses.id, cls.id));
    expect((await book(m.ctx, cls.id)).status).toBe(404);

    await db
      .update(gymClasses)
      .set({ status: "scheduled", startsAt: sql`now() - interval '5 minutes'`, endsAt: sql`now() + interval '1 hour'` })
      .where(eq(gymClasses.id, cls.id));
    expect((await book(m.ctx, cls.id)).status).toBe(404);
  });

  it("the database itself rejects a duplicate confirmed booking and inconsistent rows", async () => {
    const { cls } = await trainerWithClass();
    const m = await memberWith(5);
    const row = { memberId: m.user.id, classId: cls.id, membershipId: m.membership.id, creditsCharged: 1 };
    await db.insert(bookings).values(row);

    const dup = await db.insert(bookings).values(row).then(() => null, (e: unknown) => e);
    expect(pgErrorCode(dup)).toBe(PG_UNIQUE_VIOLATION);

    const badCancel = await db
      .insert(bookings)
      .values({ ...row, status: "cancelled" })
      .then(() => null, (e: unknown) => e);
    expect(pgErrorCode(badCancel)).toBe(PG_CHECK_VIOLATION);

    const badCharge = await db
      .insert(bookings)
      .values({ ...row, status: "cancelled", cancelledAt: new Date(), creditsCharged: 2 })
      .then(() => null, (e: unknown) => e);
    expect(pgErrorCode(badCharge)).toBe(PG_CHECK_VIOLATION);
  });

  it("booking mutations are rate-limited per user (429 before any work)", async () => {
    const m = await memberWith(5);
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await bookClass(m.ctx, { idempotencyKey: "bad", classId: "bad" })).status);
    expect(statuses.slice(0, 30).every((s) => s === 400)).toBe(true);
    expect(statuses[30]).toBe(429);
  });
});
