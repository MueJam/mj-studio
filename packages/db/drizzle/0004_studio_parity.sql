-- Additive Studio parity schema migration (`0004_studio_parity.sql`, T-041).
-- Strictly backward-compatible with `0000_init.sql`, `0001_ledger_functions.sql`,
-- `0002_app_endpoints.sql`, and `0003_better_auth.sql`.
-- Enforces tenant-scoped composite FKs, explicit FK indexes, zero hardcoded admin UUIDs,
-- and uses exclusively uuid, text, and timestamptz column types.

-- 1. RBAC Admin Roles & Audit Log (replaces legacy hardcoded single-UUID SQL)
CREATE TABLE IF NOT EXISTS "admin_roles" (
  "user_id" uuid PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "role" text NOT NULL CHECK ("role" IN ('super_admin', 'payment_reviewer')),
  "granted_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "revoked_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "admin_roles_granted_by_idx" ON "admin_roles"("granted_by");
CREATE INDEX IF NOT EXISTS "admin_roles_active_role_idx" ON "admin_roles"("role") WHERE "revoked_at" IS NULL;

CREATE TABLE IF NOT EXISTS "admin_audit_log" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "actor_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "action" text NOT NULL,
  "target_type" text NOT NULL,
  "target_id" text NOT NULL,
  "metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "admin_audit_log_actor_idx" ON "admin_audit_log"("actor_user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "admin_audit_log_target_idx" ON "admin_audit_log"("target_type", "target_id");

-- 2. Manual Payment Sessions (receipt proof magic-byte validated PNG/WebP)
CREATE TABLE IF NOT EXISTS "manual_payment_sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "plan_tier" text NOT NULL CHECK ("plan_tier" IN ('free', 'creator', 'pro', 'studio')),
  "billing_period" text NOT NULL CHECK ("billing_period" IN ('monthly', 'annual', 'one_time')),
  "amount_cents" integer NOT NULL CHECK ("amount_cents" > 0),
  "currency" text NOT NULL CHECK ("currency" IN ('EGP', 'USD')),
  "receipt_r2_key" text NOT NULL,
  "receipt_mime_type" text NOT NULL CHECK ("receipt_mime_type" IN ('image/png', 'image/webp')),
  "reference_note" text NOT NULL DEFAULT '',
  "status" text NOT NULL DEFAULT 'pending' CHECK ("status" IN ('pending', 'approved', 'rejected')),
  "reviewed_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "review_note" text,
  "reviewed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "manual_payment_sessions_user_idx" ON "manual_payment_sessions"("user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "manual_payment_sessions_reviewed_by_idx" ON "manual_payment_sessions"("reviewed_by");
CREATE INDEX IF NOT EXISTS "manual_payment_sessions_status_idx" ON "manual_payment_sessions"("status", "created_at" DESC);

-- 3. Project Folders & Additive Project Columns
CREATE TABLE IF NOT EXISTS "project_folders" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "color_token" text NOT NULL DEFAULT 'amber',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "project_folders_id_owner_uidx" UNIQUE ("id", "owner_id")
);
CREATE INDEX IF NOT EXISTS "project_folders_owner_idx" ON "project_folders"("owner_id");

