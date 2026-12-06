import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const tz = { withTimezone: true } as const;

export const userRole = pgEnum("user_role", ["ADMIN", "TRAINER", "MEMBER"]);
export const userStatus = pgEnum("user_status", ["active", "disabled"]);
export const membershipPlan = pgEnum("membership_plan", ["monthly", "quarterly", "annual", "class_pack"]);
export const membershipStatus = pgEnum("membership_status", ["active", "cancelled", "expired"]);
export const classStatus = pgEnum("class_status", ["scheduled", "cancelled"]);
export const bookingStatus = pgEnum("booking_status", ["confirmed", "cancelled"]);
export const idempotencyOperation = pgEnum("idempotency_operation", ["booking.create", "booking.cancel"]);

export const users = pgTable(
  "users",
  {
    id: uuid().primaryKey().defaultRandom(),
    email: text().notNull(),
    // argon2id PHC string only. Never selected outside auth code.
    passwordHash: text("password_hash").notNull(),
    role: userRole().notNull().default("MEMBER"),
    status: userStatus().notNull().default("active"),
    createdAt: timestamp("created_at", tz).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", tz).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", tz),
  },
  (t) => [
    // login: lookup by lower(email); one live account per email, case-insensitive.
    uniqueIndex("users_email_lower_uq").on(sql`lower(${t.email})`).where(sql`${t.deletedAt} is null`),
    check("users_email_not_blank", sql`length(${t.email}) between 3 and 254`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid().primaryKey().defaultRandom(),
    // Auth state, not history: removed with the user.
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // SHA-256 hex of the cookie token. The raw token is never stored.
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", tz).notNull(),
    createdAt: timestamp("created_at", tz).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", tz).notNull().defaultNow(),
  },
  (t) => [
    // session lookup on every authenticated request.
    uniqueIndex("sessions_token_hash_uq").on(t.tokenHash),
    // cleanupExpiredSessions().
    index("sessions_expires_at_idx").on(t.expiresAt),
    // revoke-all on disable / role change.
    index("sessions_user_id_idx").on(t.userId),
  ],
);

export const memberships = pgTable(
  "memberships",
  {
    id: uuid().primaryKey().defaultRandom(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    plan: membershipPlan().notNull(),
    status: membershipStatus().notNull().default("active"),
    startsAt: timestamp("starts_at", tz).notNull(),
    endsAt: timestamp("ends_at", tz).notNull(),
    // NULL = unlimited classes. Otherwise remaining class credits, never negative.
    classCredits: integer("class_credits"),
    createdAt: timestamp("created_at", tz).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", tz),
  },
  (t) => [
    // member's active membership; also enforces at most one active membership per member.
    uniqueIndex("memberships_one_active_per_member_uq")
      .on(t.memberId)
      .where(sql`${t.status} = 'active' and ${t.deletedAt} is null`),
    check("memberships_period_valid", sql`${t.endsAt} > ${t.startsAt}`),
    check("memberships_credits_non_negative", sql`${t.classCredits} is null or ${t.classCredits} >= 0`),
  ],
);

export const gymClasses = pgTable(
  "gym_classes",
  {
    id: uuid().primaryKey().defaultRandom(),
    trainerId: uuid("trainer_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    title: text().notNull(),
    startsAt: timestamp("starts_at", tz).notNull(),
    endsAt: timestamp("ends_at", tz).notNull(),
    capacity: integer().notNull(),
    status: classStatus().notNull().default("scheduled"),
    createdAt: timestamp("created_at", tz).notNull().defaultNow(),
  },
  (t) => [
    // upcoming classes list.
    index("gym_classes_starts_at_idx").on(t.startsAt),
    // trainer's own classes.
    index("gym_classes_trainer_starts_idx").on(t.trainerId, t.startsAt),
    check("gym_classes_period_valid", sql`${t.endsAt} > ${t.startsAt}`),
    check("gym_classes_capacity_positive", sql`${t.capacity} > 0`),
    check("gym_classes_title_not_blank", sql`length(trim(${t.title})) > 0`),
  ],
);

export const bookings = pgTable(
  "bookings",
  {
    id: uuid().primaryKey().defaultRandom(),
    // History: never cascade-deleted.
    memberId: uuid("member_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    classId: uuid("class_id")
      .notNull()
      .references(() => gymClasses.id, { onDelete: "restrict" }),
    // The membership that paid; cancellation refunds to this one.
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "restrict" }),
    status: bookingStatus().notNull().default("confirmed"),
    // Credits taken at booking time (0 for unlimited plans). Refund returns exactly this.
    creditsCharged: integer("credits_charged").notNull(),
    createdAt: timestamp("created_at", tz).notNull().defaultNow(),
    cancelledAt: timestamp("cancelled_at", tz),
  },
  (t) => [
    // Confirmed count per class (leading class_id) + at most one confirmed booking per member per class.
    uniqueIndex("bookings_one_confirmed_per_member_class_uq")
      .on(t.classId, t.memberId)
      .where(sql`${t.status} = 'confirmed'`),
    // Member's own bookings list.
    index("bookings_member_created_idx").on(t.memberId, t.createdAt),
    check("bookings_cancelled_at_matches_status", sql`(${t.status} = 'cancelled') = (${t.cancelledAt} is not null)`),
    check("bookings_credits_charged_valid", sql`${t.creditsCharged} in (0, 1)`),
  ],
);

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    id: uuid().primaryKey().defaultRandom(),
    // Request-replay state, not history: removed with the user.
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    operation: idempotencyOperation().notNull(),
    key: uuid().notNull(),
    // SHA-256 hex of the canonical request payload; a different payload under the same key is rejected.
    requestHash: text("request_hash").notNull(),
    // Written in the same transaction as the operation, so they are set by the time anyone can read the row.
    responseStatus: integer("response_status"),
    responseBody: jsonb("response_body"),
    createdAt: timestamp("created_at", tz).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", tz).notNull(),
  },
  (t) => [
    // Replay lookup + the lock that serializes concurrent requests with the same key.
    uniqueIndex("idempotency_keys_user_op_key_uq").on(t.userId, t.operation, t.key),
    // Expired-key cleanup.
    index("idempotency_keys_expires_at_idx").on(t.expiresAt),
    check("idempotency_keys_request_hash_sha256", sql`length(${t.requestHash}) = 64`),
  ],
);
