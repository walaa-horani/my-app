import type { Result } from "@/lib/result";

/** State returned by form actions to `useActionState`: the shared result shape, or null before submit. */
export type FormState = Result<{ message: string }> | null;
