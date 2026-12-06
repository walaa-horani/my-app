// Creates the gym_test database if missing and applies all migrations from drizzle/.
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";
import { resolveTestEnv, TEST_DB_NAME } from "./test-env";

export default async function globalSetup() {
  const { baseDatabaseUrl, testDatabaseUrl } = resolveTestEnv();

  const admin = new Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  try {
    const exists = await admin.query("select 1 from pg_database where datname = $1", [TEST_DB_NAME]);
    // Identifier is a fixed constant, not input.
    if (exists.rowCount === 0) await admin.query(`create database ${TEST_DB_NAME}`);
  } finally {
    await admin.end();
  }

  const pool = new Pool({ connectionString: testDatabaseUrl, max: 1 });
  try {
    await migrate(drizzle({ client: pool }), { migrationsFolder: "drizzle" });
  } finally {
    await pool.end();
  }
}
