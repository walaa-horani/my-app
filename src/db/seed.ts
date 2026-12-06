// Dev seed: one user per role plus sample data. Run with `pnpm db:seed`.
import { isNull, sql, and } from "drizzle-orm";
import { db, pool } from "@/db";
import { gymClasses, memberships, users } from "@/db/schema";
import { env } from "@/lib/env";
import { hashPassword } from "@/lib/auth/password";
import { ROLES, type Role } from "@/lib/auth/roles";

// Dev-only fixture password, documented in docs/handoff.md. Never used outside local dev.
const DEV_PASSWORD = "gym-dev-password";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

async function ensureUser(email: string, role: Role, passwordHash: string): Promise<string> {
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(sql`lower(${users.email}) = lower(${email})`, isNull(users.deletedAt)))
    .limit(1);
  if (existing) return existing.id;
  const [created] = await db.insert(users).values({ email, passwordHash, role }).returning({ id: users.id });
  return created.id;
}

async function main() {
  if (env.NODE_ENV === "production") {
    throw new Error("Refusing to seed: NODE_ENV is production.");
  }
  const passwordHash = await hashPassword(DEV_PASSWORD);

  const adminId = await ensureUser("admin@gym.local", ROLES.ADMIN, passwordHash);
  const trainerId = await ensureUser("trainer@gym.local", ROLES.TRAINER, passwordHash);
  const trainer2Id = await ensureUser("trainer2@gym.local", ROLES.TRAINER, passwordHash);
  const memberId = await ensureUser("member@gym.local", ROLES.MEMBER, passwordHash);
  const member2Id = await ensureUser("member2@gym.local", ROLES.MEMBER, passwordHash);

  const now = Date.now();
  // At most one active membership per member is DB-enforced; skip members who already have one.
  await db
    .insert(memberships)
    .values([
      { memberId, plan: "class_pack", startsAt: new Date(now - DAY), endsAt: new Date(now + 30 * DAY), classCredits: 10 },
      { memberId: member2Id, plan: "monthly", startsAt: new Date(now - DAY), endsAt: new Date(now + 30 * DAY), classCredits: null },
    ])
    .onConflictDoNothing();

  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(gymClasses);
  if (count === 0) {
    await db.insert(gymClasses).values([
      { trainerId, title: "Morning HIIT", startsAt: new Date(now + DAY), endsAt: new Date(now + DAY + HOUR), capacity: 3 },
      { trainerId, title: "Strength 101", startsAt: new Date(now + 2 * DAY), endsAt: new Date(now + 2 * DAY + HOUR), capacity: 10 },
      { trainerId: trainer2Id, title: "Yoga Flow", startsAt: new Date(now + DAY + 3 * HOUR), endsAt: new Date(now + DAY + 4 * HOUR), capacity: 8 },
    ]);
  }

  console.log(`Seeded ${[adminId, trainerId, trainer2Id, memberId, member2Id].length} users (*@gym.local) and sample data.`);
}

main()
  .catch((error: unknown) => {
    console.error("Seed failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
