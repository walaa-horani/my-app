import "server-only";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { assertCan, type SessionUser } from "@/lib/auth/authz";
import { ROLES, type Role, type UserStatus } from "@/lib/auth/roles";
import { revokeAllSessions } from "@/lib/auth/session";
import { AppError } from "@/lib/result";
import { isUniqueViolation } from "./pg-errors";

export type UserListItem = {
  id: string;
  email: string;
  role: Role;
  status: UserStatus;
  createdAt: Date;
};

const userListColumns = {
  id: users.id,
  email: users.email,
  role: users.role,
  status: users.status,
  createdAt: users.createdAt,
};

/**
 * AUTH CODE ONLY: the one query that reads password_hash. Lookup by lower(email)
 * (uses users_email_lower_uq).
 */
export async function findLoginCandidate(email: string) {
  const [row] = await db
    .select({ id: users.id, passwordHash: users.passwordHash, status: users.status, role: users.role })
    .from(users)
    .where(and(sql`lower(${users.email}) = lower(${email})`, isNull(users.deletedAt)))
    .limit(1);
  return row ?? null;
}

/** Public registration. Role is hardcoded to MEMBER; nothing from the client chooses it. */
export async function insertMember(input: { email: string; passwordHash: string }): Promise<{ id: string; role: Role }> {
  try {
    const [row] = await db
      .insert(users)
      .values({ email: input.email, passwordHash: input.passwordHash, role: ROLES.MEMBER })
      .returning({ id: users.id, role: users.role });
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError("CONFLICT", "An account could not be created with these details.");
    }
    throw error;
  }
}

export async function listUsers(actor: SessionUser): Promise<UserListItem[]> {
  assertCan(actor, "users:list");
  return db.select(userListColumns).from(users).where(isNull(users.deletedAt)).orderBy(asc(users.createdAt)).limit(500);
}

function assertNotSelf(actor: SessionUser, targetUserId: string) {
  if (actor.id === targetUserId) {
    throw new AppError("CONFLICT", "You cannot change your own role or status.");
  }
}

/** Changes a role and revokes all of the user's sessions in one transaction. */
export async function setUserRole(actor: SessionUser, targetUserId: string, role: Role): Promise<UserListItem> {
  assertCan(actor, "users:setRole");
  assertNotSelf(actor, targetUserId);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(users)
      .set({ role, updatedAt: sql`now()` })
      .where(and(eq(users.id, targetUserId), isNull(users.deletedAt)))
      .returning(userListColumns);
    if (!row) throw new AppError("NOT_FOUND", "User not found.");
    await revokeAllSessions(targetUserId, tx);
    return row;
  });
}

/** Changes status and revokes all of the user's sessions in one transaction. */
export async function setUserStatus(actor: SessionUser, targetUserId: string, status: UserStatus): Promise<UserListItem> {
  assertCan(actor, "users:setStatus");
  assertNotSelf(actor, targetUserId);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(users)
      .set({ status, updatedAt: sql`now()` })
      .where(and(eq(users.id, targetUserId), isNull(users.deletedAt)))
      .returning(userListColumns);
    if (!row) throw new AppError("NOT_FOUND", "User not found.");
    await revokeAllSessions(targetUserId, tx);
    return row;
  });
}
