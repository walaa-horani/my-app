import path from "node:path";
import { defineConfig } from "vitest/config";
import { resolveTestEnv } from "./tests/setup/test-env";

const testEnv = resolveTestEnv();

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "server-only": path.resolve(__dirname, "tests/setup/server-only-stub.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Tests share one real Postgres database; run files serially.
    fileParallelism: false,
    globalSetup: ["tests/setup/global-setup.ts"],
    setupFiles: ["tests/setup/per-file.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Real gym_test database, never the dev database.
    env: {
      NODE_ENV: "test",
      DATABASE_URL: testEnv.testDatabaseUrl,
      ...(testEnv.redisUrl ? { REDIS_URL: testEnv.redisUrl } : {}),
      APP_ORIGIN: testEnv.appOrigin,
    },
  },
});
