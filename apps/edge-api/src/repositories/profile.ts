import { extractDrizzleRows, type MuejamDatabase } from "@muejam/db";
import { sql } from "drizzle-orm";
import type { IProfileRepository, ProfileRecord } from "../routes/profile";

interface RawProfileRow {
  readonly id: string;
  readonly email: string;
  readonly display_name: string;
  readonly avatar_r2_key: string | null;
  readonly avatar_mime_type: string | null;
}

const PROFILE_COLUMNS = sql`id, email, display_name, avatar_r2_key, avatar_mime_type`;

function mapProfileRow(row: unknown): ProfileRecord | null {
  if (row === null || typeof row !== "object") return null;
  const r = row as RawProfileRow;
  if (typeof r.id !== "string" || typeof r.email !== "string") return null;
  return {
    id: r.id,
    email: r.email,
    displayName: typeof r.display_name === "string" ? r.display_name : "",
    avatarKey: typeof r.avatar_r2_key === "string" ? r.avatar_r2_key : null,
    avatarMimeType:
      r.avatar_mime_type === "image/png" || r.avatar_mime_type === "image/webp"
        ? r.avatar_mime_type
        : null,
  };
}

/**
 * Profile repository over the PostgreSQL users table (avatar columns from
 * `0002_app_endpoints.sql`). Passwords are owned by Better Auth.
 */
export function createDrizzleProfileRepository(db: MuejamDatabase): IProfileRepository {
  async function getById(userId: string): Promise<ProfileRecord | null> {
    const rows = extractDrizzleRows(
      await db.execute(
        sql`SELECT ${PROFILE_COLUMNS} FROM users WHERE id = ${userId}::uuid LIMIT 1`,
      ),
    );
    return mapProfileRow(rows[0]);
  }

  return {
    getById,

    async updateDisplayName(userId, displayName) {
      const rows = extractDrizzleRows(
        await db.execute(
          sql`UPDATE users SET display_name = ${displayName}, updated_at = now()
              WHERE id = ${userId}::uuid
              RETURNING ${PROFILE_COLUMNS}`,
        ),
      );
      return mapProfileRow(rows[0]);
    },

    async changePassword() {
      // Settings uses Better Auth `changePassword`; legacy endpoint stays closed.
      return false;
    },

    async setAvatar(userId, key, mimeType) {
      const previous = await getById(userId);
      if (previous === null) return null;
      const rows = extractDrizzleRows(
        await db.execute(
          sql`UPDATE users
              SET avatar_r2_key = ${key}, avatar_mime_type = ${mimeType}, updated_at = now()
              WHERE id = ${userId}::uuid
              RETURNING ${PROFILE_COLUMNS}`,
        ),
      );
      const updated = mapProfileRow(rows[0]);
      if (updated === null) return null;
      return { previousKey: previous.avatarKey, updated };
    },
  };
}
