// Test environment derivation. Tooling code (like drizzle.config.ts): reads process.env directly.
import { loadEnvConfig } from "@next/env";

export const TEST_DB_NAME = "gym_test";

export function resolveTestEnv() {
  loadEnvConfig(process.cwd());
  const baseUrl = process.env.DATABASE_URL;
  if (!baseUrl) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
  const testUrl = new URL(baseUrl);
  testUrl.pathname = `/${TEST_DB_NAME}`;
  return {
    baseDatabaseUrl: baseUrl,
    testDatabaseUrl: testUrl.toString(),
    redisUrl: process.env.REDIS_URL,
    appOrigin: process.env.APP_ORIGIN ?? "http://localhost:3000",
  };
}
