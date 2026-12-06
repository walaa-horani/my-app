import "server-only";
import { z } from "zod";
import { listUsers as listUsersData, setUserRole as setUserRoleData, setUserStatus as setUserStatusData, type UserListItem } from "@/data/users";
import { requireRole } from "@/lib/auth/authz";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { ROLES, USER_STATUSES } from "@/lib/auth/roles";
import type { RequestCtx } from "@/lib/auth/types";
import { parseInput, runUseCase, type Result } from "@/lib/result";

const setRoleSchema = z.object({
  userId: z.uuid(),
  role: z.enum([ROLES.ADMIN, ROLES.TRAINER, ROLES.MEMBER]),
});

const setStatusSchema = z.object({
  userId: z.uuid(),
  status: z.enum([USER_STATUSES.ACTIVE, USER_STATUSES.DISABLED]),
});

export function listUsers(ctx: RequestCtx): Promise<Result<UserListItem[]>> {
  return runUseCase(async () => {
    const actor = await requireRole(ctx, "users:list");
    return listUsersData(actor);
  });
}

export function setUserRole(ctx: RequestCtx, input: unknown): Promise<Result<UserListItem>> {
  return runUseCase(async () => {
    assertSameOrigin(ctx);
    const actor = await requireRole(ctx, "users:setRole");
    const data = parseInput(setRoleSchema, input);
    return setUserRoleData(actor, data.userId, data.role);
  });
}

export function setUserStatus(ctx: RequestCtx, input: unknown): Promise<Result<UserListItem>> {
  return runUseCase(async () => {
    assertSameOrigin(ctx);
    const actor = await requireRole(ctx, "users:setStatus");
    const data = parseInput(setStatusSchema, input);
    return setUserStatusData(actor, data.userId, data.status);
  });
}
