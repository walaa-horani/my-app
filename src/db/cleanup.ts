// Expired-row cleanup. Run on a schedule (cron, CI job, platform scheduler): `pnpm db:cleanup`.
// No long-running process needed; each run deletes in bounded batches and exits.
import { pool } from "@/db";
import { cleanupExpiredIdempotencyKeys } from "@/data/idempotency";
import { cleanupExpiredSessions } from "@/lib/auth/session";

async function main() {
  const sessions = await cleanupExpiredSessions();
  const keys = await cleanupExpiredIdempotencyKeys();
  console.log(`Cleanup done: ${sessions} expired sessions, ${keys} expired idempotency keys deleted.`);
}

main()
  .catch((error: unknown) => {
    console.error("Cleanup failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
