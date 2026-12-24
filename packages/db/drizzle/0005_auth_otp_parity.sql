-- Additive migration bringing legacy Studio user profile & OTP index parity (`0005_auth_otp_parity.sql`).
-- Strictly backward-compatible with `0000_init.sql`..`0004_studio_parity.sql`.

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "phone_number" text,
  ADD COLUMN IF NOT EXISTS "locale" text NOT NULL DEFAULT 'ar',
  ADD COLUMN IF NOT EXISTS "profession" text,
  ADD COLUMN IF NOT EXISTS "onboarding_completed" boolean NOT NULL DEFAULT false;

DO $$ BEGIN
  ALTER TABLE "users"
    ADD CONSTRAINT "users_locale_chk"
    CHECK ("locale" IN ('ar', 'en'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Supports DB-backed OTP send rate limiting (e.g. 3 sends / 5 min per email).
CREATE INDEX IF NOT EXISTS "otp_codes_email_created_idx"
  ON "otp_codes"("email_lower", "created_at" DESC);
