CREATE TYPE "public"."ai_job_status" AS ENUM('queued', 'running', 'succeeded', 'failed', 'released');--> statement-breakpoint
CREATE TYPE "public"."asset_media_type" AS ENUM('video', 'image', 'audio', 'vector');--> statement-breakpoint
CREATE TYPE "public"."billing_period" AS ENUM('monthly', 'annual');--> statement-breakpoint
CREATE TYPE "public"."color_space" AS ENUM('rec709', 'bt2020_pq', 'bt2020_hlg');--> statement-breakpoint
CREATE TYPE "public"."credit_ledger_status" AS ENUM('pending', 'reserved', 'settled', 'released', 'refunded');--> statement-breakpoint
CREATE TYPE "public"."plan_tier" AS ENUM('free', 'creator', 'pro', 'studio');--> statement-breakpoint
CREATE TYPE "public"."subscription_status" AS ENUM('trialing', 'active', 'past_due', 'paused', 'canceled');--> statement-breakpoint
CREATE TABLE "ai_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"fingerprint_sha256" text NOT NULL,
	"status" "ai_job_status" DEFAULT 'queued' NOT NULL,
	"provider" text NOT NULL,
	"model_id" text NOT NULL,
	"reservation_id" uuid,
	"lease_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_jobs_fingerprint_hex_chk" CHECK ("ai_jobs"."fingerprint_sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "brand_kits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"fonts_json" jsonb NOT NULL,
	"palette_json" jsonb NOT NULL,
	"logo_r2_key" text,
	"logo_mime_type" text,
	"caption_preset_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "brand_kits_logo_mime_chk" CHECK ("brand_kits"."logo_mime_type" IS NULL OR "brand_kits"."logo_mime_type" IN ('image/png', 'image/webp')),
	CONSTRAINT "brand_kits_logo_pair_chk" CHECK (("brand_kits"."logo_r2_key" IS NULL) = ("brand_kits"."logo_mime_type" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "credit_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_tx_id" text NOT NULL,
	"delta_credits" bigint NOT NULL,
	"status" "credit_ledger_status" NOT NULL,
	"amount_cents" integer,
	"currency" text,
	"billing_period" "billing_period",
	"metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_ledger_provider_tx_uidx" UNIQUE("provider","provider_tx_id"),
	CONSTRAINT "credit_ledger_provider_keys_nonempty_chk" CHECK (length("credit_ledger"."provider") >= 1 AND length("credit_ledger"."provider_tx_id") >= 1),
	CONSTRAINT "credit_ledger_amount_nonneg_chk" CHECK ("credit_ledger"."amount_cents" IS NULL OR "credit_ledger"."amount_cents" >= 0),
	CONSTRAINT "credit_ledger_currency_iso_chk" CHECK ("credit_ledger"."currency" IS NULL OR "credit_ledger"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
CREATE TABLE "project_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"sha256" text NOT NULL,
	"r2_key" text NOT NULL,
	"media_type" "asset_media_type" NOT NULL,
	"duration_flicks" bigint,
	"master_w" integer,
	"master_h" integer,
	"size_bytes" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_assets_owner_project_sha_uidx" UNIQUE("owner_id","project_id","sha256"),
	CONSTRAINT "project_assets_sha256_hex_chk" CHECK ("project_assets"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "project_assets_size_nonneg_chk" CHECK ("project_assets"."size_bytes" >= 0),
	CONSTRAINT "project_assets_dims_by_type_chk" CHECK (("project_assets"."media_type" = 'audio' AND "project_assets"."master_w" IS NULL AND "project_assets"."master_h" IS NULL) OR ("project_assets"."media_type" IN ('video', 'image', 'vector') AND "project_assets"."master_w" IS NOT NULL AND "project_assets"."master_h" IS NOT NULL AND "project_assets"."master_w" >= 1 AND "project_assets"."master_h" >= 1)),
	CONSTRAINT "project_assets_duration_by_type_chk" CHECK (("project_assets"."media_type" IN ('video', 'audio') AND "project_assets"."duration_flicks" IS NOT NULL AND "project_assets"."duration_flicks" >= 1) OR ("project_assets"."media_type" IN ('image', 'vector') AND ("project_assets"."duration_flicks" IS NULL OR "project_assets"."duration_flicks" >= 1)))
);
--> statement-breakpoint
CREATE TABLE "project_tx_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"rev" bigint NOT NULL,
	"tx_id" uuid NOT NULL,
	"ops_cbor" "bytea" NOT NULL,
	"provenance_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_tx_log_tx_id_unique" UNIQUE("tx_id"),
	CONSTRAINT "project_tx_log_project_rev_uidx" UNIQUE("project_id","rev"),
	CONSTRAINT "project_tx_log_rev_pos_chk" CHECK ("project_tx_log"."rev" >= 1)
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"title" text NOT NULL,
	"timeline_rev" bigint DEFAULT 0 NOT NULL,
	"doc_hash" "bytea",
	"fps_num" integer NOT NULL,
	"fps_den" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"color_space" "color_space" DEFAULT 'rec709' NOT NULL,
	"audio_sample_rate" integer DEFAULT 48000 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "projects_id_owner_uidx" UNIQUE("id","owner_id"),
	CONSTRAINT "projects_id_owner_workspace_uidx" UNIQUE("id","owner_id","workspace_id"),
	CONSTRAINT "projects_fps_pos_chk" CHECK ("projects"."fps_num" >= 1 AND "projects"."fps_den" >= 1),
	CONSTRAINT "projects_dims_pos_chk" CHECK ("projects"."width" >= 1 AND "projects"."height" >= 1),
	CONSTRAINT "projects_timeline_rev_nonneg_chk" CHECK ("projects"."timeline_rev" >= 0),
	CONSTRAINT "projects_audio_sample_rate_chk" CHECK ("projects"."audio_sample_rate" IN (44100, 48000, 88200, 96000, 176400, 192000)),
	CONSTRAINT "projects_doc_hash_len_chk" CHECK ("projects"."doc_hash" IS NULL OR octet_length("projects"."doc_hash") = 32)
);
--> statement-breakpoint
CREATE TABLE "recipes" (
	"slug" text PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"preset_json" jsonb NOT NULL,
	"is_public" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recipes_slug_format_chk" CHECK ("recipes"."slug" ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
	CONSTRAINT "recipes_preset_size_chk" CHECK (octet_length("recipes"."preset_json"::text) <= 32768)
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"refresh_token_hash" text NOT NULL,
	"user_agent" text,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_refresh_token_hash_unique" UNIQUE("refresh_token_hash")
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"plan_tier" "plan_tier" DEFAULT 'free' NOT NULL,
	"billing_period" "billing_period" DEFAULT 'monthly' NOT NULL,
	"status" "subscription_status" DEFAULT 'active' NOT NULL,
	"provider" text NOT NULL,
	"provider_subscription_id" text,
	"monthly_credit_grant" bigint DEFAULT 0 NOT NULL,
	"rollover_cap_credits" bigint DEFAULT 0 NOT NULL,
	"amount_cents" integer DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"current_period_start" timestamp with time zone NOT NULL,
	"current_period_end" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscriptions_grant_nonneg_chk" CHECK ("subscriptions"."monthly_credit_grant" >= 0),
	CONSTRAINT "subscriptions_rollover_cap_chk" CHECK ("subscriptions"."rollover_cap_credits" >= 0 AND "subscriptions"."rollover_cap_credits" <= "subscriptions"."monthly_credit_grant" * 2),
	CONSTRAINT "subscriptions_free_no_rollover_chk" CHECK ("subscriptions"."plan_tier" <> 'free' OR "subscriptions"."rollover_cap_credits" = 0),
	CONSTRAINT "subscriptions_amount_nonneg_chk" CHECK ("subscriptions"."amount_cents" >= 0),
	CONSTRAINT "subscriptions_currency_iso_chk" CHECK ("subscriptions"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "subscriptions_period_order_chk" CHECK ("subscriptions"."current_period_end" > "subscriptions"."current_period_start")
);
--> statement-breakpoint
CREATE TABLE "user_wallets" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"available" bigint DEFAULT 0 NOT NULL,
	"reserved" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_wallets_available_nonneg_chk" CHECK ("user_wallets"."available" >= 0),
	CONSTRAINT "user_wallets_reserved_nonneg_chk" CHECK ("user_wallets"."reserved" >= 0)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"display_name" text NOT NULL,
	"password_hash" text,
	"oauth_provider" text,
	"oauth_subject" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_id_owner_uidx" UNIQUE("id","owner_id")
);
--> statement-breakpoint
ALTER TABLE "ai_jobs" ADD CONSTRAINT "ai_jobs_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_jobs" ADD CONSTRAINT "ai_jobs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_jobs" ADD CONSTRAINT "ai_jobs_reservation_id_credit_ledger_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."credit_ledger"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_jobs" ADD CONSTRAINT "ai_jobs_project_owner_workspace_fk" FOREIGN KEY ("project_id","owner_id","workspace_id") REFERENCES "public"."projects"("id","owner_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_kits" ADD CONSTRAINT "brand_kits_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger" ADD CONSTRAINT "credit_ledger_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_assets" ADD CONSTRAINT "project_assets_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_assets" ADD CONSTRAINT "project_assets_project_owner_fk" FOREIGN KEY ("project_id","owner_id") REFERENCES "public"."projects"("id","owner_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_tx_log" ADD CONSTRAINT "project_tx_log_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_workspace_owner_fk" FOREIGN KEY ("workspace_id","owner_id") REFERENCES "public"."workspaces"("id","owner_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_wallets" ADD CONSTRAINT "user_wallets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_jobs_owner_id_idx" ON "ai_jobs" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "ai_jobs_workspace_id_idx" ON "ai_jobs" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "ai_jobs_project_owner_ws_idx" ON "ai_jobs" USING btree ("project_id","owner_id","workspace_id");--> statement-breakpoint
CREATE INDEX "ai_jobs_reservation_id_idx" ON "ai_jobs" USING btree ("reservation_id");--> statement-breakpoint
CREATE INDEX "ai_jobs_tenant_fp_idx" ON "ai_jobs" USING btree ("owner_id","workspace_id","fingerprint_sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_jobs_active_dedup_uidx" ON "ai_jobs" USING btree ("owner_id","workspace_id","fingerprint_sha256") WHERE "ai_jobs"."status" IN ('queued', 'running');--> statement-breakpoint
CREATE INDEX "ai_jobs_lease_recovery_idx" ON "ai_jobs" USING btree ("lease_until") WHERE "ai_jobs"."status" IN ('queued', 'running');--> statement-breakpoint
CREATE INDEX "brand_kits_owner_id_idx" ON "brand_kits" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "credit_ledger_user_id_idx" ON "credit_ledger" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "credit_ledger_user_created_idx" ON "credit_ledger" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "project_assets_owner_id_idx" ON "project_assets" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "project_assets_project_owner_idx" ON "project_assets" USING btree ("project_id","owner_id");--> statement-breakpoint
CREATE INDEX "project_tx_log_project_id_idx" ON "project_tx_log" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "projects_owner_id_idx" ON "projects" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "projects_workspace_id_idx" ON "projects" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "projects_workspace_owner_idx" ON "projects" USING btree ("workspace_id","owner_id");--> statement-breakpoint
CREATE INDEX "recipes_owner_id_idx" ON "recipes" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "recipes_public_slug_idx" ON "recipes" USING btree ("slug") WHERE "recipes"."is_public" = true;--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_active_user_idx" ON "sessions" USING btree ("user_id","expires_at") WHERE "sessions"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "subscriptions_user_id_idx" ON "subscriptions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "subscriptions_provider_sub_uidx" ON "subscriptions" USING btree ("provider","provider_subscription_id") WHERE "subscriptions"."provider_subscription_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "subscriptions_one_live_per_user_uidx" ON "subscriptions" USING btree ("user_id") WHERE "subscriptions"."status" IN ('trialing', 'active', 'past_due', 'paused');--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_uidx" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE UNIQUE INDEX "users_oauth_provider_subject_uidx" ON "users" USING btree ("oauth_provider","oauth_subject") WHERE "users"."oauth_provider" IS NOT NULL AND "users"."oauth_subject" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "workspaces_owner_id_idx" ON "workspaces" USING btree ("owner_id");