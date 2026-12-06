# Handoff
Branch: feat/phase-1-core (uncommitted; user commits)        Updated: 2026-12-06

## Built (Phase 1 core, bookings excluded by user decision)
- `src/lib/env.ts` Zod env (only `process.env` reader). `src/lib/result.ts` shared `{ok,data}|{ok:false,error}`, `AppError`, `parseInput`, `runUseCase`.
- Schema `src/db/schema.ts`: users (role/status enums, soft delete, unique `lower(email)` where not deleted), sessions, memberships (`class_credits` NULL = unlimited, one active per member), gym_classes. CHECKs on periods, capacity, credits.
- Auth `src/lib/auth/`: argon2id + dummy hash, opaque DB sessions (SHA-256 hash stored, 7d, rotate on login, revoke-all on role/status change), `assertSameOrigin`, `authz.ts` (`ROLES`, `PERMISSIONS`, `requireRole(ctx, action)`, `assertCan`).
- Redis `src/lib/redis/`: `redisKey`/`rateLimitKey` (ip/email hashed), Lua INCR+PEXPIRE fixed window, bounded in-memory fallback.
- `src/data/` users, memberships (`validMembershipWhere()`), classes: actor-scoped. `src/server/` use-cases take `RequestCtx`. `src/actions/` thin Server Actions. Pages: `/sign-in`, `/register`, `/admin`, `/trainer`, `/member`. `pnpm db:seed`, `pnpm db:cleanup`.

## Key decisions (why)
- Use-cases take explicit `RequestCtx` (token, origin, ip): tests run on real Postgres without Next.
- Session reads are inside `<Suspense>`: `cacheComponents: true` requires it. No `use cache` on auth.
- Missing Origin is rejected (Next's action check skips it). Origin compared to `APP_ORIGIN`.
- Register strips unknown keys (form posts carry extra fields), insert hardcodes MEMBER.
- Admin cannot change own role/status. The target userId/role are inputs of an ADMIN-only op, never the actor.
- Redis down: per-process limiter still enforces limits (not fail-open). Full map: fail closed.
- `drizzle.config.ts`: default import of `@next/env` was undefined under drizzle-kit; now named import.

## Files touched
- New: `src/{lib,db,data,server,actions}/**`, `src/app/{_components,admin,member,register,sign-in,trainer}/**`, `drizzle/0000_*`, `tests/**`.
- Modified: `src/app/{layout,page}.tsx`, `package.json` (db:seed, db:cleanup), `vitest.config.ts`, `drizzle.config.ts`, `docs/phase-1-plan.md`.

## Env vars / migrations added
- No new env vars. Local `.env` (gitignored) moved to Postgres **5433** / Redis **6381**: 5432/6379 belong to another project's containers.
- Migration `drizzle/0000_careless_mole_man.sql` (applied to dev `gym`; tests auto-create `gym_test` and migrate).
- Dev seed users `admin@ trainer@ trainer2@ member@ member2@gym.local`, password `gym-dev-password` (dev only).

## Checks (run 2026-12-06, feat/phase-1-core, working tree)
- lint: PASS / typecheck: PASS / test: PASS (7 files, 60 tests, real Postgres + Redis) / `next build`: PASS.
- EXPLAIN (seqscan off): login → `users_email_lower_uq`; session → `sessions_token_hash_uq`; revoke-all → `sessions_user_id_idx`; cleanup → `sessions_expires_at_idx`; membership → `memberships_one_active_per_member_uq`; upcoming → `gym_classes_starts_at_idx`; trainer → `gym_classes_trainer_starts_idx`.
- security-audit: no Critical/High. 2 Medium + 3 Low open (see Known gaps).

## Manual Test (`pnpm db:seed`, `pnpm dev`, http://localhost:3000)
| Role | Steps | Expected |
|---|---|---|
| Anon | Open `/admin`, `/trainer`, `/member` | Redirect to `/sign-in` |
| Anon | `/register` with a new email + 10+ char password | Redirect to `/sign-in`; new user is MEMBER |
| Anon | Register POST with an extra `role=ADMIN` field (devtools) | Account created as MEMBER |
| Anon | Sign in with an unknown email, then a wrong password | Same "Invalid email or password." for both |
| Anon | 6 wrong logins for one email | 6th: "Too many attempts…" |
| ADMIN | Sign in admin@ → `/admin`; set member2@ role to TRAINER | Saved; member2@'s open session is signed out |
| ADMIN | Disable member@ while member@ is signed in elsewhere | member@ is redirected to sign-in on next request |
| ADMIN | Change own role/status | "You cannot change your own role or status." |
| TRAINER | trainer@ → `/trainer` | Only Morning HIIT + Strength 101 (not trainer2@'s Yoga) |
| TRAINER | Open `/admin` | "You do not have access to this page." |
| MEMBER | member@ → `/member` | class_pack, 10 credits, upcoming classes |
| MEMBER | Open `/admin` or `/trainer` | Access message, no data |

## Known gaps (audit findings; fixes proposed, awaiting approval)
- **Medium** `src/lib/next-ctx.ts:13`: IP comes from the client-spoofable `X-Forwarded-For`. Rotating it bypasses the per-IP login/register limits (argon2 CPU cost, credential stuffing across emails). Without a proxy every request lands in one "unknown" bucket (`src/server/auth.ts:42,58`). Fix: `TRUST_PROXY` env flag; skip the IP limit when the IP is unknown.
- **Medium** `src/db/seed.ts:26`: the seed refuses only when NODE_ENV is exactly `production`; an unset NODE_ENV on a real DB would create known-password admins. Fix: also refuse unless the DATABASE_URL host is localhost/127.0.0.1.
- **Low** `src/server/auth.ts:59`: the per-email limit lets anyone lock a user out for 15 min (accepted tradeoff).
- **Low** `src/data/users.ts:50`: register CONFLICT reveals that an email exists (no email flow to hide it).
- **Low** `src/lib/redis/rate-limit.ts:66`: the fallback limit is per instance, so N instances allow N× the attempts.
- Carried over: `master` vs `main` naming undecided; GitHub branch protection unconfirmed; `experimental.agentFeedback` still on; local `master` behind origin.

## Next step (one exact action)
User commits + pushes `feat/phase-1-core`. Then: `git switch -c feat/booking-concurrency --no-track` and implement Stage B of the approved plan (`~/.claude/plans/jolly-enchanting-wall-of-*.md`).
