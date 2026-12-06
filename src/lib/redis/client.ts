import "server-only";
import { Redis } from "ioredis";
import { env } from "@/lib/env";

const globalForRedis = globalThis as unknown as { gymRedis?: Redis };

/** Shared client, or null when REDIS_URL is not configured. Never the source of truth for authz. */
export function getRedis(): Redis | null {
  if (!env.REDIS_URL) return null;
  if (!globalForRedis.gymRedis) {
    const client = new Redis(env.REDIS_URL, {
      // Fail fast so callers can fall back instead of hanging a request.
      connectTimeout: 1_000,
      commandTimeout: 500,
      maxRetriesPerRequest: 1,
    });
    let warned = false;
    client.on("error", (error: Error) => {
      if (!warned) console.warn("[redis] connection error:", error.message);
      warned = true;
    });
    client.on("ready", () => {
      warned = false;
    });
    globalForRedis.gymRedis = client;
  }
  return globalForRedis.gymRedis;
}

export async function closeRedis(): Promise<void> {
  const client = globalForRedis.gymRedis;
  globalForRedis.gymRedis = undefined;
  if (client) await client.quit().catch(() => client.disconnect());
}
