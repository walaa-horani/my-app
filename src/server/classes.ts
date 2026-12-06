import "server-only";
import { listOwnClasses, listUpcomingClasses as listUpcomingClassesData, type ClassItem } from "@/data/classes";
import { getOwnValidMembership, type OwnMembership } from "@/data/memberships";
import { requireRole } from "@/lib/auth/authz";
import type { RequestCtx } from "@/lib/auth/types";
import { runUseCase, type Result } from "@/lib/result";

export function listMyClasses(ctx: RequestCtx): Promise<Result<ClassItem[]>> {
  return runUseCase(async () => listOwnClasses(await requireRole(ctx, "classes:listOwn")));
}

export function listUpcomingClasses(ctx: RequestCtx): Promise<Result<ClassItem[]>> {
  return runUseCase(async () => listUpcomingClassesData(await requireRole(ctx, "classes:listUpcoming")));
}

export function getMyMembership(ctx: RequestCtx): Promise<Result<OwnMembership | null>> {
  return runUseCase(async () => getOwnValidMembership(await requireRole(ctx, "membership:readOwn")));
}
