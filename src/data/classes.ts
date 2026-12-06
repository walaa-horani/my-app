import "server-only";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { db } from "@/db";
import { gymClasses } from "@/db/schema";
import { assertCan, type SessionUser } from "@/lib/auth/authz";

export type ClassItem = {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  capacity: number;
  status: "scheduled" | "cancelled";
};

const classColumns = {
  id: gymClasses.id,
  title: gymClasses.title,
  startsAt: gymClasses.startsAt,
  endsAt: gymClasses.endsAt,
  capacity: gymClasses.capacity,
  status: gymClasses.status,
};

/** TRAINER: own classes only (trainer_id = session user). Uses gym_classes_trainer_starts_idx. */
export async function listOwnClasses(actor: SessionUser): Promise<ClassItem[]> {
  assertCan(actor, "classes:listOwn");
  return db
    .select(classColumns)
    .from(gymClasses)
    .where(and(eq(gymClasses.trainerId, actor.id), gt(gymClasses.endsAt, sql`now() - interval '30 days'`)))
    .orderBy(asc(gymClasses.startsAt))
    .limit(200);
}

/** Any signed-in role: scheduled classes that have not started. Uses gym_classes_starts_at_idx. */
export async function listUpcomingClasses(actor: SessionUser): Promise<ClassItem[]> {
  assertCan(actor, "classes:listUpcoming");
  return db
    .select(classColumns)
    .from(gymClasses)
    .where(and(gt(gymClasses.startsAt, sql`now()`), eq(gymClasses.status, "scheduled")))
    .orderBy(asc(gymClasses.startsAt))
    .limit(100);
}
