import { randomUUID } from "node:crypto";
import { and, count, eq } from "drizzle-orm";
import { db } from "@/db";
import { bookings, idempotencyKeys, memberships } from "@/db/schema";
import { ROLES } from "@/lib/auth/roles";
import { createClass, createMembership, signedIn } from "../helpers";

export const newKey = () => randomUUID();

/** A signed-in MEMBER with a valid membership (credits: number, or null = unlimited). */
export async function memberWith(credits: number | null = 5) {
  const member = await signedIn(ROLES.MEMBER);
  const membership = await createMembership(member.user.id, { classCredits: credits });
  return { ...member, membership };
}

export async function trainerWithClass(capacity = 10) {
  const trainer = await signedIn(ROLES.TRAINER);
  const cls = await createClass(trainer.user.id, { capacity });
  return { trainer, cls };
}

export async function creditsOf(membershipId: string): Promise<number | null> {
  const [row] = await db
    .select({ credits: memberships.classCredits })
    .from(memberships)
    .where(eq(memberships.id, membershipId));
  return row.credits;
}

export async function confirmedCount(classId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(bookings)
    .where(and(eq(bookings.classId, classId), eq(bookings.status, "confirmed")));
  return row.n;
}

export async function bookingRows(classId: string) {
  return db.select().from(bookings).where(eq(bookings.classId, classId));
}

export async function keyRowCount(): Promise<number> {
  const [row] = await db.select({ n: count() }).from(idempotencyKeys);
  return row.n;
}
