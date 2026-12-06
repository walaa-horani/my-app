---
name: security-audit
description: Use when the user says "audit", "security review" or "review security", and before merging any feature that touches auth, members, payments or memberships. Read-only review of the feat/* branch diff vs main for authz, IDOR, validation, billing races, Redis and secrets issues; outputs a severity table and a SAFE TO MERGE or BLOCKED verdict.
---

# Security audit

Read-only. Do not edit files, do not fix anything automatically, do not run destructive or state-changing commands (no migrations, no git writes, no DB writes).

## 1. Scope
- Default: `git diff main...HEAD` on the current `feat/*` branch, plus uncommitted changes. Or the paths the user names.
- List files in scope first. Read each changed handler/action/data-access file in full, plus the helpers it calls (`requireRole()`, data-access functions, Zod schemas).

## 2. Checks (every finding needs file:line evidence)
- **AuthN/AuthZ:** each Route Handler and exported Server Action authenticates, then calls the shared `requireRole()` before any data access. Flag missing checks, inline role strings, UI-only gating, checks after the query.
- **IDOR:** any query using a client-supplied id without session user/role scope in WHERE or the data-access layer. MEMBER own only, TRAINER assigned only.
- **Validation / exposure:** missing Zod at a boundary; raw input spread into `.values()`/`.set()` (mass assignment of `role`, `memberId`, price, status); responses returning full rows, password hashes, tokens.
- **Billing / membership:** double charge (no idempotency key or unique constraint), expired or cancelled membership still granting access, check-in or payment race (no transaction, no unique constraint), float money.
- **Redis:** cache keys without user/role scope, keys without TTL, authz cached beyond session, missing rate limits on auth and check-in.
- **Secrets / env:** secrets in code, logs or committed files; `process.env` read outside the Zod-validated env module.

## 3. Output
Table, most severe first:

| Severity | Location | Issue | Fix |
|---|---|---|---|
| Critical/High/Medium/Low | `path:line` | what and how it is exploited | concrete change |

Severity guide: Critical = cross-user data access or money loss; High = missing authz/validation on a protected path; Medium = defense-in-depth gap; Low = hygiene.

Then one line verdict:
- **SAFE TO MERGE**: no Critical or High findings.
- **BLOCKED**: any Critical or High. List the blocking items.

State what was not checked (e.g. files out of scope, tests not run).

## 4. After the report
Propose fixes only. Wait for user approval before changing anything.
