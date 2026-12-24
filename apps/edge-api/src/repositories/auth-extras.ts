import {
  authUsers,
  extractDrizzleRows,
  type MuejamDatabase,
  otpCodes,
  passwordResetTokens,
  sql,
  users,
} from "@muejam/db";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import type { IAuthExtrasStore, OtpRecord, UserMeDto } from "../routes/auth-extras";

export interface DrizzleAuthExtrasStoreOptions {
  readonly onMarkEmailVerified?: (emailLower: string) => Promise<void>;
  readonly onResetPasswordByEmail?: (emailLower: string, newPassword: string) => Promise<boolean>;
}

/**
 * PostgreSQL/Drizzle backing store for 6-digit OTP verification, DB-backed send
 * rate limiting, password reset tokens, and `/api/auth/me`.
 */
export function createDrizzleAuthExtrasStore(
  db: MuejamDatabase,
  options: DrizzleAuthExtrasStoreOptions = {},
): IAuthExtrasStore {
  return {
    async getMe(userId: string): Promise<UserMeDto | null> {
      const result = await db.execute(
        sql`SELECT id, email, display_name, avatar_r2_key, mfa_enabled FROM users WHERE id = ${userId}::uuid LIMIT 1`,
      );
      const row = extractDrizzleRows(result)[0];
      if (row === undefined || typeof row !== "object" || row === null) return null;
      const r = row as Record<string, unknown>;
      if (typeof r.id !== "string" || typeof r.email !== "string") return null;
      return {
        id: r.id,
        email: r.email,
        displayName: typeof r.display_name === "string" ? r.display_name : "",
        avatarUrl: typeof r.avatar_r2_key === "string" ? "/api/profile/avatar" : null,
        mfaEnabled: Boolean(r.mfa_enabled),
      };
    },

    async countRecentOtpSends(emailLower: string, sinceMs: number): Promise<number> {
      const rows = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(otpCodes)
        .where(and(eq(otpCodes.emailLower, emailLower), gt(otpCodes.createdAt, new Date(sinceMs))));
      return Number(rows[0]?.count ?? 0);
    },

    async userExistsByEmail(emailLower: string): Promise<boolean> {
      const rows = await db
        .select({ id: authUsers.id })
        .from(authUsers)
        .where(sql`lower(${authUsers.email}) = ${emailLower}`)
        .limit(1);
      return rows.length > 0;
    },

    async saveOtp(
      emailLower: string,
      purpose: string,
      codeHash: string,
      expiresAtMs: number,
    ): Promise<void> {
      await db.insert(otpCodes).values({
        emailLower,
        purpose,
        codeHash,
        expiresAt: new Date(expiresAtMs),
      });
    },

    async getLatestOtp(emailLower: string, purpose: string): Promise<OtpRecord | null> {
      const rows = await db
        .select({
          id: otpCodes.id,
          codeHash: otpCodes.codeHash,
          attempts: otpCodes.attempts,
          expiresAt: otpCodes.expiresAt,
          consumedAt: otpCodes.consumedAt,
        })
        .from(otpCodes)
        .where(and(eq(otpCodes.emailLower, emailLower), eq(otpCodes.purpose, purpose)))
        .orderBy(desc(otpCodes.createdAt))
        .limit(1);
      const row = rows[0];
      if (row === undefined) return null;
      return {
        id: row.id,
        codeHash: row.codeHash,
        attempts: row.attempts,
        expiresAtMs: row.expiresAt.getTime(),
        consumed: row.consumedAt !== null,
      };
    },

    async incrementOtpAttempts(id: string): Promise<void> {
      await db
        .update(otpCodes)
        .set({ attempts: sql`${otpCodes.attempts} + 1` })
        .where(and(eq(otpCodes.id, id), isNull(otpCodes.consumedAt)));
    },

    async consumeOtp(id: string): Promise<void> {
      await db
        .update(otpCodes)
        .set({ consumedAt: new Date() })
        .where(and(eq(otpCodes.id, id), isNull(otpCodes.consumedAt)));
    },

    async consumeOtpAtomic(id: string): Promise<boolean> {
      const updated = await db
        .update(otpCodes)
        .set({ consumedAt: new Date() })
        .where(and(eq(otpCodes.id, id), isNull(otpCodes.consumedAt)))
        .returning({ id: otpCodes.id });
      return updated.length > 0;
    },

    async markEmailVerified(emailLower: string): Promise<void> {
      await db
        .update(authUsers)
        .set({ emailVerified: true, updatedAt: new Date() })
        .where(sql`lower(${authUsers.email}) = ${emailLower}`);
      await options.onMarkEmailVerified?.(emailLower);
    },

    async resetPasswordByEmail(emailLower: string, newPassword: string): Promise<boolean> {
      if (options.onResetPasswordByEmail === undefined) return false;
      return options.onResetPasswordByEmail(emailLower, newPassword);
    },

    async consumeResetTokenAndUpdatePassword(
      tokenHash: string,
      newPassword: string,
      nowMs: number,
    ): Promise<boolean> {
      const updated = await db
        .update(passwordResetTokens)
        .set({ usedAt: new Date(nowMs) })
        .where(
          and(
            eq(passwordResetTokens.tokenHash, tokenHash),
            isNull(passwordResetTokens.usedAt),
            gt(passwordResetTokens.expiresAt, new Date(nowMs)),
          ),
        )
        .returning({ userId: passwordResetTokens.userId });
      const row = updated[0];
      if (row === undefined) return false;
      const userRows = await db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, row.userId))
        .limit(1);
      const email = userRows[0]?.email;
      if (email === undefined || options.onResetPasswordByEmail === undefined) return false;
      return options.onResetPasswordByEmail(email.toLowerCase(), newPassword);
    },
  };
}
