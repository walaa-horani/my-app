import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { gymClasses } from "@/db/schema";
import { bookClass, cancelBooking } from "@/server/bookings";
import { resetDb, resetRateLimits } from "../helpers";
import { bookingRows, confirmedCount, creditsOf, memberWith, newKey, trainerWithClass } from "./fixtures";

async function bookedMember(classId: string, credits: number | null = 5) {
  const member = await memberWith(credits);
  const res = await bookClass(member.ctx, { idempotencyKey: newKey(), classId });
  if (!res.body.ok) throw new Error(`setup booking failed: ${res.body.error.code}`);
  return { ...member, bookingId: res.body.data.booking.id };
}

describe("cancellation", () => {
  beforeEach(async () => {
    await resetDb();
    await resetRateLimits();
  });

  it("cancel frees the seat and refunds the credit", async () => {
    const { cls } = await trainerWithClass(1);
    const a = await bookedMember(cls.id);
    expect(await creditsOf(a.membership.id)).toBe(4);

    const res = await cancelBooking(a.ctx, { idempotencyKey: newKey(), bookingId: a.bookingId });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, data: { booking: { status: "cancelled" }, creditsRemaining: 5 } });
    expect(await confirmedCount(cls.id)).toBe(0);
    expect(await creditsOf(a.membership.id)).toBe(5);

    // Re-booking after cancel is allowed (the unique index covers confirmed bookings only).
    expect((await bookClass(a.ctx, { idempotencyKey: newKey(), classId: cls.id })).status).toBe(201);
  });

  it("double cancel with the same key (concurrent): one cancellation, one refund, identical responses", async () => {
    const { cls } = await trainerWithClass(5);
    const a = await bookedMember(cls.id);
    const key = newKey();

    const results = await Promise.all(
      Array.from({ length: 4 }, () => cancelBooking(a.ctx, { idempotencyKey: key, bookingId: a.bookingId })),
    );
    expect(results.every((r) => r.status === 200)).toBe(true);
    for (const r of results) expect(r.body).toEqual(results[0].body);
    expect(await creditsOf(a.membership.id)).toBe(5);
  });

  it("double cancel with different keys (concurrent): one succeeds, the rest ALREADY_CANCELLED, one refund", async () => {
    const { cls } = await trainerWithClass(5);
    const a = await bookedMember(cls.id);

    const results = await Promise.all(
      Array.from({ length: 4 }, () => cancelBooking(a.ctx, { idempotencyKey: newKey(), bookingId: a.bookingId })),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => !r.body.ok && r.body.error.code === "ALREADY_CANCELLED")).toHaveLength(3);
    expect(await creditsOf(a.membership.id)).toBe(5);
  });

  it("concurrent cancel + book of the last seat: seat and credits are counted exactly once (repeated)", async () => {
    for (let round = 0; round < 8; round++) {
      const { cls } = await trainerWithClass(1);
      const a = await bookedMember(cls.id);
      const b = await memberWith(5);

      const [cancelled, booked] = await Promise.all([
        cancelBooking(a.ctx, { idempotencyKey: newKey(), bookingId: a.bookingId }),
        bookClass(b.ctx, { idempotencyKey: newKey(), classId: cls.id }),
      ]);

      expect(cancelled.status).toBe(200);
      const bGotSeat = booked.status === 201;
      if (!bGotSeat) expect(booked.body).toMatchObject({ ok: false, error: { code: "CLASS_FULL" } });

      expect(await confirmedCount(cls.id)).toBe(bGotSeat ? 1 : 0);
      expect(await creditsOf(a.membership.id)).toBe(5);
      expect(await creditsOf(b.membership.id)).toBe(bGotSeat ? 4 : 5);
    }
  });

  it("cannot cancel once the class has started (no refund for an attended class)", async () => {
    const { cls } = await trainerWithClass(5);
    const a = await bookedMember(cls.id);
    await db
      .update(gymClasses)
      .set({ startsAt: sql`now() - interval '10 minutes'`, endsAt: sql`now() + interval '50 minutes'` })
      .where(eq(gymClasses.id, cls.id));

    const res = await cancelBooking(a.ctx, { idempotencyKey: newKey(), bookingId: a.bookingId });
    expect(res.body).toMatchObject({ ok: false, error: { code: "CANCEL_WINDOW_CLOSED" } });
    expect(await creditsOf(a.membership.id)).toBe(4);
    expect((await bookingRows(cls.id))[0].status).toBe("confirmed");
  });

  it("unlimited plans: no deduction on book, no refund on cancel", async () => {
    const { cls } = await trainerWithClass(5);
    const a = await bookedMember(cls.id, null);
    expect(await creditsOf(a.membership.id)).toBeNull();
    const res = await cancelBooking(a.ctx, { idempotencyKey: newKey(), bookingId: a.bookingId });
    expect(res.body).toMatchObject({ ok: true, data: { creditsRemaining: null } });
    expect(await creditsOf(a.membership.id)).toBeNull();
  });
});
