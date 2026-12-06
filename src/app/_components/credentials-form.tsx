"use client";

import { useActionState } from "react";
import type { FormState } from "@/actions/form-state";

type Props = {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  submitLabel: string;
  passwordAutoComplete: "current-password" | "new-password";
};

export function CredentialsForm({ action, submitLabel, passwordAutoComplete }: Props) {
  const [state, formAction, pending] = useActionState(action, null);
  const fields = state && !state.ok ? state.error.fields : undefined;

  return (
    <form action={formAction} className="flex flex-col gap-3 max-w-sm">
      <label className="flex flex-col gap-1">
        Email
        <input name="email" type="email" autoComplete="email" required className="border rounded px-2 py-1" />
        {fields?.email && <span className="text-sm text-red-600">{fields.email[0]}</span>}
      </label>
      <label className="flex flex-col gap-1">
        Password
        <input
          name="password"
          type="password"
          autoComplete={passwordAutoComplete}
          required
          className="border rounded px-2 py-1"
        />
        {fields?.password && <span className="text-sm text-red-600">{fields.password[0]}</span>}
      </label>
      <button type="submit" disabled={pending} className="border rounded px-3 py-1">
        {pending ? "Please wait…" : submitLabel}
      </button>
      {state && !state.ok && (
        <p role="alert" className="text-sm text-red-600">
          {state.error.message}
        </p>
      )}
    </form>
  );
}