ALTER TABLE "projects"
  ADD COLUMN IF NOT EXISTS "folder_id" uuid,
  ADD COLUMN IF NOT EXISTS "ai_metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$ BEGIN
  ALTER TABLE "projects"
    ADD CONSTRAINT "projects_folder_owner_fk"
    FOREIGN KEY ("folder_id", "owner_id")
    REFERENCES "project_folders"("id", "owner_id")
    ON DELETE SET NULL ("folder_id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS "projects_folder_owner_idx" ON "projects"("folder_id", "owner_id");

DO $$ BEGIN
  ALTER TABLE "project_assets"
    ADD CONSTRAINT "project_assets_id_owner_uidx" UNIQUE ("id", "owner_id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 4. Project Editor Blocks
CREATE TABLE IF NOT EXISTS "project_blocks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" uuid NOT NULL,
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "block_index" integer NOT NULL CHECK ("block_index" >= 0),
  "title" text NOT NULL DEFAULT '',
  "content_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "voice_id" text,
  "audio_asset_id" uuid,
  "duration_flicks" bigint CHECK ("duration_flicks" IS NULL OR "duration_flicks" >= 1),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "project_blocks_project_index_uidx" UNIQUE ("project_id", "block_index"),
  CONSTRAINT "project_blocks_project_owner_fk"
    FOREIGN KEY ("project_id", "owner_id") REFERENCES "projects"("id", "owner_id") ON DELETE CASCADE,
  CONSTRAINT "project_blocks_audio_asset_owner_fk"
    FOREIGN KEY ("audio_asset_id", "owner_id") REFERENCES "project_assets"("id", "owner_id") ON DELETE SET NULL ("audio_asset_id")
);
CREATE INDEX IF NOT EXISTS "project_blocks_owner_idx" ON "project_blocks"("owner_id");
CREATE INDEX IF NOT EXISTS "project_blocks_project_owner_idx" ON "project_blocks"("project_id", "owner_id");
CREATE INDEX IF NOT EXISTS "project_blocks_audio_asset_owner_idx" ON "project_blocks"("audio_asset_id", "owner_id");

-- 5. Reusable Templates
CREATE TABLE IF NOT EXISTS "templates" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "category" text NOT NULL DEFAULT 'general',
  "is_public" boolean NOT NULL DEFAULT false,
  "snapshot_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "thumbnail_r2_key" text,
  "use_count" integer NOT NULL DEFAULT 0 CHECK ("use_count" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "templates_owner_idx" ON "templates"("owner_id", "updated_at" DESC);
CREATE INDEX IF NOT EXISTS "templates_public_idx" ON "templates"("is_public", "updated_at" DESC) WHERE "is_public" = true;

-- 6. Standalone AI Tool Generations
CREATE TABLE IF NOT EXISTS "ai_tool_generations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "project_id" uuid,
  "tool_id" text NOT NULL,
  "title" text NOT NULL DEFAULT '',
  "status" text NOT NULL DEFAULT 'completed' CHECK ("status" IN ('queued', 'processing', 'completed', 'failed')),
  "input_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "output_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "asset_urls_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "credits_used" integer NOT NULL DEFAULT 0 CHECK ("credits_used" >= 0),
  "provider" text,
  "model" text,
  "is_favorite" boolean NOT NULL DEFAULT false,
  "archived_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ai_tool_generations_project_owner_fk"
    FOREIGN KEY ("project_id", "owner_id") REFERENCES "projects"("id", "owner_id") ON DELETE SET NULL ("project_id")
);
CREATE INDEX IF NOT EXISTS "ai_tool_generations_owner_idx" ON "ai_tool_generations"("owner_id");
CREATE INDEX IF NOT EXISTS "ai_tool_generations_owner_tool_idx" ON "ai_tool_generations"("owner_id", "tool_id", "created_at" DESC) WHERE "archived_at" IS NULL;
CREATE INDEX IF NOT EXISTS "ai_tool_generations_project_owner_idx" ON "ai_tool_generations"("project_id", "owner_id");

-- 7. AI Director Generation Jobs & Intermediate Outputs
CREATE TABLE IF NOT EXISTS "ai_generation_jobs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" uuid NOT NULL,
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "job_type" text NOT NULL DEFAULT 'ai_director' CHECK ("job_type" IN ('ai_director', 'studio_director', 'tool_job')),
  "status" text NOT NULL DEFAULT 'queued' CHECK (
    "status" IN ('queued', 'running', 'waiting_provider', 'saving', 'completed', 'partial', 'failed', 'cancel_requested', 'cancelled')
  ),
  "stage" text NOT NULL DEFAULT 'understanding',
  "progress_pct" integer NOT NULL DEFAULT 0 CHECK ("progress_pct" >= 0 AND "progress_pct" <= 100),
  "prompt" text NOT NULL,
  "config_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "result_json" jsonb,
  "error_code" text,
  "error_message" text,
  "worker_id" text,
  "worker_lease_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "started_at" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "completed_at" timestamptz,
  CONSTRAINT "ai_generation_jobs_id_owner_uidx" UNIQUE ("id", "owner_id"),
  CONSTRAINT "ai_generation_jobs_project_owner_fk"
    FOREIGN KEY ("project_id", "owner_id") REFERENCES "projects"("id", "owner_id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "ai_generation_jobs_owner_idx" ON "ai_generation_jobs"("owner_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "ai_generation_jobs_project_owner_idx" ON "ai_generation_jobs"("project_id", "owner_id");

CREATE TABLE IF NOT EXISTS "ai_generation_outputs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "job_id" uuid NOT NULL,
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "output_kind" text NOT NULL,
  "asset_id" uuid,
  "payload_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ai_generation_outputs_job_owner_fk"
    FOREIGN KEY ("job_id", "owner_id") REFERENCES "ai_generation_jobs"("id", "owner_id") ON DELETE CASCADE,
  CONSTRAINT "ai_generation_outputs_asset_owner_fk"
    FOREIGN KEY ("asset_id", "owner_id") REFERENCES "project_assets"("id", "owner_id") ON DELETE SET NULL ("asset_id")
);
CREATE INDEX IF NOT EXISTS "ai_generation_outputs_owner_idx" ON "ai_generation_outputs"("owner_id");
CREATE INDEX IF NOT EXISTS "ai_generation_outputs_job_owner_idx" ON "ai_generation_outputs"("job_id", "owner_id");
CREATE INDEX IF NOT EXISTS "ai_generation_outputs_asset_owner_idx" ON "ai_generation_outputs"("asset_id", "owner_id");

-- 8. Creation Chat Production Jobs & Creative Brain Idempotency Cache
CREATE TABLE IF NOT EXISTS "creation_production_jobs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" uuid NOT NULL,
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "job_type" text NOT NULL CHECK ("job_type" IN ('creative_analysis', 'video_production')),
  "status" text NOT NULL DEFAULT 'queued' CHECK (
    "status" IN ('queued', 'running', 'completed', 'failed', 'cancel_requested', 'cancelled')
  ),
  "idempotency_key" text,
  "current_step_key" text,
  "progress_pct" integer NOT NULL DEFAULT 0 CHECK ("progress_pct" >= 0 AND "progress_pct" <= 100),
  "steps_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "input_payload_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "checkpoint_json" jsonb,
  "result_summary_json" jsonb,
  "error_code" text,
  "error_message" text,
  "retry_count" integer NOT NULL DEFAULT 0 CHECK ("retry_count" >= 0),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "started_at" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "completed_at" timestamptz,
  CONSTRAINT "creation_production_jobs_project_owner_fk"
    FOREIGN KEY ("project_id", "owner_id") REFERENCES "projects"("id", "owner_id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "creation_production_jobs_owner_idx" ON "creation_production_jobs"("owner_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "creation_production_jobs_project_owner_idx" ON "creation_production_jobs"("project_id", "owner_id");
CREATE UNIQUE INDEX IF NOT EXISTS "creation_production_jobs_project_idem_uidx"
  ON "creation_production_jobs"("project_id", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "creative_plan_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "idempotency_key" text NOT NULL,
  "request_fingerprint" text NOT NULL,
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "project_id" uuid,
  "status" text NOT NULL DEFAULT 'running' CHECK ("status" IN ('running', 'completed', 'failed')),
  "revision_number" integer NOT NULL DEFAULT 1 CHECK ("revision_number" >= 1),
  "is_explicit_regeneration" boolean NOT NULL DEFAULT false,
  "plan_json" jsonb,
  "validation_json" jsonb,
  "telemetry_json" jsonb,
  "error_code" text,
  "error_message" text,
  "lease_expires_at" timestamptz NOT NULL DEFAULT (now() + interval '12 minutes'),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "completed_at" timestamptz,
  CONSTRAINT "creative_plan_requests_owner_idem_uidx" UNIQUE ("owner_id", "idempotency_key"),
  CONSTRAINT "creative_plan_requests_project_owner_fk"
    FOREIGN KEY ("project_id", "owner_id") REFERENCES "projects"("id", "owner_id") ON DELETE SET NULL ("project_id")
);
CREATE INDEX IF NOT EXISTS "creative_plan_requests_owner_fp_idx" ON "creative_plan_requests"("owner_id", "request_fingerprint", "updated_at" DESC);
CREATE INDEX IF NOT EXISTS "creative_plan_requests_project_owner_idx" ON "creative_plan_requests"("project_id", "owner_id");

-- 9. Egyptian Voice Catalog & Cloud/Local Transcript Jobs
CREATE TABLE IF NOT EXISTS "egyptian_voice_catalog" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "voice_id" text NOT NULL UNIQUE,
  "provider" text NOT NULL DEFAULT 'elevenlabs' CHECK ("provider" IN ('elevenlabs', 'muejam')),
  "display_name_ar" text NOT NULL,
  "display_name_en" text NOT NULL,
  "dialect" text NOT NULL DEFAULT 'egyptian_cairo',
  "gender" text NOT NULL DEFAULT 'neutral' CHECK ("gender" IN ('male', 'female', 'neutral')),
  "style_tags_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "preview_r2_key" text,
  "is_active" boolean NOT NULL DEFAULT true,
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "egyptian_voice_catalog_active_idx" ON "egyptian_voice_catalog"("is_active", "sort_order");

CREATE TABLE IF NOT EXISTS "transcript_jobs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "project_id" uuid,
  "asset_id" uuid,
  "provider" text NOT NULL CHECK ("provider" IN ('local_parakeet', 'assemblyai', 'runpod', 'kimi')),
  "provider_job_id" text,
  "status" text NOT NULL DEFAULT 'queued' CHECK ("status" IN ('queued', 'processing', 'completed', 'failed', 'cancelled')),
  "language" text,
  "result_json" jsonb,
  "error_message" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "completed_at" timestamptz,
  CONSTRAINT "transcript_jobs_project_owner_fk"
    FOREIGN KEY ("project_id", "owner_id") REFERENCES "projects"("id", "owner_id") ON DELETE SET NULL ("project_id"),
  CONSTRAINT "transcript_jobs_asset_owner_fk"
    FOREIGN KEY ("asset_id", "owner_id") REFERENCES "project_assets"("id", "owner_id") ON DELETE SET NULL ("asset_id")
);
CREATE INDEX IF NOT EXISTS "transcript_jobs_owner_idx" ON "transcript_jobs"("owner_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "transcript_jobs_project_owner_idx" ON "transcript_jobs"("project_id", "owner_id");
CREATE INDEX IF NOT EXISTS "transcript_jobs_asset_owner_idx" ON "transcript_jobs"("asset_id", "owner_id");

-- 10. YouTube Connected Channels & Publish Jobs (AES-256-GCM encrypted OAuth tokens)
CREATE TABLE IF NOT EXISTS "youtube_channels" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "google_account_id" text,
  "channel_id" text NOT NULL,
  "channel_title" text NOT NULL,
  "thumbnail_url" text,
  "encrypted_refresh_token" text NOT NULL,
  "encrypted_access_token" text,
  "token_expires_at" timestamptz,
  "scope" text,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "youtube_channels_owner_channel_uidx" UNIQUE ("owner_id", "channel_id")
);
CREATE INDEX IF NOT EXISTS "youtube_channels_owner_idx" ON "youtube_channels"("owner_id", "is_active");

CREATE TABLE IF NOT EXISTS "youtube_publish_jobs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "project_id" uuid,
  "channel_id" text NOT NULL,
  "youtube_video_id" text,
  "title" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "tags_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "privacy_status" text NOT NULL DEFAULT 'private' CHECK ("privacy_status" IN ('private', 'unlisted', 'public')),
  "status" text NOT NULL DEFAULT 'pending' CHECK ("status" IN ('pending', 'uploading', 'processing', 'published', 'failed')),
  "upload_progress_pct" integer NOT NULL DEFAULT 0 CHECK ("upload_progress_pct" >= 0 AND "upload_progress_pct" <= 100),
  "upload_session_url_enc" text,
  "error_message" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "completed_at" timestamptz,
  CONSTRAINT "youtube_publish_jobs_project_owner_fk"
    FOREIGN KEY ("project_id", "owner_id") REFERENCES "projects"("id", "owner_id") ON DELETE SET NULL ("project_id")
);
CREATE INDEX IF NOT EXISTS "youtube_publish_jobs_owner_idx" ON "youtube_publish_jobs"("owner_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "youtube_publish_jobs_project_owner_idx" ON "youtube_publish_jobs"("project_id", "owner_id");
