---
paths:
  - "src/db/**/*"
  - "src/data/**/*"
  - "drizzle/**/*"
  - "drizzle.config.ts"
---

# Database rules (Drizzle + PostgreSQL)

## Migrations
- Change schema in `src/db/`, then generate migrations with drizzle-kit only.
- Never hand-edit files in `drizzle/` or rewrite an applied migration. Fix forward with a new one.
- Never run destructive DB commands (drop, push --force, reset) without explicit user approval.

## Writes
- Any write touching more than one table runs in `db.transaction()`.
- Payment + membership state changes happen in the same transaction.
- Whitelist columns on insert/update. Never pass raw input objects to `.values()` or `.set()`.

## Integrity
- Check-ins: unique constraint preventing duplicates (e.g. member + session/slot or member + day per business rule), plus index on `(member_id, created_at)`.
- Payments: unique idempotency key column; unique provider reference id. Index `(member_id, status)`.
- Enforce invariants in the DB (NOT NULL, FK, CHECK, UNIQUE), not only in app code.
- Handle unique violations as a domain result (already checked in / already paid), not a 500.

## Money
- Store money as integer minor units (`integer`/`bigint` cents) plus a currency code.
- Never use float, `real`, `double precision` or JS float math for money.

## Soft delete
- Members, memberships, payments use `deleted_at` soft delete; never hard-delete billing history.
- Every read in `src/data/` filters `deleted_at IS NULL` unless explicitly an admin audit view.
- Unique constraints that must survive soft delete use partial indexes (`WHERE deleted_at IS NULL`).

## Queries
- Use the query builder or `sql` tagged templates. Never build SQL by string concatenation or `sql.raw()` with user input.
- Data-access functions take the session context and apply role/ownership scope in WHERE.
- Select explicit columns; never select password hashes outside auth code.
