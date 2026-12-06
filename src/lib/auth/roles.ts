// Role constants. Import these instead of writing role strings inline.
// Kept free of server-only imports so client components can label roles.
export const ROLES = {
  ADMIN: "ADMIN",
  TRAINER: "TRAINER",
  MEMBER: "MEMBER",
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

export const ALL_ROLES: readonly Role[] = [ROLES.ADMIN, ROLES.TRAINER, ROLES.MEMBER];

export const USER_STATUSES = { ACTIVE: "active", DISABLED: "disabled" } as const;
export type UserStatus = (typeof USER_STATUSES)[keyof typeof USER_STATUSES];

/** Landing page per role after sign-in. */
export const HOME_BY_ROLE: Record<Role, string> = {
  [ROLES.ADMIN]: "/admin",
  [ROLES.TRAINER]: "/trainer",
  [ROLES.MEMBER]: "/member",
};
