import type { Role } from "./roles";

/** Request data the use-cases need, adapted from Next (cookies/headers) or built directly in tests. */
export type RequestCtx = {
  sessionToken: string | null;
  origin: string | null;
  ip: string | null;
};

/** Minimal authenticated principal. Never contains the password hash or token. */
export type SessionUser = {
  id: string;
  email: string;
  role: Role;
};
