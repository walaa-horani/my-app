import "server-only";
import { z } from "zod";

// The only module that reads process.env. Everything else imports `env`.
const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  // Optional: without Redis the rate limiter uses its bounded in-memory fallback.
  REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
  // Exact origin the app is served from; used by the same-origin (CSRF) check.
  APP_ORIGIN: z.url({ protocol: /^https?$/ }).transform((u) => new URL(u).origin),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    // Report which variables are wrong, never their values.
    const fields = Object.keys(z.flattenError(parsed.error).fieldErrors);
    throw new Error(`Invalid environment variables: ${fields.join(", ")}`);
  }
  return parsed.data;
}

export const env: Env = loadEnv();
