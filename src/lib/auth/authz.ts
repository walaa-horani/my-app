import "server-only";
import { AppError } from "@/lib/result";
import { ROLES, type Role } from "./roles";
import { validateSessionToken } from "./session";
import type { RequestCtx, SessionUser } from "./types";

export { ROLES, type Role } from "./roles";
export type { RequestCtx, SessionUser } from "./types";

/** Every protected operation and the roles allowed to perform it. Ownership is enforced in queries. */
const PERMISSIONS = {
  "users:list": [ROLES.ADMIN],
  "users:setRole": [ROLES.ADMIN],
  "users:setStatus": [ROLES.ADMIN],
  "classes:listOwn": [ROLES.TRAINER],
  "classes:listUpcoming": [ROLES.ADMIN, ROLES.TRAINER, ROLES.MEMBER],
  "membership:readOwn": [ROLES.MEMBER],
} as const satisfies Record<string, readonly Role[]>;

export type Action = keyof typeof PERMISSIONS;

export function rolesFor(action: Action): readonly Role[] {
  return PERMISSIONS[action];
}

export function can(user: SessionUser, action: Action): boolean {
  return (PERMISSIONS[action] as readonly Role[]).includes(user.role);
}

/** Data-layer guard: defense in depth on top of the use-case's requireRole. */
export function assertCan(user: SessionUser, action: Action): void {
  if (!can(user, action)) throw new AppError("FORBIDDEN", "You do not have access to this resource.");
}

export async function requireSession(ctx: Pick<RequestCtx, "sessionToken">): Promise<SessionUser> {
  const user = await validateSessionToken(ctx.sessionToken);
  if (!user) throw new AppError("UNAUTHENTICATED", "Please sign in.");
  return user;
}

/** Authenticates, then checks the role is allowed for the action. The single entry point for authz. */
export async function requireRole(ctx: Pick<RequestCtx, "sessionToken">, action: Action): Promise<SessionUser> {
  const user = await requireSession(ctx);
  assertCan(user, action);
  return user;
}
