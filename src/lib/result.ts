import { z } from "zod";

// Shared result shape for every use-case, Server Action and Route Handler.
export const ERROR_CODES = {
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  CSRF: 403,
  NOT_FOUND: 404,
  VALIDATION: 400,
  CONFLICT: 409,
  // Bookings (409 = state conflict; messages never include seat counts or other members' data).
  CLASS_FULL: 409,
  ALREADY_BOOKED: 409,
  ALREADY_CANCELLED: 409,
  CANCEL_WINDOW_CLOSED: 409,
  NO_ACTIVE_MEMBERSHIP: 409,
  NO_CREDITS: 409,
  // Idempotency.
  REQUEST_IN_PROGRESS: 409,
  IDEMPOTENCY_KEY_REUSED: 422,
  RATE_LIMITED: 429,
  INTERNAL: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export type AppErrorBody = {
  code: ErrorCode;
  message: string;
  fields?: Record<string, string[]>;
};

export type Result<T> = { ok: true; data: T } | { ok: false; error: AppErrorBody };

/** Expected, client-safe failure. Its message is shown to the client as-is. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly fields?: Record<string, string[]>;

  constructor(code: ErrorCode, message: string, fields?: Record<string, string[]>) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.fields = fields;
  }
}

export const ok = <T>(data: T): Result<T> => ({ ok: true, data });

export function fail(code: ErrorCode, message: string, fields?: Record<string, string[]>): Result<never> {
  return { ok: false, error: fields ? { code, message, fields } : { code, message } };
}

export function httpStatusOf(result: Result<unknown>): number {
  return result.ok ? 200 : ERROR_CODES[result.error.code];
}

/** Zod parse at the boundary; throws a VALIDATION AppError with field errors. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const { fieldErrors, formErrors } = z.flattenError(parsed.error);
    const fields: Record<string, string[]> = {};
    for (const [key, messages] of Object.entries(fieldErrors)) {
      if (Array.isArray(messages) && messages.length > 0) fields[key] = messages as string[];
    }
    if (formErrors.length > 0) fields._form = formErrors;
    throw new AppError("VALIDATION", "Invalid input.", fields);
  }
  return parsed.data;
}

/**
 * Runs a use-case body and converts errors to the shared result shape.
 * Unknown errors are logged server-side (message only) and returned as a generic INTERNAL.
 */
export async function runUseCase<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return ok(await fn());
  } catch (error) {
    if (error instanceof AppError) return fail(error.code, error.message, error.fields);
    console.error("[use-case] unexpected error:", error instanceof Error ? error.message : "unknown");
    return fail("INTERNAL", "Something went wrong. Please try again.");
  }
}
