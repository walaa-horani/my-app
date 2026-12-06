import "server-only";
import { and, count, desc, eq, gt, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { bookings, gymClasses, memberships, users } from "@/db/schema";
import { assertCan, type SessionUser } from "@/lib/auth/authz";
import { ROLES } from "@/lib/auth/roles";
import { AppError } from "@/lib/result";
import { validMembershipWhere } from "./memberships";
import { isUniqueViolation } from "./pg-errors";

// LOCK ORDER (book and cancel alike, prevents deadlocks):
//   idempotency key row -> gym_classes row -> bookings row -> memberships row.
// The class row lock serializes every seat change for that class; the locked section is a
// handful of indexed single-row statements.

export type BookingDto = {
  id: string;
  classId: string;
  status: "confirmed" | "cancelled";
  createdAt: string;
  cancelledAt: string | null;
};

export type BookingChangeDto = { booking: BookingDto; creditsRemaining: number | null };

const bookingColumns = {
  id: bookings.id,
  classId: bookings.classId,
  status: bookings.status,
  createdAt: bookings.createdAt,
  cancelledAt: bookings.cancelledAt,
};

function toDto(row: { id: string; classId: string; status: "confirmed" | "cancelled"; createdAt: Date; cancelledAt: Date | null }): BookingDto {
  return {
    id: row.id,
    classId: row.classId,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
  };
}

const NOT_FOUND_CLASS = () => new AppError("NOT_FOUND", "Class not found or no longer bookable.");
const NOT_FOUND_BOOKING = () => new AppError("NOT_FOUND", "Booking not found.");

/** Maps the DB backstop (partial unique index) to the same domain result as the pre-check. */
export function mapBookingWriteError(error: unknown): AppError | null {
  return isUniqueViolation(error) ? new AppError("ALREADY_BOOKED", "You have already booked this class.") : null;
}

/** MEMBER books a seat for themselves. Must run inside the idempotency transaction. */
export async function bookClassInTx(tx: Tx, actor: SessionUser, classId: string): Promise<BookingChangeDto> {
  assertCan(actor, "bookings:create");

  // 1. Lock the class row first. Only scheduled classes that have not started are bookable.
  const [cls] = await tx
    .select({ id: gymClasses.id, capacity: gymClasses.capacity })
    .from(gymClasses)
    .where(and(eq(gymClasses.id, classId), eq(gymClasses.status, "scheduled"), gt(gymClasses.startsAt, sql`now()`)))
    .for("update");
  if (!cls) throw NOT_FOUND_CLASS();

  // 2. Under the class lock these reads cannot race another booking/cancel for the same class.
  const [already] = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.classId, cls.id), eq(bookings.memberId, actor.id), eq(bookings.status, "confirmed")))
    .limit(1);
  if (already) throw new AppError("ALREADY_BOOKED", "You have already booked this class.");

  const [{ confirmed }] = await tx
    .select({ confirmed: count() })
    .from(bookings)
    .where(and(eq(bookings.classId, cls.id), eq(bookings.status, "confirmed")));
  if (confirmed >= cls.capacity) throw new AppError("CLASS_FULL", "This class is full.");

  // 3. Lock the member's valid membership (credits change below).
  const [membership] = await tx
    .select({ id: memberships.id, classCredits: memberships.classCredits })
    .from(memberships)
    .where(and(eq(memberships.memberId, actor.id), validMembershipWhere()))
    .for("update");
  if (!membership) throw new AppError("NO_ACTIVE_MEMBERSHIP", "You need a valid membership to book a class.");
  if (membership.classCredits !== null && membership.classCredits < 1) {
    throw new AppError("NO_CREDITS", "You have no class credits left.");
  }
  const charge = membership.classCredits === null ? 0 : 1;

  // 4. Writes. Whitelisted columns; member id from the session, never the request.
  const [row] = await tx
    .insert(bookings)
    .values({ memberId: actor.id, classId: cls.id, membershipId: membership.id, creditsCharged: charge })
    .returning(bookingColumns);

  let creditsRemaining: number | null = null;
  if (charge > 0) {
    const [updated] = await tx
      .update(memberships)
      .set({ classCredits: sql`${memberships.classCredits} - ${charge}` })
      .where(eq(memberships.id, membership.id))
      .returning({ classCredits: memberships.classCredits });
    creditsRemaining = updated.classCredits;
  }
  return { booking: toDto(row), creditsRemaining };
}

