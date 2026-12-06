import { beforeEach, describe, expect, it } from "vitest";
import { getRedis } from "@/lib/redis/client";
import { checkRateLimit } from "@/lib/redis/rate-limit";
import { rateLimitKey } from "@/lib/redis/keys";
import { resetRateLimits } from "./helpers";

describe.runIf(Boolean(process.env.REDIS_URL))("rate limiter (Redis)", () => {
  beforeEach(resetRateLimits);

  it("counts in Redis and sets a TTL atomically with the first hit", async () => {
    const key = rateLimitKey("login", "ip", "192.0.2.50");
    const rule = { limit: 2, windowMs: 60_000 };
    const results = [];
    for (let i = 0; i < 3; i++) results.push(await checkRateLimit(key, rule));

    expect(results.map((r) => [r.allowed, r.source])).toEqual([
      [true, "redis"],
      [true, "redis"],
      [false, "redis"],
    ]);
    const ttl = await getRedis()!.pttl(key);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60_000);
  });
});
