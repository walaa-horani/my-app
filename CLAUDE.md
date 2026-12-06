# Gym Management System

## Stack
- Next.js 16.5 App Router + TypeScript (strict), pnpm.
- PostgreSQL via Drizzle ORM (drizzle-kit migrations); Redis via Docker Compose.
- Roles: ADMIN, TRAINER, MEMBER.

## Layout (rule globs in `.claude/rules/` depend on it)
- Drizzle schema + client: `src/db/`. Migrations: `drizzle/`. Data-access layer: `src/data/`.
- Server Actions: `actions.ts` or `actions/` under `src/`. Route Handlers: `src/app/**/route.ts`.
- Redis client, cache, rate limit: `src/lib/redis/`.

## Commands
- `pnpm lint`, `pnpm typecheck`, `pnpm test`. All three must pass before any task is called done.
- Never report a check as passing without running it in this session.

## Git
- All work on `feat/<short-name>` branches. One feature per branch.
- Never commit to, push to, or merge into `main`. A hook blocks it; do not bypass.
- If current branch is `main`, create a `feat/*` branch before editing anything.
- Bootstrap exception: before the first commit exists (no repo or unborn `main`), tooling/config scaffolding (deps, scripts, configs, compose, agent files) may be done in place when the user asks. Feature code still waits for a `feat/*` branch.
- Do not commit unless the user asks.

## Authorization
- RBAC is enforced server-side only: Server Actions, Route Handlers, data-access layer.
- Hiding UI is never authorization.
- Every mutation and every read of non-public data starts with a session + role check via one shared helper (`requireRole()`). No inline role strings; import role constants.

## IDOR
- Never trust an ID from the client.
- Scope every query by session user and role: MEMBER = own records only; TRAINER = assigned members only; ADMIN = full.
- Ownership goes in the query WHERE clause or data-access layer, never checked after fetching.

## Validation
- Parse every external input (body, params, searchParams, form data, webhooks) with Zod at the boundary.
- Derive TS types from schemas (`z.infer`).
- Never spread raw input into Drizzle writes. Whitelist fields; never accept `role`, `memberId`, `userId`, prices or status from the client.

## Secrets and env
- Never log or commit secrets, tokens, password hashes or full session objects.
- Validate env with Zod at startup; read env only through that module.

## Tests
- High-value only: authorization/IDOR, billing and membership state, concurrency (double check-in, double payment), validation on security-relevant paths.
- Every new protected action gets a denial test for the wrong role and the wrong owner.
- Skip trivial UI and snapshot tests.

## Handoff
- At session start read `docs/handoff.md` if it exists.
- After each feature, or when the session gets long, run the `feature-handoff` skill.

## Pointers
- Detailed rules live in `.claude/rules/`. Skills: `feature-handoff`, `security-audit`.
- Next.js 16.5 docs for the installed version: `node_modules/next/dist/docs/`. Check them before using Next APIs.
