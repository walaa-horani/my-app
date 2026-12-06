import { beforeEach, describe, expect, it } from "vitest";
import { ROLES, type Role } from "@/lib/auth/roles";
import type { RequestCtx } from "@/lib/auth/types";
import type { Result } from "@/lib/result";
import { listUsers, setUserRole, setUserStatus } from "@/server/admin";
import { getMyMembership, listMyClasses, listUpcomingClasses } from "@/server/classes";
import { anonCtx, createUser, resetDb, resetRateLimits, signedIn } from "./helpers";

type Op = {
  name: string;
  allowed: readonly Role[];
  run: (ctx: RequestCtx, targetUserId: string) => Promise<Result<unknown>>;
};

// Every protected Phase 1 operation and the roles allowed to call it.
const OPS: Op[] = [
  { name: "admin.listUsers", allowed: [ROLES.ADMIN], run: (ctx) => listUsers(ctx) },
  {
    name: "admin.setUserRole",
    allowed: [ROLES.ADMIN],
    run: (ctx, userId) => setUserRole(ctx, { userId, role: ROLES.TRAINER }),
  },
  {
    name: "admin.setUserStatus",
    allowed: [ROLES.ADMIN],
    run: (ctx, userId) => setUserStatus(ctx, { userId, status: "disabled" }),
  },
  { name: "trainer.listMyClasses", allowed: [ROLES.TRAINER], run: (ctx) => listMyClasses(ctx) },
  {
    name: "classes.listUpcoming",
    allowed: [ROLES.ADMIN, ROLES.TRAINER, ROLES.MEMBER],
    run: (ctx) => listUpcomingClasses(ctx),
  },
  { name: "member.getMyMembership", allowed: [ROLES.MEMBER], run: (ctx) => getMyMembership(ctx) },
];

const ACTORS = [ROLES.ADMIN, ROLES.TRAINER, ROLES.MEMBER, "anonymous"] as const;

describe("authorization matrix", () => {
  beforeEach(async () => {
    await resetDb();
    await resetRateLimits();
  });

  for (const op of OPS) {
    for (const actor of ACTORS) {
      const allowed = actor !== "anonymous" && op.allowed.includes(actor);
      it(`${op.name} as ${actor} -> ${allowed ? "allowed" : "denied"}`, async () => {
        const target = await createUser({ role: ROLES.MEMBER });
        const ctx = actor === "anonymous" ? anonCtx() : (await signedIn(actor)).ctx;

        const result = await op.run(ctx, target.id);

        if (allowed) {
          expect(result).toMatchObject({ ok: true });
        } else {
          expect(result).toMatchObject({
            ok: false,
            error: { code: actor === "anonymous" ? "UNAUTHENTICATED" : "FORBIDDEN" },
          });
        }
      });
    }
  }

  it("a disabled user's session is rejected even if the session row still existed", async () => {
    const { ctx } = await signedIn(ROLES.ADMIN, { status: "disabled" });
    expect(await listUsers(ctx)).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
  });

  it("mutations are rejected without a same-origin Origin header, before any change", async () => {
    const { ctx } = await signedIn(ROLES.ADMIN);
    const target = await createUser();
    for (const origin of [null, "https://evil.example"]) {
      const result = await setUserRole({ ...ctx, origin }, { userId: target.id, role: ROLES.ADMIN });
      expect(result).toMatchObject({ ok: false, error: { code: "CSRF" } });
    }
  });
});
