import { describe, expect, it, vi } from "vitest";
import { checkRateLimit } from "@/lib/redis/rate-limit";
import { rateLimitKey } from "@/lib/redis/keys";

// Simulate Redis being unavailable for this file only.
vi.mock("@/lib/redis/client", () => ({
  getRedis: () => null,
  closeRedis: async () => {},
}));

describe("rate limiter fallback (Redis unavailable)", () => {
  it("still enforces the limit with the in-memory store", async () => {
    const key = rateLimitKey("login", "ip", "192.0.2.1");
    const rule = { limit: 3, windowMs: 60_000 };
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await checkRateLimit(key, rule));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results.every((r) => r.source === "memory")).toBe(true);
  });

  it("keys are namespaced and never contain the raw IP or email", () => {
    const key = rateLimitKey("login", "email", "someone@example.com");
    expect(key).toMatch(/^gym:test:rl:login:email:[0-9a-f]{32}$/);
    expect(key).not.toContain("someone");
  });
});
