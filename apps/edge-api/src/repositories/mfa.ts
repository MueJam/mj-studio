import { extractDrizzleRows, type MuejamDatabase, sql } from "@muejam/db";
import type { IMfaRepository, MfaUserRecord } from "../routes/mfa";

/** PostgreSQL/Drizzle backing store for per-user RFC 6238 TOTP MFA state. */
export function createDrizzleMfaRepository(db: MuejamDatabase): IMfaRepository {
  return {
    async getMfaState(userId: string): Promise<MfaUserRecord | null> {
      const result = await db.execute(
        sql`SELECT id, email, mfa_secret_enc, mfa_enabled FROM users WHERE id = ${userId}::uuid LIMIT 1`,
      );
      const row = extractDrizzleRows(result)[0];
      if (row === undefined || typeof row !== "object" || row === null) return null;
      const r = row as Record<string, unknown>;
      if (typeof r.id !== "string" || typeof r.email !== "string") return null;
      return {
        userId: r.id,
        email: r.email,
        mfaSecretEnc: typeof r.mfa_secret_enc === "string" ? r.mfa_secret_enc : null,
        mfaEnabled: Boolean(r.mfa_enabled),
      };
    },

    async savePendingSecret(userId: string, mfaSecretEnc: string): Promise<boolean> {
      const result = await db.execute(
        sql`UPDATE users SET mfa_secret_enc = ${mfaSecretEnc}, updated_at = now() WHERE id = ${userId}::uuid RETURNING id`,
      );
      return extractDrizzleRows(result).length > 0;
    },

    async markMfaEnabled(userId: string, _verifiedStep: number): Promise<boolean> {
      const result = await db.execute(
        sql`UPDATE users SET mfa_enabled = true, updated_at = now() WHERE id = ${userId}::uuid RETURNING id`,
      );
      return extractDrizzleRows(result).length > 0;
    },
  };
}
