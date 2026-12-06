import { beforeEach, describe, expect, it } from "vitest";
import { bookClass } from "@/server/bookings";
import { resetDb, resetRateLimits } from "../helpers";
import { confirmedCount, creditsOf, memberWith, newKey, trainerWithClass } from "./fixtures";

describe("booking capacity under concurrency", () => {
  beforeEach(async () => {
    await resetDb();
    await resetRateLimits();
  });

  for (const [attempts, seats] of [
    [10, 3],
    [20, 1],
  ] as const) {
    it(`${attempts} simultaneous members for ${seats} seat(s): exactly ${seats} succeed, the rest get CLASS_FULL`, async () => {
      const { cls } = await trainerWithClass(seats);
      const members = await Promise.all(Array.from({ length: attempts }, () => memberWith(5)));

      const results = await Promise.all(
        members.map((m) => bookClass(m.ctx, { idempotencyKey: newKey(), classId: cls.id })),
      );

      const succeeded = results.filter((r) => r.status === 201);
      const full = results.filter((r) => r.status === 409 && !r.body.ok && r.body.error.code === "CLASS_FULL");
      expect(succeeded).toHaveLength(seats);
      expect(full).toHaveLength(attempts - seats);

      // The database agrees: never over capacity, and exactly one credit per successful booking.
      expect(await confirmedCount(cls.id)).toBe(seats);
      const credits = await Promise.all(members.map((m) => creditsOf(m.membership.id)));
      expect(credits.reduce<number>((sum, c) => sum + (5 - (c ?? 0)), 0)).toBe(seats);

      // A "full" error leaks no seat counts.
      for (const r of full) if (!r.body.ok) expect(r.body.error.message).not.toMatch(/\d/);
    });
  }
});
