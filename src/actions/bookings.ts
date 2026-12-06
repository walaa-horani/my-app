"use server";

import { revalidatePath } from "next/cache";
import { getRequestCtx } from "@/lib/next-ctx";
import { ok } from "@/lib/result";
import { bookClass, cancelBooking } from "@/server/bookings";
import type { FormState } from "./form-state";

// The idempotency key is generated in the browser per booking intent and reused on retries.

export async function bookClassAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await getRequestCtx();
  const result = await bookClass(ctx, {
    idempotencyKey: formData.get("idempotencyKey"),
    classId: formData.get("classId"),
  });
  if (!result.body.ok) return result.body;
  revalidatePath("/member");
  return ok({ message: "Booked." });
}

export async function cancelBookingAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await getRequestCtx();
  const result = await cancelBooking(ctx, {
    idempotencyKey: formData.get("idempotencyKey"),
    bookingId: formData.get("bookingId"),
  });
  if (!result.body.ok) return result.body;
  revalidatePath("/member");
  return ok({ message: "Cancelled." });
}
