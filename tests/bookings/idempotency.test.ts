import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { idempotencyKeys } from "@/db/schema";
import { cleanupExpiredIdempotencyKeys } from "@/data/idempotency";
import { bookClass, cancelBooking } from "@/server/bookings";
import { createClass, resetDb, resetRateLimits } from "../helpers";
import { bookingRows, confirmedCount, creditsOf, keyRowCount, memberWith, newKey, trainerWithClass } from "./fixtures";

describe("booking idempotency", () => {
  beforeEach(async () => {
    await resetDb();
    await resetRateLimits();
  });

  it("same key sent concurrently: one booking, one deduction, identical responses", async () => {
    const { cls } = await trainerWithClass(10);
    const member = await memberWith(5);
    const key = newKey();

    const results = await Promise.all(
      Array.from({ length: 5 }, () => bookClass(member.ctx, { idempotencyKey: key, classId: cls.id })),
    );

    expect(results.every((r) => r.status === 201)).toBe(true);
    for (const r of results) expect(r.body).toEqual(results[0].body);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(await bookingRows(cls.id)).toHaveLength(1);
    expect(await creditsOf(member.membership.id)).toBe(4);
    expect(await keyRowCount()).toBe(1);
  });

  it("same key sent sequentially (retry): replays the original response without re-executing", async () => {
    const { cls } = await trainerWithClass(10);
    const member = await memberWith(5);
    const key = newKey();

    const first = await bookClass(member.ctx, { idempotencyKey: key, classId: cls.id });
    const retry = await bookClass(member.ctx, { idempotencyKey: key, classId: cls.id });

    expect(first).toMatchObject({ status: 201, replayed: false });
    expect(retry).toMatchObject({ status: 201, replayed: true });
    expect(retry.body).toEqual(first.body);
    expect(await bookingRows(cls.id)).toHaveLength(1);
    expect(await creditsOf(member.membership.id)).toBe(4);
  });

  it("same key with a different payload is rejected with 422 and changes nothing", async () => {
    const { trainer, cls } = await trainerWithClass(10);
    const other = await createClass(trainer.user.id);
    const member = await memberWith(5);
    const key = newKey();

    await bookClass(member.ctx, { idempotencyKey: key, classId: cls.id });
    const reused = await bookClass(member.ctx, { idempotencyKey: key, classId: other.id });

    expect(reused.status).toBe(422);
    expect(reused.body).toMatchObject({ ok: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } });
    expect(await confirmedCount(other.id)).toBe(0);
    expect(await creditsOf(member.membership.id)).toBe(4);
  });

  it("missing or malformed key is a validation error and nothing is stored", async () => {
    const { cls } = await trainerWithClass(10);
    const member = await memberWith(5);
    for (const idempotencyKey of [null, undefined, "", "not-a-uuid", "123"]) {
      const r = await bookClass(member.ctx, { idempotencyKey, classId: cls.id });
      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ ok: false, error: { code: "VALIDATION", fields: { idempotencyKey: expect.any(Array) } } });
    }
    expect(await keyRowCount()).toBe(0);
    expect(await bookingRows(cls.id)).toHaveLength(0);
  });

  it("a stored domain error is replayed: the retry gets the original CLASS_FULL even after a seat frees up", async () => {
    const { cls } = await trainerWithClass(1);
    const holder = await memberWith(5);
    const late = await memberWith(5);
    const holderBooking = await bookClass(holder.ctx, { idempotencyKey: newKey(), classId: cls.id });
    const lateKey = newKey();

    const firstTry = await bookClass(late.ctx, { idempotencyKey: lateKey, classId: cls.id });
    expect(firstTry.body).toMatchObject({ ok: false, error: { code: "CLASS_FULL" } });

    if (!holderBooking.body.ok) throw new Error("setup failed");
    await cancelBooking(holder.ctx, { idempotencyKey: newKey(), bookingId: holderBooking.body.data.booking.id });

    const retry = await bookClass(late.ctx, { idempotencyKey: lateKey, classId: cls.id });
    expect(retry).toMatchObject({ status: 409, replayed: true });
    expect(retry.body).toEqual(firstTry.body);

    // A new intent (new key) is a new request.
    expect((await bookClass(late.ctx, { idempotencyKey: newKey(), classId: cls.id })).status).toBe(201);
  });

  it("keys are scoped per user: two members using the same key do not collide", async () => {
    const { cls } = await trainerWithClass(10);
    const a = await memberWith(5);
    const b = await memberWith(5);
    const key = newKey();
    const [ra, rb] = await Promise.all([
      bookClass(a.ctx, { idempotencyKey: key, classId: cls.id }),
      bookClass(b.ctx, { idempotencyKey: key, classId: cls.id }),
    ]);
    expect([ra.status, rb.status]).toEqual([201, 201]);
    expect(await confirmedCount(cls.id)).toBe(2);
  });

  it("expired keys are treated as unused and removed by cleanup", async () => {
    const { cls } = await trainerWithClass(10);
    const member = await memberWith(5);
    const key = newKey();
    const first = await bookClass(member.ctx, { idempotencyKey: key, classId: cls.id });
    if (!first.body.ok) throw new Error("setup failed");
    await cancelBooking(member.ctx, { idempotencyKey: newKey(), bookingId: first.body.data.booking.id });

    await db
      .update(idempotencyKeys)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(idempotencyKeys.key, key));

    const again = await bookClass(member.ctx, { idempotencyKey: key, classId: cls.id });
    expect(again).toMatchObject({ status: 201, replayed: false });
    expect(await confirmedCount(cls.id)).toBe(1);

    await db.update(idempotencyKeys).set({ expiresAt: sql`now() - interval '1 second'` });
    expect(await cleanupExpiredIdempotencyKeys(1)).toBe(2);
    expect(await keyRowCount()).toBe(0);
  });

  it("keys expire after 24 hours", async () => {
    const { cls } = await trainerWithClass(10);
    const member = await memberWith(5);
    await bookClass(member.ctx, { idempotencyKey: newKey(), classId: cls.id });
    const [row] = await db
      .select({ ttl: sql<number>`extract(epoch from ${idempotencyKeys.expiresAt} - ${idempotencyKeys.createdAt})::int` })
      .from(idempotencyKeys);
    expect(row.ttl).toBe(24 * 60 * 60);
  });
});
