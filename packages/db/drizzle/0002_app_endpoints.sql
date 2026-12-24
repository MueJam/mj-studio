-- Additive migration for Wave 1–5 app endpoints (`0002_app_endpoints.sql`).
-- Strictly backward-compatible with `0000_init.sql` and `0001_ledger_functions.sql`.

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "avatar_r2_key" text,
  ADD COLUMN IF NOT EXISTS "avatar_mime_type" text,
  ADD COLUMN IF NOT EXISTS "mfa_enabled" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "mfa_secret_enc" text;

DO $$ BEGIN
  ALTER TABLE "users"
    ADD CONSTRAINT "users_avatar_mime_chk"
    CHECK ("avatar_mime_type" IS NULL OR "avatar_mime_type" IN ('image/png', 'image/webp'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "users"
    ADD CONSTRAINT "users_avatar_pair_chk"
    CHECK (("avatar_r2_key" IS NULL) = ("avatar_mime_type" IS NULL));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "password_reset_tokens" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL UNIQUE,
  "expires_at" timestamptz NOT NULL,
  "used_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "password_reset_tokens_user_idx" ON "password_reset_tokens"("user_id");

CREATE TABLE IF NOT EXISTS "otp_codes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "email_lower" text NOT NULL,
  "code_hash" text NOT NULL,
  "purpose" text NOT NULL CHECK ("purpose" IN ('verify_email', 'reset_password', 'login')),
  "attempts" integer NOT NULL DEFAULT 0 CHECK ("attempts" >= 0),
  "expires_at" timestamptz NOT NULL,
  "consumed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "otp_codes_email_purpose_idx" ON "otp_codes"("email_lower", "purpose", "expires_at");

CREATE TABLE IF NOT EXISTS "project_shares" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL UNIQUE,
  "expires_at" timestamptz,
  "revoked_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "project_shares_project_owner_idx" ON "project_shares"("project_id", "owner_id");

CREATE TABLE IF NOT EXISTS "project_voice_settings" (
  "project_id" uuid PRIMARY KEY REFERENCES "projects"("id") ON DELETE CASCADE,
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "settings_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "ai_job_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "job_id" uuid NOT NULL REFERENCES "ai_jobs"("id") ON DELETE CASCADE,
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "seq" integer NOT NULL CHECK ("seq" >= 1),
  "event_type" text NOT NULL,
  "payload_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE("job_id", "seq")
);
CREATE INDEX IF NOT EXISTS "ai_job_events_job_seq_idx" ON "ai_job_events"("job_id", "seq");

CREATE TABLE IF NOT EXISTS "voice_generations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "project_id" uuid REFERENCES "projects"("id") ON DELETE SET NULL,
  "asset_id" uuid REFERENCES "project_assets"("id") ON DELETE SET NULL,
  "voice_id" text NOT NULL,
  "text_sha256" text NOT NULL CHECK ("text_sha256" ~ '^[0-9a-f]{64}$'),
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "voice_generations_owner_created_idx" ON "voice_generations"("owner_id", "created_at");
