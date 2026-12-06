---
paths:
  - "src/app/**/route.ts"
  - "src/**/actions.ts"
  - "src/**/actions/**/*.ts"
---

# Route Handlers and Server Actions

## Fixed order, every handler and action
1. Authenticate: get session; none -> 401 / unauthorized result.
2. Authorize: `requireRole()` for role, then ownership/assignment scope (MEMBER own, TRAINER assigned, ADMIN all).
3. Parse: Zod `safeParse` on body, params, searchParams, form data. Invalid -> 400 with field errors.
4. Execute: call the data-access layer (`src/data/`), never raw `db` from the handler.
5. Return a minimal DTO: explicit fields only. Never return full DB rows, password hashes, tokens or internal ids not needed by the client.

## Rules
- Server Actions are public HTTP endpoints. Treat every exported action as untrusted input.
- Never read role, userId or memberId from input. Take them from the session.
- A not-owned resource returns 404 (not 403) to avoid existence leaks.
- Webhooks: verify signature on raw body before parsing; idempotent by event id.

## Error shape
- One shared shape for all handlers and actions: `{ ok: false, error: { code, message, fields? } }`; success `{ ok: true, data }`.
- Never leak stack traces, SQL errors or driver messages to the client. Log server-side without secrets.

## Rate limiting
- Login, signup, password reset and check-in endpoints are rate-limited via Redis (see `src/lib/redis/`).
- Key by IP for unauthenticated endpoints, by user id for authenticated ones. Return 429.

## Billing and membership
- Payment endpoints require an idempotency key; repeat requests return the original result.
- Check-in verifies an active, non-expired membership inside the same transaction that records the check-in.
