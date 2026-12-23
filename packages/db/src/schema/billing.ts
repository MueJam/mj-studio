import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  aiJobStatusEnum,
  billingPeriodEnum,
  creditLedgerStatusEnum,
  planTierEnum,
  subscriptionStatusEnum,
} from "./enums";
import { users, workspaces } from "./identity";
import { projects } from "./projects";
import { safeBigintInt53 } from "./types";

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    planTier: planTierEnum("plan_tier").notNull().default("free"),
    billingPeriod: billingPeriodEnum("billing_period").notNull().default("monthly"),
    status: subscriptionStatusEnum("status").notNull().default("active"),
    provider: text("provider").notNull(),
    providerSubscriptionId: text("provider_subscription_id"),
    monthlyCreditGrant: safeBigintInt53("monthly_credit_grant").notNull().default(0),
    rolloverCapCredits: safeBigintInt53("rollover_cap_credits").notNull().default(0),
    amountCents: integer("amount_cents").notNull().default(0),
    currency: text("currency").notNull().default("USD"),
    currentPeriodStart: timestamp("current_period_start", { withTimezone: true }).notNull(),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("subscriptions_user_id_idx").on(t.userId),
    uniqueIndex("subscriptions_provider_sub_uidx")
      .on(t.provider, t.providerSubscriptionId)
      .where(sql`${t.providerSubscriptionId} IS NOT NULL`),
    uniqueIndex("subscriptions_one_live_per_user_uidx")
      .on(t.userId)
      .where(sql`${t.status} IN ('trialing', 'active', 'past_due', 'paused')`),
    check("subscriptions_grant_nonneg_chk", sql`${t.monthlyCreditGrant} >= 0`),
    check(
      "subscriptions_rollover_cap_chk",
      sql`${t.rolloverCapCredits} >= 0 AND ${t.rolloverCapCredits} <= ${t.monthlyCreditGrant} * 2`,
    ),
    check(
      "subscriptions_free_no_rollover_chk",
      sql`${t.planTier} <> 'free' OR ${t.rolloverCapCredits} = 0`,
    ),
    check("subscriptions_amount_nonneg_chk", sql`${t.amountCents} >= 0`),
    check("subscriptions_currency_iso_chk", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check("subscriptions_period_order_chk", sql`${t.currentPeriodEnd} > ${t.currentPeriodStart}`),
  ],
);

export const userWallets = pgTable(
  "user_wallets",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    available: safeBigintInt53("available").notNull().default(0),
    reserved: safeBigintInt53("reserved").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("user_wallets_available_nonneg_chk", sql`${t.available} >= 0`),
    check("user_wallets_reserved_nonneg_chk", sql`${t.reserved} >= 0`),
  ],
);

export const creditLedger = pgTable(
  "credit_ledger",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerTxId: text("provider_tx_id").notNull(),
    deltaCredits: safeBigintInt53("delta_credits").notNull(),
    status: creditLedgerStatusEnum("status").notNull(),
    amountCents: integer("amount_cents"),
    currency: text("currency"),
    billingPeriod: billingPeriodEnum("billing_period"),
    metadataJson: jsonb("metadata_json").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Idempotency anchor for billing webhooks and internal `<job_id>:reserve|settle|release`.
    unique("credit_ledger_provider_tx_uidx").on(t.provider, t.providerTxId),
    index("credit_ledger_user_id_idx").on(t.userId),
    index("credit_ledger_user_created_idx").on(t.userId, t.createdAt),
    check(
      "credit_ledger_provider_keys_nonempty_chk",
      sql`length(${t.provider}) >= 1 AND length(${t.providerTxId}) >= 1`,
    ),
    check(
      "credit_ledger_amount_nonneg_chk",
      sql`${t.amountCents} IS NULL OR ${t.amountCents} >= 0`,
    ),
    check(
      "credit_ledger_currency_iso_chk",
      sql`${t.currency} IS NULL OR ${t.currency} ~ '^[A-Z]{3}$'`,
    ),
  ],
);

export const aiJobs = pgTable(
  "ai_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id").notNull(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    fingerprintSha256: text("fingerprint_sha256").notNull(),
    status: aiJobStatusEnum("status").notNull().default("queued"),
    provider: text("provider").notNull(),
    modelId: text("model_id").notNull(),
    // RESTRICT preserves immutable accounting linkage to credit_ledger (`T-025`).
    reservationId: uuid("reservation_id").references(() => creditLedger.id, {
      onDelete: "restrict",
    }),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ai_jobs_owner_id_idx").on(t.ownerId),
    index("ai_jobs_workspace_id_idx").on(t.workspaceId),
    index("ai_jobs_project_owner_ws_idx").on(t.projectId, t.ownerId, t.workspaceId),
    index("ai_jobs_reservation_id_idx").on(t.reservationId),
    index("ai_jobs_tenant_fp_idx").on(t.ownerId, t.workspaceId, t.fingerprintSha256),
    // Active-only dedup coalesces concurrent duplicates while letting failed/released jobs retry.
    uniqueIndex("ai_jobs_active_dedup_uidx")
      .on(t.ownerId, t.workspaceId, t.fingerprintSha256)
      .where(sql`${t.status} IN ('queued', 'running')`),
    index("ai_jobs_lease_recovery_idx")
      .on(t.leaseUntil)
      .where(sql`${t.status} IN ('queued', 'running')`),
    // Composite FK guarantees tenant ownership and workspace match the target project.
    foreignKey({
      columns: [t.projectId, t.ownerId, t.workspaceId],
      foreignColumns: [projects.id, projects.ownerId, projects.workspaceId],
      name: "ai_jobs_project_owner_workspace_fk",
    }).onDelete("cascade"),
    check("ai_jobs_fingerprint_hex_chk", sql`${t.fingerprintSha256} ~ '^[0-9a-f]{64}$'`),
  ],
);
