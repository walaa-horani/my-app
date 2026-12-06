import "server-only";
import { hash, verify } from "@node-rs/argon2";

// argon2id is the library default; parameters follow the OWASP minimum (19 MiB, t=2, p=1).
const ARGON2_OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

let dummyHashPromise: Promise<string> | null = null;

/** A real argon2id hash used when the user does not exist, so both paths cost the same. */
function getDummyHash(): Promise<string> {
  dummyHashPromise ??= hash("dummy-password-for-constant-time-login", ARGON2_OPTIONS);
  return dummyHashPromise;
}

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

/**
 * Verifies a password. With `storedHash === null` (unknown or unusable account) it still runs a
 * full argon2 verify against a dummy hash and returns false.
 */
export async function verifyPassword(storedHash: string | null, password: string): Promise<boolean> {
  const target = storedHash ?? (await getDummyHash());
  let matches = false;
  try {
    matches = await verify(target, password);
  } catch {
    matches = false;
  }
  return storedHash !== null && matches;
}
