import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./identity";

export const adminRoles = pgTable(
  "admin_roles",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    grantedBy: uuid("granted_by").references(() => users.id, { onDelete: "set null" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("admin_roles_granted_by_idx").on(t.grantedBy),
    index("admin_roles_active_role_idx").on(t.role).where(sql`${t.revokedAt} IS NULL`),
    check("admin_roles_role_chk", sql`${t.role} IN ('super_admin', 'payment_reviewer')`),
  ],
);

export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    metadataJson: jsonb("metadata_json").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("admin_audit_log_actor_idx").on(t.actorUserId, t.createdAt),
    index("admin_audit_log_target_idx").on(t.targetType, t.targetId),
  ],
);

export const manualPaymentSessions = pgTable(
  "manual_payment_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    planTier: text("plan_tier").notNull(),
    billingPeriod: text("billing_period").notNull(),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull(),
    receiptR2Key: text("receipt_r2_key").notNull(),
    receiptMimeType: text("receipt_mime_type").notNull(),
    referenceNote: text("reference_note").notNull().default(""),
    status: text("status").notNull().default("pending"),
    reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewNote: text("review_note"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("manual_payment_sessions_user_idx").on(t.userId, t.createdAt),
    index("manual_payment_sessions_reviewed_by_idx").on(t.reviewedBy),
    index("manual_payment_sessions_status_idx").on(t.status, t.createdAt),
    check("manual_payment_plan_chk", sql`${t.planTier} IN ('free', 'creator', 'pro', 'studio')`),
    check(
      "manual_payment_period_chk",
      sql`${t.billingPeriod} IN ('monthly', 'annual', 'one_time')`,
    ),
    check("manual_payment_amount_chk", sql`${t.amountCents} > 0`),
    check("manual_payment_currency_chk", sql`${t.currency} IN ('EGP', 'USD')`),
    check("manual_payment_mime_chk", sql`${t.receiptMimeType} IN ('image/png', 'image/webp')`),
    check("manual_payment_status_chk", sql`${t.status} IN ('pending', 'approved', 'rejected')`),
  ],
);
