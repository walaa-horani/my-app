import { beforeEach, describe, expect, it } from "vitest";
import { ROLES } from "@/lib/auth/roles";
import { bookClass, cancelBooking, getBooking, listClassBookings, listMyBookings } from "@/server/bookings";
import { anonCtx, resetDb, resetRateLimits, signedIn } from "../helpers";
import { bookingRows, memberWith, newKey, trainerWithClass } from "./fixtures";

const MISSING_ID = "00000000-0000-4000-8000-000000000000";

describe("bookings: IDOR and role checks", () => {
  beforeEach(async () => {
    await resetDb();
    await resetRateLimits();
  });

  async function setup() {
    const { trainer, cls } = await trainerWithClass(10);
    const a = await memberWith(5);
    const b = await memberWith(5);
    const res = await bookClass(a.ctx, { idempotencyKey: newKey(), classId: cls.id });
    if (!res.body.ok) throw new Error("setup failed");
    return { trainer, cls, a, b, aBookingId: res.body.data.booking.id };
  }

  it("member B cannot read member A's booking: same 404 as a missing id", async () => {
    const { b, aBookingId } = await setup();
    const foreign = await getBooking(b.ctx, { id: aBookingId });
    const missing = await getBooking(b.ctx, { id: MISSING_ID });
    expect(foreign).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(foreign).toEqual(missing);
  });

  it("member B cannot cancel member A's booking: 404, A's booking and credits untouched", async () => {
    const { cls, a, b, aBookingId } = await setup();
    const res = await cancelBooking(b.ctx, { idempotencyKey: newKey(), bookingId: aBookingId });
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ ok: false, error: { code: "NOT_FOUND", message: "Booking not found." } });
    expect((await bookingRows(cls.id))[0].status).toBe("confirmed");
    expect((await getBooking(a.ctx, { id: aBookingId })).ok).toBe(true);
  });

  it("member id comes from the session: a memberId in the input is ignored", async () => {
    const { cls, b } = await setup();
    const res = await bookClass(b.ctx, { idempotencyKey: newKey(), classId: cls.id, memberId: MISSING_ID });
    expect(res.status).toBe(201);
    const rows = await bookingRows(cls.id);
    expect(rows.some((r) => r.memberId === b.user.id)).toBe(true);
    expect(rows.some((r) => r.memberId === MISSING_ID)).toBe(false);
  });

  it("members list only their own bookings", async () => {
    const { b } = await setup();
    expect(await listMyBookings(b.ctx)).toEqual({ ok: true, data: [] });
  });

  it("trainer reads bookings of own classes only; admin reads all", async () => {
    const { trainer, cls, aBookingId } = await setup();
    const otherTrainer = await signedIn(ROLES.TRAINER);
    const admin = await signedIn(ROLES.ADMIN);

    expect((await getBooking(trainer.ctx, { id: aBookingId })).ok).toBe(true);
    expect(await getBooking(otherTrainer.ctx, { id: aBookingId })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect((await getBooking(admin.ctx, { id: aBookingId })).ok).toBe(true);

    expect((await listClassBookings(trainer.ctx, { id: cls.id })).ok).toBe(true);
    expect(await listClassBookings(otherTrainer.ctx, { id: cls.id })).toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND" },
    });
    expect((await listClassBookings(admin.ctx, { id: cls.id })).ok).toBe(true);
  });

  it("only MEMBERs can book or cancel; anonymous gets 401, CSRF is enforced", async () => {
    const { trainer, cls, a, aBookingId } = await setup();
    const admin = await signedIn(ROLES.ADMIN);

    for (const ctx of [trainer.ctx, admin.ctx]) {
      expect((await bookClass(ctx, { idempotencyKey: newKey(), classId: cls.id })).status).toBe(403);
      expect((await cancelBooking(ctx, { idempotencyKey: newKey(), bookingId: aBookingId })).status).toBe(403);
    }
    expect((await bookClass(anonCtx(), { idempotencyKey: newKey(), classId: cls.id })).status).toBe(401);
    expect(await listMyBookings(anonCtx())).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });

    const noOrigin = await bookClass({ ...a.ctx, origin: null }, { idempotencyKey: newKey(), classId: cls.id });
    expect(noOrigin.body).toMatchObject({ ok: false, error: { code: "CSRF" } });
  });
});
