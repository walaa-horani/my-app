---
paths:
  - "src/lib/redis/**/*"
  - "docker-compose.yml"
  - "compose.yaml"
---

# Redis rules

## Keys
- Namespaced: `gym:<env>:<domain>:<scope>:<id>`, e.g. `gym:prod:member:user:123:profile`.
- Build keys only through one helper; no ad-hoc string keys in feature code.
- Cache keys for non-public data must include the user id or role scope. Never share a cache entry across users.

## TTL
- Every key gets a TTL at write time (`SET ... EX`). No persistent keys.
- Use atomic ops (`SET NX EX`, `INCR` + `EXPIRE` in a MULTI or Lua) so TTL is never missed.

## Authorization
- Redis is never the source of truth for role, ownership or membership status.
- Do not cache authorization decisions longer than the session; invalidate on role change, logout and membership change.

## Rate limiting
- Fixed or sliding window per key: `gym:<env>:rl:<endpoint>:<ip|userId>`.
- Fail closed for auth endpoints if Redis is down; fail open only where the user explicitly approves.

## Safety
- Never store secrets, password hashes or full session payloads in cache values.
- Redis URL comes from the Zod-validated env module only.
- No `KEYS *` or `FLUSHALL` in app code.
