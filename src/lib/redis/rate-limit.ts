import "server-only";
import { AppError } from "@/lib/result";
import { getRedis } from "./client";

// Fixed window. INCR and PEXPIRE run atomically in one script, so a key can never lose its TTL.
const FIXED_WINDOW_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {count, ttl}
`;

export type RateLimitRule = { limit: number; windowMs: number };
export type RateLimitResult = { allowed: boolean; retryAfterSec: number; source: "redis" | "memory" };

// Bounded per-process fallback used only when Redis is unreachable.
const MEMORY_MAX_ENTRIES = 10_000;
const memory = new Map<string, { count: number; resetAt: number }>();

function memoryLimit(key: string, rule: RateLimitRule): RateLimitResult {
  const now = Date.now();
  let entry = memory.get(key);
  if (entry && entry.resetAt <= now) {
    memory.delete(key);
    entry = undefined;
  }
  if (!entry) {
    if (memory.size >= MEMORY_MAX_ENTRIES) {
      for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
    }
    // Still full: fail closed rather than grow without bound.
    if (memory.size >= MEMORY_MAX_ENTRIES) {
      return { allowed: false, retryAfterSec: Math.ceil(rule.windowMs / 1000), source: "memory" };
    }
    entry = { count: 0, resetAt: now + rule.windowMs };
    memory.set(key, entry);
  }
  entry.count += 1;
  return {
    allowed: entry.count <= rule.limit,
    retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    source: "memory",
  };
}

export async function checkRateLimit(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
  const redis = getRedis();
  if (redis) {
    try {
      const [count, ttlMs] = (await redis.eval(FIXED_WINDOW_SCRIPT, 1, key, String(rule.windowMs))) as [number, number];
      return {
        allowed: count <= rule.limit,
        retryAfterSec: Math.max(1, Math.ceil(ttlMs / 1000)),
        source: "redis",
      };
    } catch {
      // Redis down or slow: degrade to the per-process limiter (still enforces a limit).
    }
  }
  return memoryLimit(key, rule);
}

/** Throws RATE_LIMITED when the key is over its limit. */
export async function enforceRateLimit(key: string, rule: RateLimitRule): Promise<void> {
  const result = await checkRateLimit(key, rule);
  if (!result.allowed) {
    throw new AppError("RATE_LIMITED", `Too many attempts. Try again in ${result.retryAfterSec} seconds.`);
  }
}

/** Test-only: clears the in-memory fallback. */
export function resetMemoryRateLimiter(): void {
  memory.clear();
}
