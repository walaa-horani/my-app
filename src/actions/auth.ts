"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { HOME_BY_ROLE } from "@/lib/auth/roles";
import { SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";
import { getRequestCtx } from "@/lib/next-ctx";
import { login, logout, register } from "@/server/auth";
import type { FormState } from "./form-state";

// Thin adapters: whitelist form fields, call the use-case, translate the result.

export async function signInAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await getRequestCtx();
  const result = await login(ctx, { email: formData.get("email"), password: formData.get("password") });
  if (!result.ok) return result;

  (await cookies()).set(SESSION_COOKIE, result.data.token, sessionCookieOptions(result.data.expiresAt));
  redirect(HOME_BY_ROLE[result.data.role]);
}

export async function registerAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await getRequestCtx();
  const result = await register(ctx, { email: formData.get("email"), password: formData.get("password") });
  if (!result.ok) return result;
  redirect("/sign-in?registered=1");
}

export async function signOutAction(): Promise<void> {
  const ctx = await getRequestCtx();
  await logout(ctx);
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/sign-in");
}
