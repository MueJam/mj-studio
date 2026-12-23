import { type MuejamDatabase, sessions } from "@muejam/db";
import { and, eq, gt, isNull } from "drizzle-orm";
import type {
  ISessionRepository,
  SessionCreateInput,
  SessionRecord,
  SessionRotateInput,
  SessionRotateResult,
} from "./session-service";

type SessionRow = typeof sessions.$inferSelect;

export function createDrizzleSessionRepository(db: MuejamDatabase): ISessionRepository {
  return {
    async create(input: SessionCreateInput): Promise<void> {
      await db.insert(sessions).values({
        id: input.id,
        userId: input.userId,
        refreshTokenHash: input.refreshTokenHash,
        expiresAt: new Date(input.expiresAtMs),
        userAgent: input.userAgent ?? null,
      });
    },

    async findById(sessionId: string): Promise<SessionRecord | null> {
      const rows = await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);
      const row = rows[0];
      return row === undefined ? null : mapSessionRow(row);
    },

    async rotate(input: SessionRotateInput): Promise<SessionRotateResult> {
      const updated = await db
        .update(sessions)
        .set({
          refreshTokenHash: input.nextRefreshTokenHash,
          expiresAt: new Date(input.nextExpiresAtMs),
        })
        .where(
          and(
            eq(sessions.id, input.sessionId),
            eq(sessions.refreshTokenHash, input.expectedRefreshTokenHash),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, new Date(input.nowMs)),
          ),
        )
        .returning({ userId: sessions.userId });
      const rotatedRow = updated[0];
      if (rotatedRow !== undefined) return { status: "rotated", userId: rotatedRow.userId };

      const rows = await db
        .select()
        .from(sessions)
        .where(eq(sessions.id, input.sessionId))
        .limit(1);
      const existing = rows[0];
      if (existing === undefined || existing.revokedAt !== null) return { status: "invalid" };
      if (existing.refreshTokenHash !== input.expectedRefreshTokenHash) {
        return { status: "reuse_detected" };
      }
      return { status: "invalid" };
    },

    async revoke(sessionId: string, nowMs: number): Promise<void> {
      await db
        .update(sessions)
        .set({ revokedAt: new Date(nowMs) })
        .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
    },

    async revokeByToken(
      sessionId: string,
      expectedRefreshTokenHash: string,
      nowMs: number,
    ): Promise<boolean> {
      const updated = await db
        .update(sessions)
        .set({ revokedAt: new Date(nowMs) })
        .where(
          and(
            eq(sessions.id, sessionId),
            eq(sessions.refreshTokenHash, expectedRefreshTokenHash),
            isNull(sessions.revokedAt),
          ),
        )
        .returning({ id: sessions.id });
      return updated.length > 0;
    },
  };
}

function mapSessionRow(row: SessionRow): SessionRecord {
  return {
    id: row.id,
    userId: row.userId,
    refreshTokenHash: row.refreshTokenHash,
    expiresAtMs: row.expiresAt.getTime(),
    revokedAtMs: row.revokedAt === null ? null : row.revokedAt.getTime(),
    userAgent: row.userAgent,
  };
}
