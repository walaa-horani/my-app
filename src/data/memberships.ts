import "server-only";
import { and, eq, gt, isNull, lte, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { memberships } from "@/db/schema";
import { assertCan, type SessionUser } from "@/lib/auth/authz";

/**
 * The single definition of a valid membership: active, not deleted, and now() inside
 * [starts_at, ends_at). Use it in every query that needs "has a valid membership".
 */
export function validMembershipWhere(): SQL {
  return and(
    eq(memberships.status, "active"),
    isNull(memberships.deletedAt),
    lte(memberships.startsAt, sql`now()`),
    gt(memberships.endsAt, sql`now()`),
  )!;
}

export type OwnMembership = {
  id: string;
  plan: string;
  startsAt: Date;
  endsAt: Date;
  classCredits: number | null;
};

/** MEMBER: own valid membership only (scoped by member_id = session user). */
export async function getOwnValidMembership(actor: SessionUser): Promise<OwnMembership | null> {
  assertCan(actor, "membership:readOwn");
  const [row] = await db
    .select({
      id: memberships.id,
      plan: memberships.plan,
      startsAt: memberships.startsAt,
      endsAt: memberships.endsAt,
      classCredits: memberships.classCredits,
    })
    .from(memberships)
    .where(and(eq(memberships.memberId, actor.id), validMembershipWhere()))
    .limit(1);
  return row ?? null;
}
