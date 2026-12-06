"use client";

import { useActionState, useRef } from "react";
import type { FormState } from "@/actions/form-state";

// Errors after which the same intent may be retried with the SAME key.
const RETRY_SAME_KEY = new Set(["REQUEST_IN_PROGRESS", "INTERNAL", "RATE_LIMITED"]);

type Props = {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  fieldName: "classId" | "bookingId";
  fieldValue: string;
  label: string;
};

/**
 * One idempotency key per user intent: created on first submit, reused if the request fails in a
 * retryable way (or throws, e.g. network error), replaced once a final result arrives.
 */
export function IdempotentButton({ action, fieldName, fieldValue, label }: Props) {
  const keyRef = useRef<string | null>(null);
  const [state, formAction, pending] = useActionState(async (prev: FormState, formData: FormData) => {
    keyRef.current ??= crypto.randomUUID();
    formData.set("idempotencyKey", keyRef.current);
    const result = await action(prev, formData);
    if (!result || result.ok || !RETRY_SAME_KEY.has(result.error.code)) keyRef.current = null;
    return result;
  }, null);

  return (
    <form action={formAction} className="inline-flex items-center gap-2">
      <input type="hidden" name={fieldName} value={fieldValue} />
      <button type="submit" disabled={pending} className="border rounded px-2 text-sm">
        {pending ? "…" : label}
      </button>
      {state && (
        <span role="status" className={`text-sm ${state.ok ? "text-green-700" : "text-red-600"}`}>
          {state.ok ? state.data.message : state.error.message}
        </span>
      )}
    </form>
  );
}
