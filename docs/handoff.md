# Handoff
Branch: feat/booking-concurrency (from feat/phase-1-core 998d041; uncommitted, user commits)        Updated: 2026-12-06

## Built
- Bookings: MEMBER books, cancels and lists own bookings. Never overbooked; retries never double-book or double-charge.
- `src/data/idempotency.ts` `runIdempotent()`: key claim + work + stored response in ONE transaction; `cleanupExpiredIdempotencyKeys()`.
- `src/data/bookings.ts`: `bookClassInTx`, `cancelOwnBookingInTx`, `listOwnBookings`, `getBooking` (role-scoped WHERE), `listClassBookings`.
- `src/server/bookings.ts` use-cases. Routes: `POST /api/bookings`, `GET /api/bookings`, `GET /api/bookings/[id]`, `POST /api/bookings/[id]/cancel`.
- `/member`: Book/Cancel buttons (`idempotent-button.tsx`, one key per intent). `/trainer`: confirmed attendees per own class.

## Key decisions (why)
- **Lock scope:** `SELECT ... FOR UPDATE` on the `gym_classes` row serializes every seat change for that class. The seat count, duplicate check and insert happen under it. The membership row is locked too (credits). The locked section is a few indexed single-row statements.
- **Lock order (book and cancel):** idempotency key row → class → booking → membership. Prevents deadlocks.
- `SET LOCAL lock_timeout = '5s'`: a stuck wait becomes a retryable 409 `REQUEST_IN_PROGRESS`, not a hung request.
- **Idempotency:** `INSERT ... ON CONFLICT DO NOTHING` on unique `(user_id, operation, key)`. A concurrent duplicate blocks on the index until the first commits, then replays its stored row.
  - Same key + different payload (SHA-256 of canonical payload) → 422.
  - The work runs in a savepoint, so a domain error (`CLASS_FULL`, `NO_CREDITS`, …) rolls back only the work and is stored and replayed.
  - Auth, validation, rate-limit and internal errors are never stored.
- **Key TTL 24h.** An expired key is deleted on its next use. `pnpm db:cleanup` (cron) deletes in batches; no long-running process.
- **Credits:** `class_credits` NULL = unlimited. A booking records `credits_charged` (0/1) and `membership_id`; cancel refunds exactly that, once. Cancel is refused once the class has started (no refund for attended classes).
- Book/cancel are MEMBER-only (no on-behalf booking). Reads: MEMBER own, TRAINER own classes, ADMIN all. Foreign ids → same 404 as missing.
- Replayed bodies come from `jsonb`: deep-equal to the original, but key order can differ. Responses carry `Idempotent-Replayed: true`.
- Redis is used only for the per-user rate limit (30/min, book+cancel), never for capacity.

## Files touched
- New: `src/data/{bookings,idempotency}.ts`, `src/server/bookings.ts`, `src/actions/bookings.ts`, `src/lib/http.ts`, `src/app/api/bookings/**`, `src/app/member/idempotent-button.tsx`, `tests/bookings/*`, `drizzle/0001_flippant_ink.sql` + meta.
- Modified: `src/db/schema.ts`, `src/lib/result.ts` (booking error codes), `src/lib/auth/authz.ts` (booking permissions), `src/db/cleanup.ts`, `src/app/{member,trainer}/page.tsx`.

## Env vars / migrations added
- No new env vars. (Local `.env` still uses Postgres 5433 / Redis 6381.)
- Migration `0001_flippant_ink.sql` (applied to dev `gym`):
  - `bookings`: partial unique `(class_id, member_id) WHERE status='confirmed'`, index `(member_id, created_at)`, CHECKs on cancelled_at/status and credits_charged.
  - `idempotency_keys`: unique `(user_id, operation, key)`, index `expires_at`.
  - Enums `booking_status`, `idempotency_operation`.

## Checks (run 2026-12-06 on this branch, working tree)
- lint: PASS / typecheck: PASS / test: PASS (12 files, 89 tests, real Postgres + Redis) / `next build`: PASS.
- **Mutation check:** with the class `FOR UPDATE` removed, the concurrency tests FAIL (10 booked into 3 seats, 11 into 1). Restored and verified identical.
- **HTTP smoke on `next dev`:** 201 → replay 201 → 422 reused key → 400 no key → 403 no Origin → 401 anon → 404 for another member's and another trainer's booking → cancel 200 → replay 200.
- **EXPLAIN (seqscan off):** seat count = index-only scan on the partial unique; dup check same index; member list → `bookings_member_created_idx`; key lookup → `idempotency_keys_user_op_key_uq`; class lock → pkey; cleanup → `expires_at` idx.
- **security-audit:** no Critical/High (see Known gaps).

## Manual Test (`pnpm db:seed`, `pnpm dev`; Morning HIIT has 3 seats, member@ has 10 credits)
| Role | Steps | Expected |
|---|---|---|
| MEMBER | member@ → `/member` → Book "Morning HIIT" | "Booked."; credits 9; listed under My bookings |
| MEMBER | Double-click Book on another class | One booking, one credit deducted |
| MEMBER | Cancel the booking twice (two tabs) | One "Cancelled.", other "already cancelled"; credit refunded once |
| MEMBER | Fill Morning HIIT with 3 members, then a 4th books | "This class is full." (no seat numbers) |
| MEMBER | member2@ curl `GET /api/bookings/<member@'s id>` and `POST …/cancel` | 404 "Booking not found." for both |
| MEMBER | curl `POST /api/bookings` without `Idempotency-Key` / reuse a key for another class | 400 VALIDATION / 422 IDEMPOTENCY_KEY_REUSED |
| MEMBER | Repeat a POST with the same key | Same body, header `Idempotent-Replayed: true` |
| MEMBER | Body with extra `"memberId": "<other>"` | Ignored; booking belongs to the caller |
| TRAINER | trainer@ → `/trainer` | Attendee emails for own classes only |
| TRAINER | trainer2@ `GET /api/bookings/<member@'s HIIT booking>` | 404 |
| TRAINER/ADMIN | `POST /api/bookings` | 403 FORBIDDEN |
| Anon | `POST /api/bookings` | 401 |

## Known gaps
- **Low** `src/lib/http.ts:9`: the body is read fully before the 4 KB check. Fix: reject on `Content-Length` first.
- **Low** `src/data/bookings.ts:206`: trainers see attendee emails of their own classes (intended; confirm the privacy policy).
- **Low:** each member can create up to 30 key rows/min, kept 24h. Bounded by rate limit + TTL; schedule `pnpm db:cleanup`.
- Still open from Phase 1 (Medium, awaiting approval): spoofable `X-Forwarded-For` for per-IP limits (`src/lib/next-ctx.ts:13`); the seed only refuses when NODE_ENV=production (`src/db/seed.ts:26`).
- Carried over: `master` vs `main` naming, GitHub branch protection, `experimental.agentFeedback`, local `master` behind origin.

## Next step (one exact action)
User reviews `git diff` + `git status`, then commits and pushes `feat/booking-concurrency` and opens a PR into `master`.
