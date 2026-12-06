import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { gymClasses, memberships, users } from "@/db/schema";
import { pgErrorCode, PG_CHECK_VIOLATION, PG_UNIQUE_VIOLATION } from "@/data/pg-errors";
import { ROLES } from "@/lib/auth/roles";
import { createMembership, createUser, resetDb } from "./helpers";

async function expectPgError(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, "expected the database to reject the write").not.toBeNull();
  expect(pgErrorCode(error)).toBe(code);
}

const HOUR = 3_600_000;

describe("database-enforced invariants", () => {
  beforeEach(resetDb);

  it("rejects a second active membership for the same member", async () => {
    const member = await createUser();
    await createMembership(member.id);
    await expectPgError(createMembership(member.id), PG_UNIQUE_VIOLATION);
  });

  it("allows a new active membership once the old one is no longer active", async () => {
    const member = await createUser();
    await createMembership(member.id, { status: "expired" });
    await expect(createMembership(member.id)).resolves.toBeTruthy();
  });

  it("rejects membership periods where ends_at <= starts_at", async () => {
    const member = await createUser();
    const t = new Date();
    await expectPgError(createMembership(member.id, { startsAt: t, endsAt: t }), PG_CHECK_VIOLATION);
  });

  it("rejects negative class credits", async () => {
    const member = await createUser();
    await expectPgError(createMembership(member.id, { classCredits: -1 }), PG_CHECK_VIOLATION);
  });

  it("rejects class capacity <= 0 and end <= start", async () => {
    const trainer = await createUser({ role: ROLES.TRAINER });
    const start = new Date(Date.now() + HOUR);
    const base = { trainerId: trainer.id, title: "X", startsAt: start, endsAt: new Date(start.getTime() + HOUR) };
    await expectPgError(db.insert(gymClasses).values({ ...base, capacity: 0 }), PG_CHECK_VIOLATION);
    await expectPgError(db.insert(gymClasses).values({ ...base, capacity: 5, endsAt: start }), PG_CHECK_VIOLATION);
  });

  it("rejects a case-variant duplicate email", async () => {
    await createUser({ email: "Same@Test.local" });
    await expectPgError(
      db.insert(users).values({ email: "same@test.local", passwordHash: "$argon2id$x" }),
      PG_UNIQUE_VIOLATION,
    );
  });

  it("restricts deleting a member that has membership history", async () => {
    const member = await createUser();
    await createMembership(member.id);
    await expectPgError(db.delete(users).where(eq(users.id, member.id)), "23001");
    expect((await db.select().from(memberships)).length).toBe(1);
  });
});
