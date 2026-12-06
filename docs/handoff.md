# Handoff
Branch: feat/phase-1-core (created from origin/master e06064b, no upstream yet)        Updated: 2026-12-06

## Built (project setup, no app features yet)
- Next.js 16.5 app (create-next-app) moved to `src/app/`; `@/*` alias -> `src/*`. Repo root: `c:\dev\gym2\my-app`.
- Agent config: `CLAUDE.md`, `.claude/rules/` (database, api-and-actions, redis), `.claude/skills/` (feature-handoff, security-audit), `.claude/hooks/block-main-git.mjs` + `.claude/settings.json` (blocks git commit/push/merge on main/master and pushes targeting them).
- Deps: drizzle-orm, pg, zod 4, @node-rs/argon2, ioredis, server-only; dev: drizzle-kit, vitest 5, tsx, @types/pg, @next/env. pnpm 12.26.0, Node >= 24.
- Scripts: lint, typecheck, test, db:generate, db:migrate.
- `docker-compose.yml`: Postgres 18 + Redis 8, ports bound to 127.0.0.1. `.env.example`.
- `drizzle.config.ts` (schema `src/db/schema.ts`, out `drizzle/`), `vitest.config.ts` (`tests/**/*.test.ts`, serial files).
- CI `.github/workflows/ci.yml`: on PR and push to main/master; Postgres + Redis services; frozen install, typegen, lint, typecheck, test. Merged via PR #1.

## Key decisions (why)
- Opaque DB sessions over JWT: revocable on disable/role change.
- `@node-rs/argon2`: prebuilt binaries, no node-gyp on Windows.
- pnpm `allowBuilds` only for esbuild (`pnpm-workspace.yaml`); other install scripts stay blocked.
- Hook is a Node script, not bash: no jq dependency on Windows.
- CI runs `next typegen` first: `.next/` and `next-env.d.ts` are gitignored but typecheck needs them.
- Feature branches are created with `--no-track` so a bare `git push` cannot target master.

## Files touched
- package.json, pnpm-lock.yaml, pnpm-workspace.yaml, tsconfig.json, .gitignore
- drizzle.config.ts, vitest.config.ts, docker-compose.yml, .env.example, .github/workflows/ci.yml
- CLAUDE.md, .claude/**, docs/handoff.md, docs/phase-1-plan.md

## Env vars / migrations added
- Env (see `.env.example`): POSTGRES_USER/PASSWORD/DB/PORT, REDIS_PORT, DATABASE_URL, REDIS_URL, APP_ORIGIN.
- Migrations: none yet.

## Checks (run 2026-12-06 on feat/phase-1-core)
- `pnpm install --frozen-lockfile`: PASS
- lint: PASS / typecheck: PASS (after `pnpm exec next typegen`) / test: PASS (no test files yet, `--passWithNoTests`)

## Manual Test (setup only; no role features exist yet)
| Role | Steps | Expected |
|---|---|---|
| Dev | `cp .env.example .env`; `docker compose up -d`; `docker compose ps` | db and redis healthy |
| Dev | On master: ask the agent to `git commit` | Hook blocks with "create a feat/* branch" message |
| Dev | On feat branch: ask the agent to `git push origin feat/x:master` | Blocked by hook |
| Dev | Open a PR into master | CI "Lint, typecheck, test" runs and passes |
| ADMIN/TRAINER/MEMBER | n/a | Role flows arrive in Phase 1 |

## Known gaps
- Main branch is named `master`, but `CLAUDE.md` and both skills say `main`. Hook and CI cover both names. Before any skill runs `git diff main...HEAD`, use `master...HEAD` or rename the branch (`git branch -m master main` plus the GitHub default branch). User has not decided.
- Local `master` is 2 commits behind `origin/master`; run `git switch master && git pull` when convenient.
- `.env` is not created yet; compose containers are not running.
- Branch protection on GitHub (require PR + CI check) is not confirmed.
- eslint-config-next 16.5 plugins expect eslint <= 9 (peer warning); lint passes.
- `next.config.ts` has `experimental.agentFeedback: true` (create-next-app default); `AGENTS.md` asks agents to send anonymised feedback to Next.js. User may want it off.
- Start Claude Code sessions from `c:\dev\gym2\my-app` so `.claude/` skills and the hook load.

## Next step (one exact action)
Start a fresh session in `c:\dev\gym2\my-app` on `feat/phase-1-core`, read `docs/phase-1-plan.md`, give the user a plan of at most 15 lines, then implement Phase 1 step 1.
