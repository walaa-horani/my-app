import "server-only";
import { createHash } from "node:crypto";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { idempotencyKeys, idempotencyOperation } from "@/db/schema";
import { AppError, ERROR_CODES, type ErrorCode, type Result } from "@/lib/result";
import { PG_LOCK_NOT_AVAILABLE, pgErrorCode } from "./pg-errors";

/** Keys are honoured for 24h: long enough for client retries, short enough to keep the table small. */
export const IDEMPOTENCY_KEY_TTL_SECONDS = 24 * 60 * 60;
/** Max wait for a row lock (same key in flight, or a busy class) before a retryable 409. */
const LOCK_TIMEOUT = sql.raw(`'5s'`);

export type IdempotentOperation = (typeof idempotencyOperation.enumValues)[number];

export type IdempotentResponse<T> = { status: number; body: Result<T>; replayed: boolean };

/** Domain outcomes that are stored and replayed. Auth, validation, rate-limit and internal errors never are. */
const REPLAYABLE_ERRORS: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  "NOT_FOUND",
  "CLASS_FULL",
  "ALREADY_BOOKED",
  "ALREADY_CANCELLED",
  "CANCEL_WINDOW_CLOSED",
  "NO_ACTIVE_MEMBERSHIP",
  "NO_CREDITS",
]);

/** SHA-256 of the operation + canonical (sorted-key) payload. */
export function hashRequest(operation: IdempotentOperation, payload: Record<string, string>): string {
  const canonical = JSON.stringify([operation, Object.keys(payload).sort().map((k) => [k, payload[k]])]);
  return createHash("sha256").update(canonical).digest("hex");
}

type RunOptions<T> = {
  userId: string;
  operation: IdempotentOperation;
  key: string;
  requestHash: string;
  successStatus: number;
  /** The operation. Runs inside a savepoint of the same transaction as the key. */
  work: (tx: Tx) => Promise<T>;
  /** Maps driver errors (e.g. a unique violation) to a domain error, so it is stored like any other outcome. */
  mapError?: (error: unknown) => AppError | null;
};

/**
 * Exactly-once execution per (user, operation, key), in ONE transaction:
 * 1. Drop this key's row if it expired.
 * 2. Claim the key: INSERT ... ON CONFLICT DO NOTHING. A concurrent request with the same key blocks on
 *    the unique index until the first commits (then replays) or rolls back (then executes itself).
 * 3. Run the work in a savepoint. A domain error rolls back only the work; it is then stored like a success.
 * 4. Store status + body on the key row and commit together with the work.
 */
export async function runIdempotent<T>(opts: RunOptions<T>): Promise<IdempotentResponse<T>> {
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`set local lock_timeout = ${LOCK_TIMEOUT}`);
      const sameKey = and(
        eq(idempotencyKeys.userId, opts.userId),
        eq(idempotencyKeys.operation, opts.operation),
        eq(idempotencyKeys.key, opts.key),
      );

      await tx.delete(idempotencyKeys).where(and(sameKey, lte(idempotencyKeys.expiresAt, sql`now()`)));

      const claimed = await tx
        .insert(idempotencyKeys)
        .values({
          userId: opts.userId,
          operation: opts.operation,
          key: opts.key,
          requestHash: opts.requestHash,
          expiresAt: sql`now() + make_interval(secs => ${IDEMPOTENCY_KEY_TTL_SECONDS})`,
        })
        .onConflictDoNothing({ target: [idempotencyKeys.userId, idempotencyKeys.operation, idempotencyKeys.key] })
        .returning({ id: idempotencyKeys.id });

      if (claimed.length === 0) {
        const [existing] = await tx
          .select({
            requestHash: idempotencyKeys.requestHash,
            responseStatus: idempotencyKeys.responseStatus,
            responseBody: idempotencyKeys.responseBody,
          })
          .from(idempotencyKeys)
          .where(sameKey)
          .limit(1);
        if (!existing || existing.responseStatus === null || existing.responseBody === null) {
          throw new AppError("REQUEST_IN_PROGRESS", "This request is still being processed. Retry with the same Idempotency-Key.");
        }
        if (existing.requestHash !== opts.requestHash) {
          throw new AppError("IDEMPOTENCY_KEY_REUSED", "This Idempotency-Key was already used for a different request.");
        }
        return { status: existing.responseStatus, body: existing.responseBody as Result<T>, replayed: true };
      }

      let status: number;
      let body: Result<T>;
      try {
        const data = await tx.transaction((sp) => opts.work(sp));
        status = opts.successStatus;
        body = { ok: true, data };
      } catch (error) {
        const domain = error instanceof AppError ? error : (opts.mapError?.(error) ?? null);
        if (!domain || !REPLAYABLE_ERRORS.has(domain.code)) throw error;
        status = ERROR_CODES[domain.code];
        body = { ok: false, error: { code: domain.code, message: domain.message } };
      }

      await tx
        .update(idempotencyKeys)
        .set({ responseStatus: status, responseBody: body })
        .where(eq(idempotencyKeys.id, claimed[0].id));
      return { status, body, replayed: false };
    });
  } catch (error) {
    if (pgErrorCode(error) === PG_LOCK_NOT_AVAILABLE) {
      throw new AppError("REQUEST_IN_PROGRESS", "The request could not be completed right now. Retry with the same Idempotency-Key.");
    }
    throw error;
  }
}

/** Deletes expired keys in bounded batches. Run from `pnpm db:cleanup` (cron); requests also drop their own. */
export async function cleanupExpiredIdempotencyKeys(batchSize = 1000): Promise<number> {
  let total = 0;
  for (;;) {
    const expired = db
      .select({ id: idempotencyKeys.id })
      .from(idempotencyKeys)
      .where(lte(idempotencyKeys.expiresAt, sql`now()`))
      .limit(batchSize);
    const deleted = await db
      .delete(idempotencyKeys)
      .where(inArray(idempotencyKeys.id, expired))
      .returning({ id: idempotencyKeys.id });
    total += deleted.length;
    if (deleted.length < batchSize) return total;
  }
}
