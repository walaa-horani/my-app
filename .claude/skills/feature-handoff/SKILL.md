---
name: feature-handoff
description: Use when a feature is finished, before ending a session, or when the context is getting long. Records changes, honest lint/typecheck/test results, a role-based manual test checklist with negative cases, and updates docs/handoff.md so a fresh agent can resume.
---

# Feature handoff

Goal: a fresh agent reading `docs/handoff.md` can continue with no other context.

## Steps

1. **What changed.** Run:
   - `git branch --show-current`
   - `git status`
   - `git diff --stat main...HEAD` plus `git diff --stat` for uncommitted work.
   If the branch is `main`, stop and tell the user work must move to a `feat/*` branch.

2. **Checks.** Run `pnpm lint`, `pnpm typecheck`, `pnpm test`. Record each as PASS or FAIL with the failing count or first error line. Never write PASS for a command not run in this session. If a script is missing, record "not available".

3. **Manual Test checklist, this feature only.** Each item: role (ADMIN/TRAINER/MEMBER), exact steps (URL or action, input), expected result. Must include negative cases where relevant:
   - MEMBER opens another member's record by changing the id -> denied (404).
   - TRAINER opens an unassigned member -> denied.
   - Invalid or extra-field payload (e.g. `role: "ADMIN"`) -> rejected / ignored.
   - Unauthenticated request -> 401 / redirect to login.
   - Billing/check-in features: repeat submit -> no double charge / no double check-in; expired membership -> check-in denied.

4. **Update `docs/handoff.md`** (create if missing). Overwrite stale sections; do not append history. Under 80 lines. Sections:
   ```
   # Handoff
   Branch: feat/...        Updated: YYYY-MM-DD
   ## Built
   ## Key decisions (why)
   ## Files touched
   ## Env vars / migrations added
   ## Checks (lint / typecheck / test: PASS|FAIL + detail)
   ## Manual Test
   | Role | Steps | Expected |
   ## Known gaps
   ## Next step (one exact action)
   ```

5. **Finish.** Do not commit, push or merge. Never touch `main`. Tell the user to review the diff, then commit and push the `feat/*` branch themselves. Report any FAIL from step 2 plainly.
