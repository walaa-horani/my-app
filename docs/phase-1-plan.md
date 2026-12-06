# Phase 1: Core schema, auth, RBAC (approved plan)

Source: user's Phase 1 spec + plan approved 2026-12-06. Follow `CLAUDE.md` and `.claude/rules/` strictly.
Work only on `feat/phase-1-core`. Look up current Drizzle, Next.js 16.5 (`node_modules/next/dist/docs/`) and Zod 4 docs before using their APIs.
Pages stay minimal: sign-in, register, one protected page per role. Effort goes to logic and security.

> **Scope change (2026-12-06, user decision):** bookings moved out of Phase 1 into `feat/booking-concurrency`:
> the `bookings` table and its indexes, book/cancel/list-bookings ops, trainer "class bookings", and
> `GET /api/bookings/[id]`. That branch adds idempotency keys and membership credits
> (`memberships.class_credits` already exists here). Everything else below was built on `feat/phase-1-core`.

## Steps
1. `docker compose up -d`; copy `.env.example` to `.env`.
2. `src/lib/env.ts`: Zod env (DATABASE_URL, REDIS_URL optional, NODE_ENV, APP_ORIGIN). Only place that reads `process.env`.
3. `src/db/schema.ts` + `src/db/index.ts` (node-postgres `pg` Pool). `pnpm db:generate` then `pnpm db:migrate`. Never edit `drizzle/`.
4. `src/lib/auth/`: password (argon2id + dummy hash), session, csrf, roles, authz.
5. `src/lib/redis/`: key helper, rate limiter (Redis INCR+EXPIRE atomically, bounded in-memory fallback).
6. `src/data/`: users, memberships, classes, bookings. Every fn takes `SessionUser`, scopes in WHERE.
7. `src/server/`: use-cases taking explicit `RequestCtx` (token, origin, host, ip) so tests run without Next.
8. Thin Server Actions + one Route Handler (`/api/bookings/[id]` GET) adapt `cookies()`/`headers()` to `RequestCtx`.
9. Pages: sign-in, register, `/admin`, `/trainer`, `/member`.
10. Dev seed `src/db/seed.ts` (one user per role + sample data), refuses when NODE_ENV=production.
11. Vitest on real Postgres. EXPLAIN hot queries. lint/typecheck/test. security-audit, fix Critical/High. feature-handoff.

## Schema (DB-enforced)
- uuid PKs (`defaultRandom`), `timestamptz` everywhere.
- **users**: email, password_hash (argon2id only), role enum ADMIN/TRAINER/MEMBER default MEMBER, status enum active/disabled default active. Unique B-Tree on `lower(email)`.
- **memberships**: member_id FK RESTRICT, plan enum, status enum (active/cancelled/expired), starts_at, ends_at, CHECK ends_at > starts_at. Partial unique `(member_id) WHERE status='active'`. Validity = status active AND starts_at <= now() AND ends_at > now(), one SQL helper.
- **gym_classes**: trainer_id FK RESTRICT, title, starts_at/ends_at CHECK, capacity CHECK > 0, status scheduled/cancelled.
- **bookings**: member_id FK RESTRICT, class_id FK RESTRICT, status confirmed/cancelled, created_at, cancelled_at. Partial unique `(class_id, member_id) WHERE status='confirmed'`. No cascades that delete history.
- **sessions**: user_id FK CASCADE (auth state, not history), token_hash UNIQUE, expires_at, created_at, last_seen_at.
- Indexes, each with a one-line comment naming its query, no others:
  - login: unique `lower(email)`
  - member's active membership: the partial unique on memberships
  - member's bookings: `(member_id, created_at)`
  - upcoming classes: `(starts_at)`
  - trainer's classes: `(trainer_id, starts_at)`
  - confirmed count per class: partial unique on bookings (leading class_id)
  - sessions: token_hash unique (lookup), `(expires_at)` cleanup, `(user_id)` revoke-all

## Auth
- Token `randomBytes(32)` base64url in cookie; DB stores SHA-256 hex only. No JWT, nothing in localStorage.
- Cookie: HttpOnly, Secure in prod, SameSite=Lax, Path=/, explicit expires (7 days).
- Rotate on login (delete presented session, create new). Logout deletes row + clears cookie.
- Admin disable user or change role: update + delete all their sessions in one transaction.
- Expired session rejected and deleted; `cleanupExpiredSessions()`.
- Login: rate limit per IP + lower(email) first; unknown/disabled user verifies against dummy hash (same timing path); one generic error.
- CSRF: `assertSameOrigin` on every mutating action/handler. Reject missing Origin (Next's built-in Server Action check skips requests with no Origin).
- Register: Zod schema has no role field; insert hardcodes MEMBER.

## AuthZ
- `src/lib/auth/authz.ts`: `ROLES` constants, `requireSession()`, `requireRole()`, `can(user, action, resource)`. No inline role strings elsewhere.
- Order everywhere: authenticate, authorize, Zod-validate, execute, minimal DTO. Shared result `{ ok, data } | { ok: false, error: { code, message, fields? } }` in `src/lib/result.ts`.
- MEMBER: own rows (`member_id = session.userId`). TRAINER: own classes + their bookings. ADMIN: all. Ownership in WHERE, never fetch-then-compare. Foreign and missing IDs return the same 404.
- Phase 1 ops: admin list users / set role / set status; trainer list own classes / class bookings; member own membership / own bookings / book class (transaction, `SELECT ... FOR UPDATE` on class, capacity + valid membership) / cancel own booking.

## Tests (`tests/`, real Postgres from compose, no mocks for auth/authz)
- globalSetup creates `gym_test` DB and runs migrations; truncate between tests.
- `authz-matrix`: every protected op x ADMIN/TRAINER/MEMBER/anonymous.
- `idor`: member A vs B read/change, trainer vs other trainer's class, foreign IDs -> 404.
- `session`: cookie flags, only hash stored, rotation, logout/disable/role change invalidate, expired rejected.
- `login`: no enumeration (same response, same verify path), rate limit (Redis and fallback), register cannot set role.
- `constraints`: DB rejects 2nd active membership, duplicate confirmed booking, capacity <= 0, end <= start, case-variant email (PG codes 23505/23514).
- Skip UI, snapshot, trivial CRUD tests.

## Definition of done
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass, real results reported.
- EXPLAIN results for hot queries in handoff (small tables may seq-scan; also check with `SET enable_seqscan=off`).
- security-audit: no Critical/High left. feature-handoff updates `docs/handoff.md`.
- Do not commit or push; the user commits.
