import "server-only";
import { createHash } from "node:crypto";
import { env } from "@/lib/env";

const ENV_TAG = { development: "dev", test: "test", production: "prod" } as const;

const SAFE_PART = /^[A-Za-z0-9_.-]{1,128}$/;

/** Hashes identifiers that may contain PII or separators (emails, IPs) before they enter a key. */
export function keyHash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 32);
}

/** The only way to build Redis keys: `gym:<env>:<domain>:<part>...`. Parts must be key-safe. */
export function redisKey(domain: string, ...parts: string[]): string {
  for (const part of [domain, ...parts]) {
    if (!SAFE_PART.test(part)) throw new Error("Unsafe Redis key part");
  }
  return ["gym", ENV_TAG[env.NODE_ENV], domain, ...parts].join(":");
}

export type RateLimitScope = "ip" | "user" | "email";

/** `gym:<env>:rl:<endpoint>:<scope>:<id>`; ip/email are hashed. */
export function rateLimitKey(endpoint: string, scope: RateLimitScope, id: string): string {
  const safeId = scope === "user" ? id : keyHash(id);
  return redisKey("rl", endpoint, scope, safeId);
}
