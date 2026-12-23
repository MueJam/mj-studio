import { pgEnum } from "drizzle-orm/pg-core";

/** Subscription plan tiers aligned with `GTM_AND_ECONOMICS.md §4.1`. */
export const planTierEnum = pgEnum("plan_tier", ["free", "creator", "pro", "studio"]);

/** Billing cadence for subscriptions and ledger verification (`REQ-SEC-07`). */
export const billingPeriodEnum = pgEnum("billing_period", ["monthly", "annual"]);

/** Lifecycle status for creator subscriptions. */
export const subscriptionStatusEnum = pgEnum("subscription_status", [
  "trialing",
  "active",
  "past_due",
  "paused",
  "canceled",
]);

/** Exact credit ledger states mandated by `REQ-DATA-03` & `REQ-PUB-03`. */
export const creditLedgerStatusEnum = pgEnum("credit_ledger_status", [
  "pending",
  "reserved",
  "settled",
  "released",
  "refunded",
]);

/** Working color space enum aligned with `@muejam/sdk` `ColorSpaceId`. */
export const colorSpaceEnum = pgEnum("color_space", ["rec709", "bt2020_pq", "bt2020_hlg"]);

/** Discriminated stored asset media types (`project_assets`). */
export const assetMediaTypeEnum = pgEnum("asset_media_type", ["video", "image", "audio", "vector"]);

/** Tenant-scoped AI job execution & recovery status. */
export const aiJobStatusEnum = pgEnum("ai_job_status", [
  "queued",
  "running",
  "succeeded",
  "failed",
  "released",
]);
