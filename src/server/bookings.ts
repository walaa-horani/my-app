import "server-only";
import { z } from "zod";
import {
  bookClassInTx,
  cancelOwnBookingInTx,
  getBooking as getBookingData,
  listClassBookings as listClassBookingsData,
  listOwnBookings,
  mapBookingWriteError,
  type BookingChangeDto,
  type BookingDto,
  type BookingListItem,
  type ClassBookingItem,
} from "@/data/bookings";
import { hashRequest, runIdempotent, type IdempotentResponse } from "@/data/idempotency";
import { requireRole, type Action } from "@/lib/auth/authz";
import { assertSameOrigin } from "@/lib/auth/csrf";
import type { RequestCtx } from "@/lib/auth/types";
import { rateLimitKey } from "@/lib/redis/keys";
import { enforceRateLimit } from "@/lib/redis/rate-limit";
import { AppError, ERROR_CODES, parseInput, runUseCase, type Result } from "@/lib/result";

// Client sends a fresh UUID per booking intent and reuses it on every retry of that intent.
const idempotencyKeySchema = z.uuid({ error: "Idempotency-Key must be a UUID." });

export const bookClassSchema = z.object({
  idempotencyKey: idempotencyKeySchema,
  classId: z.uuid(),
});

export const cancelBookingSchema = z.object({
  idempotencyKey: idempotencyKeySchema,
  bookingId: z.uuid(),
});

const idSchema = z.object({ id: z.uuid() });

/** Per-user limit shared by book and cancel. Capacity is never decided in Redis. */
const BOOKING_RATE_LIMIT = { limit: 30, windowMs: 60 * 1000 };

/** Runs a mutating booking use-case; errors before the key is claimed are returned, never stored. */
async function runMutation<T>(
  ctx: RequestCtx,
  action: Action,
  body: () => Promise<IdempotentResponse<T>>,
): Promise<IdempotentResponse<T>> {
  try {
    assertSameOrigin(ctx);
    return await body();
  } catch (error) {
    if (error instanceof AppError) {
      const failure: Result<T> = {
        ok: false,
        error: error.fields ? { code: error.code, message: error.message, fields: error.fields } : { code: error.code, message: error.message },
      };
      return { status: ERROR_CODES[error.code], body: failure, replayed: false };
    }
    console.error(`[${action}] unexpected error:`, error instanceof Error ? error.message : "unknown");
    return {
      status: 500,
      body: { ok: false, error: { code: "INTERNAL", message: "Something went wrong. Please try again." } },
      replayed: false,
    };
  }
}

/** MEMBER books a class. `input` = { idempotencyKey, classId } from header + body. */
export function bookClass(ctx: RequestCtx, input: unknown): Promise<IdempotentResponse<BookingChangeDto>> {
  return runMutation(ctx, "bookings:create", async () => {
    const actor = await requireRole(ctx, "bookings:create");
    await enforceRateLimit(rateLimitKey("booking", "user", actor.id), BOOKING_RATE_LIMIT);
    const data = parseInput(bookClassSchema, input);
    return runIdempotent({
      userId: actor.id,
      operation: "booking.create",
      key: data.idempotencyKey,
      requestHash: hashRequest("booking.create", { classId: data.classId }),
      successStatus: 201,
      work: (tx) => bookClassInTx(tx, actor, data.classId),
      mapError: mapBookingWriteError,
    });
  });
}

/** MEMBER cancels their own booking. `input` = { idempotencyKey, bookingId }. */
export function cancelBooking(ctx: RequestCtx, input: unknown): Promise<IdempotentResponse<BookingChangeDto>> {
  return runMutation(ctx, "bookings:cancelOwn", async () => {
    const actor = await requireRole(ctx, "bookings:cancelOwn");
    await enforceRateLimit(rateLimitKey("booking", "user", actor.id), BOOKING_RATE_LIMIT);
    const data = parseInput(cancelBookingSchema, input);
    return runIdempotent({
      userId: actor.id,
      operation: "booking.cancel",
      key: data.idempotencyKey,
      requestHash: hashRequest("booking.cancel", { bookingId: data.bookingId }),
      successStatus: 200,
      work: (tx) => cancelOwnBookingInTx(tx, actor, data.bookingId),
    });
  });
}

export function listMyBookings(ctx: RequestCtx): Promise<Result<BookingListItem[]>> {
  return runUseCase(async () => listOwnBookings(await requireRole(ctx, "bookings:listOwn")));
}

export function getBooking(ctx: RequestCtx, input: unknown): Promise<Result<BookingDto>> {
  return runUseCase(async () => {
    const actor = await requireRole(ctx, "bookings:read");
    const { id } = parseInput(idSchema, input);
    return getBookingData(actor, id);
  });
}

export function listClassBookings(ctx: RequestCtx, input: unknown): Promise<Result<ClassBookingItem[]>> {
  return runUseCase(async () => {
    const actor = await requireRole(ctx, "bookings:listForClass");
    const { id } = parseInput(idSchema, input);
    return listClassBookingsData(actor, id);
  });
}
