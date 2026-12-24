import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { MuejamDatabase } from "@muejam/db";
import { muejamSchema, users } from "@muejam/db";
import { drizzle } from "drizzle-orm/pglite";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../../src/auth/crypto";
import { createDrizzleSessionRepository } from "../../src/auth/session-repository";

const SCHEMA_SQL_PATH = join(import.meta.dirname, "../../../../packages/db/drizzle/0000_init.sql");

async function createSessionTestDb() {
  const pg = new PGlite();
  await pg.exec(readFileSync(SCHEMA_SQL_PATH, "utf8"));
  const db = drizzle(pg, { schema: muejamSchema });
  const userRows = await db
    .insert(users)
    .values({ email: "session@example.com", displayName: "Session" })
    .returning();
  const user = userRows[0];
  if (user === undefined) throw new Error("Failed to seed user");
  const repository = createDrizzleSessionRepository(db as unknown as MuejamDatabase);
  return { pg, repository, user };
}

describe("Drizzle/PostgreSQL session repository", () => {
  it("creates, retrieves, rotates atomically, detects replay, and revokes", async () => {
    const { pg, repository, user } = await createSessionTestDb();
    try {
      const sessionId = "44444444-4444-4444-8444-444444444444";
      const nowMs = 1_700_000_000_000;
      const firstHash = await sha256Hex("refresh-token-one");
      const secondHash = await sha256Hex("refresh-token-two");
      const thirdHash = await sha256Hex("refresh-token-three");

      await repository.create({
        id: sessionId,
        userId: user.id,
        refreshTokenHash: firstHash,
        expiresAtMs: nowMs + 60_000,
        userAgent: "vitest",
      });
      const found = await repository.findById(sessionId);
      expect(found).toMatchObject({
        id: sessionId,
        userId: user.id,
        refreshTokenHash: firstHash,
        expiresAtMs: nowMs + 60_000,
        revokedAtMs: null,
        userAgent: "vitest",
      });

      const rotated = await repository.rotate({
        sessionId,
        expectedRefreshTokenHash: firstHash,
        nextRefreshTokenHash: secondHash,
        nowMs: nowMs + 1_000,
        nextExpiresAtMs: nowMs + 120_000,
      });
      expect(rotated).toEqual({ status: "rotated", userId: user.id });

      const replay = await repository.rotate({
        sessionId,
        expectedRefreshTokenHash: firstHash,
        nextRefreshTokenHash: thirdHash,
        nowMs: nowMs + 2_000,
        nextExpiresAtMs: nowMs + 120_000,
      });
      expect(replay).toEqual({ status: "reuse_detected" });

      const expired = await repository.rotate({
        sessionId,
        expectedRefreshTokenHash: secondHash,
        nextRefreshTokenHash: thirdHash,
        nowMs: nowMs + 130_000,
        nextExpiresAtMs: nowMs + 200_000,
      });
      expect(expired).toEqual({ status: "invalid" });

      expect(await repository.revokeByToken(sessionId, firstHash, nowMs + 2_500)).toBe(false);
      expect((await repository.findById(sessionId))?.revokedAtMs).toBeNull();
      expect(await repository.revokeByToken(sessionId, secondHash, nowMs + 3_000)).toBe(true);
      expect((await repository.findById(sessionId))?.revokedAtMs).toBe(nowMs + 3_000);
      await repository.revoke(sessionId, nowMs + 3_500);
      expect((await repository.findById(sessionId))?.revokedAtMs).toBe(nowMs + 3_000);
      expect(
        await repository.rotate({
          sessionId,
          expectedRefreshTokenHash: secondHash,
          nextRefreshTokenHash: thirdHash,
          nowMs: nowMs + 4_000,
          nextExpiresAtMs: nowMs + 200_000,
        }),
      ).toEqual({ status: "invalid" });
      expect(
        await repository.rotate({
          sessionId: "55555555-5555-4555-8555-555555555555",
          expectedRefreshTokenHash: firstHash,
          nextRefreshTokenHash: secondHash,
          nowMs,
          nextExpiresAtMs: nowMs + 60_000,
        }),
      ).toEqual({ status: "invalid" });
    } finally {
      await pg.close();
    }
  }, 30_000);
});