/** MEMBER cancels their own booking before the class starts; refunds exactly what was charged, once. */
export async function cancelOwnBookingInTx(tx: Tx, actor: SessionUser, bookingId: string): Promise<BookingChangeDto> {
  assertCan(actor, "bookings:cancelOwn");
  const own = and(eq(bookings.id, bookingId), eq(bookings.memberId, actor.id));

  // Unlocked, owner-scoped lookup only to learn the class id (lock order: class before booking).
  const [ref] = await tx.select({ classId: bookings.classId }).from(bookings).where(own).limit(1);
  if (!ref) throw NOT_FOUND_BOOKING();

  const [cls] = await tx
    .select({ started: sql<boolean>`${gymClasses.startsAt} <= now()` })
    .from(gymClasses)
    .where(eq(gymClasses.id, ref.classId))
    .for("update");
  if (!cls) throw NOT_FOUND_BOOKING();

  const [booking] = await tx
    .select({ status: bookings.status, membershipId: bookings.membershipId, creditsCharged: bookings.creditsCharged })
    .from(bookings)
    .where(own)
    .for("update");
  if (!booking) throw NOT_FOUND_BOOKING();
  if (booking.status === "cancelled") throw new AppError("ALREADY_CANCELLED", "This booking is already cancelled.");
  if (cls.started) throw new AppError("CANCEL_WINDOW_CLOSED", "This class has already started and can no longer be cancelled.");

  const [row] = await tx
    .update(bookings)
    .set({ status: "cancelled", cancelledAt: sql`now()` })
    .where(and(own, eq(bookings.status, "confirmed")))
    .returning(bookingColumns);

  // Refund to the membership that paid (locked last), even if the member has since changed plans.
  const [credits] = await tx
    .select({ classCredits: memberships.classCredits })
    .from(memberships)
    .where(eq(memberships.id, booking.membershipId))
    .for("update");
  let creditsRemaining = credits?.classCredits ?? null;
  if (booking.creditsCharged > 0) {
    const [updated] = await tx
      .update(memberships)
      .set({ classCredits: sql`coalesce(${memberships.classCredits}, 0) + ${booking.creditsCharged}` })
      .where(eq(memberships.id, booking.membershipId))
      .returning({ classCredits: memberships.classCredits });
    creditsRemaining = updated.classCredits;
  }
  return { booking: toDto(row), creditsRemaining };
}

export type BookingListItem = BookingDto & { classTitle: string; classStartsAt: string };

/** MEMBER: own bookings, newest first. Uses bookings_member_created_idx. */
export async function listOwnBookings(actor: SessionUser): Promise<BookingListItem[]> {
  assertCan(actor, "bookings:listOwn");
  const rows = await db
    .select({ ...bookingColumns, classTitle: gymClasses.title, classStartsAt: gymClasses.startsAt })
    .from(bookings)
    .innerJoin(gymClasses, eq(gymClasses.id, bookings.classId))
    .where(eq(bookings.memberId, actor.id))
    .orderBy(desc(bookings.createdAt))
    .limit(100);
  return rows.map((r) => ({ ...toDto(r), classTitle: r.classTitle, classStartsAt: r.classStartsAt.toISOString() }));
}

/**
 * One booking, scoped by role in the WHERE clause: MEMBER own, TRAINER bookings of own classes, ADMIN all.
 * Foreign and missing ids return the same NOT_FOUND.
 */
export async function getBooking(actor: SessionUser, bookingId: string): Promise<BookingDto> {
  assertCan(actor, "bookings:read");
  const scope =
    actor.role === ROLES.ADMIN
      ? eq(bookings.id, bookingId)
      : actor.role === ROLES.TRAINER
        ? and(eq(bookings.id, bookingId), eq(gymClasses.trainerId, actor.id))
        : and(eq(bookings.id, bookingId), eq(bookings.memberId, actor.id));
  const [row] = await db
    .select(bookingColumns)
    .from(bookings)
    .innerJoin(gymClasses, eq(gymClasses.id, bookings.classId))
    .where(scope)
    .limit(1);
  if (!row) throw NOT_FOUND_BOOKING();
  return toDto(row);
}

export type ClassBookingItem = { id: string; memberEmail: string; status: "confirmed" | "cancelled"; createdAt: string };

/** TRAINER: bookings of their own class; ADMIN: any class. Other trainers' classes -> NOT_FOUND. */
export async function listClassBookings(actor: SessionUser, classId: string): Promise<ClassBookingItem[]> {
  assertCan(actor, "bookings:listForClass");
  const classScope =
    actor.role === ROLES.ADMIN
      ? eq(gymClasses.id, classId)
      : and(eq(gymClasses.id, classId), eq(gymClasses.trainerId, actor.id));
  const [cls] = await db.select({ id: gymClasses.id }).from(gymClasses).where(classScope).limit(1);
  if (!cls) throw NOT_FOUND_CLASS();
  const rows = await db
    .select({ id: bookings.id, memberEmail: users.email, status: bookings.status, createdAt: bookings.createdAt })
    .from(bookings)
    .innerJoin(users, eq(users.id, bookings.memberId))
    .where(eq(bookings.classId, cls.id))
    .orderBy(bookings.createdAt)
    .limit(500);
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}
