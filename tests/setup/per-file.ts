import { afterAll } from "vitest";
import { pool } from "@/db";
import { closeRedis } from "@/lib/redis/client";

// Each test file gets fresh module instances; close its connections when it finishes.
afterAll(async () => {
  await closeRedis();
  await pool.end();
});
