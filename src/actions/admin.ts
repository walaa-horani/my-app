"use server";

import { revalidatePath } from "next/cache";
import { getRequestCtx } from "@/lib/next-ctx";
import { ok } from "@/lib/result";
import { setUserRole, setUserStatus } from "@/server/admin";
import type { FormState } from "./form-state";

// The target userId is the subject of an ADMIN-only operation (checked in the use-case),
// not the actor's identity, which always comes from the session.

export async function setUserRoleAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await getRequestCtx();
  const result = await setUserRole(ctx, { userId: formData.get("userId"), role: formData.get("role") });
  if (!result.ok) return result;
  revalidatePath("/admin");
  return ok({ message: "Role updated. The user was signed out." });
}

export async function setUserStatusAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await getRequestCtx();
  const result = await setUserStatus(ctx, { userId: formData.get("userId"), status: formData.get("status") });
  if (!result.ok) return result;
  revalidatePath("/admin");
  return ok({ message: "Status updated. The user was signed out." });
}
