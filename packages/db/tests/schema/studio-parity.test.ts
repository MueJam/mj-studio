import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminAuditLog,
  adminRoles,
  aiGenerationJobs,
  aiGenerationOutputs,
  aiToolGenerations,
  creationProductionJobs,
  creativePlanRequests,
  egyptianVoiceCatalog,
  encodeByteaHex,
  manualPaymentSessions,
  muejamSchema,
  projectAssets,
  projectBlocks,
  projectFolders,
  projects,
  templates,
  transcriptJobs,
  users,
  workspaces,
  youtubeChannels,
  youtubePublishJobs,
} from "../../src/schema";

const PARITY_TABLES: readonly PgTable[] = [
  adminRoles,
  adminAuditLog,
  manualPaymentSessions,
  projectFolders,
  projectBlocks,
  templates,
  aiToolGenerations,
  aiGenerationJobs,
  aiGenerationOutputs,
  creationProductionJobs,
  creativePlanRequests,
  egyptianVoiceCatalog,
  transcriptJobs,
  youtubeChannels,
  youtubePublishJobs,
];

function mustFirst<T>(rows: readonly T[]): T {
  const row = rows[0];
  if (row === undefined) {
    throw new Error("Expected returning() to yield at least one row.");
  }
  return row;
}

describe("0004_studio_parity.sql & Drizzle Studio parity schema (T-041)", () => {
  let pg: PGlite;
  let db: ReturnType<typeof drizzle<typeof muejamSchema>>;
  let paritySql: string;

  beforeAll(async () => {
    const baseDir = join(import.meta.dirname, "../../drizzle");
    const initSql = readFileSync(join(baseDir, "0000_init.sql"), "utf8");
    const appSql = readFileSync(join(baseDir, "0002_app_endpoints.sql"), "utf8");
    const authSql = readFileSync(join(baseDir, "0003_better_auth.sql"), "utf8");
    paritySql = readFileSync(join(baseDir, "0004_studio_parity.sql"), "utf8");
    pg = new PGlite({
      serializers: {
        17: (val: unknown) =>
          typeof val === "string"
            ? val
            : val instanceof Uint8Array
              ? encodeByteaHex(val)
              : String(val),
      },
      parsers: { 20: (val: string) => val },
    });
    await pg.exec(initSql);
    await pg.exec(appSql);
    await pg.exec(authSql);
    await pg.exec(paritySql);
    db = drizzle(pg, { schema: muejamSchema });
  });

  afterAll(async () => {
    await pg.close();
  });

  it("avoids deprecated types and hardcoded admin identities", () => {
    expect(paritySql).not.toMatch(/\bserial\b/i);
    expect(paritySql).not.toMatch(/\bvarchar\b/i);
    expect(paritySql).not.toMatch(/\btimestamp\s+(?!with time zone)/i);
    expect(paritySql).not.toContain("youssef@muejam.com");
    expect(paritySql).not.toContain("1631a3d7-019c-4fd0-9afa-d7c846156954");
  });

  it("indexes every foreign-key column with a non-partial leading-prefix index", () => {
    expect(PARITY_TABLES).toHaveLength(15);
    for (const table of PARITY_TABLES) {
      const cfg = getTableConfig(table);
      const indexedColSets = [
        ...cfg.indexes
          .filter((idx) => idx.config.where === undefined)
          .map((idx) => idx.config.columns.map((c) => ("name" in c ? c.name : ""))),
        ...cfg.uniqueConstraints.map((u) => u.columns.map((c) => c.name)),
        ...cfg.primaryKeys.map((p) => p.columns.map((c) => c.name)),
        cfg.columns.filter((c) => c.primary).map((c) => c.name),
      ];
      for (const fk of cfg.foreignKeys) {
        const fkCols = fk.reference().columns.map((c) => c.name);
        const covered = indexedColSets.some(
          (cols) =>
            cols.length >= fkCols.length && fkCols.every((colName, idx) => cols[idx] === colName),
        );
        expect(
          covered,
          `Table "${cfg.name}" FK (${fkCols.join(", ")}) missing non-partial leading-prefix index`,
        ).toBe(true);
      }
    }
  });

  it("enforces cross-tenant project, folder, and asset FKs plus partial-column ON DELETE SET NULL", async () => {
    const userA = mustFirst(
      await db.insert(users).values({ email: "ta@example.com", displayName: "A" }).returning(),
    );
    const userB = mustFirst(
      await db.insert(users).values({ email: "tb@example.com", displayName: "B" }).returning(),
    );
    const wsA = mustFirst(
      await db.insert(workspaces).values({ ownerId: userA.id, name: "WS A" }).returning(),
    );
    const folderA = mustFirst(
      await db.insert(projectFolders).values({ ownerId: userA.id, name: "Folder A" }).returning(),
    );
    const folderB = mustFirst(
      await db.insert(projectFolders).values({ ownerId: userB.id, name: "Folder B" }).returning(),
    );
    const projA = mustFirst(
      await db
        .insert(projects)
        .values({
          ownerId: userA.id,
          workspaceId: wsA.id,
          title: "Proj A",
          fpsNum: 30,
          fpsDen: 1,
          width: 1920,
          height: 1080,
        })
        .returning(),
    );
    const assetA = mustFirst(
      await db
        .insert(projectAssets)
        .values({
          projectId: projA.id,
          ownerId: userA.id,
          sha256: "a".repeat(64),
          r2Key: "media/a.mp3",
          mediaType: "audio",
          durationFlicks: 705_600_000,
          sizeBytes: 1024,
        })
        .returning(),
    );

    // Cross-tenant folder assignment on projects must fail; own-folder assignment + delete sets NULL.
    await expect(
      pg.query(`UPDATE "projects" SET "folder_id" = $1 WHERE "id" = $2`, [folderB.id, projA.id]),
    ).rejects.toThrow();
    await pg.query(`UPDATE "projects" SET "folder_id" = $1 WHERE "id" = $2`, [
      folderA.id,
      projA.id,
    ]);
    await db.delete(projectFolders).where(eq(projectFolders.id, folderA.id));
    const afterFolderDel = await pg.query<{ folder_id: string | null }>(
      `SELECT "folder_id" FROM "projects" WHERE "id" = $1`,
      [projA.id],
    );
    expect(afterFolderDel.rows[0]?.folder_id).toBeNull();

    // User B cannot attach User A's project or asset.
    await expect(
      db.insert(projectBlocks).values({
        projectId: projA.id,
        ownerId: userB.id,
        blockIndex: 0,
        title: "Hijack",
      }),
    ).rejects.toThrow();
    await expect(
      db.insert(transcriptJobs).values({
        ownerId: userB.id,
        assetId: assetA.id,
        provider: "assemblyai",
      }),
    ).rejects.toThrow();

    // Deleting a project nulls project_id on ai_tool_generations while keeping owner_id intact.
    const gen = mustFirst(
      await db
        .insert(aiToolGenerations)
        .values({
          ownerId: userA.id,
          projectId: projA.id,
          toolId: "script-writer",
          title: "Draft 1",
        })
        .returning(),
    );
    await db.delete(projects).where(eq(projects.id, projA.id));
    const afterDelete = mustFirst(
      await db.select().from(aiToolGenerations).where(eq(aiToolGenerations.id, gen.id)),
    );
    expect(afterDelete.ownerId).toBe(userA.id);
    expect(afterDelete.projectId).toBeNull();
  });

  it("enforces RBAC, audit RESTRICT, receipt MIME, tenant-scoped idempotency, and YouTube uniqueness", async () => {
    const user1 = mustFirst(
      await db.insert(users).values({ email: "adm@example.com", displayName: "Admin" }).returning(),
    );
    const user2 = mustFirst(
      await db.insert(users).values({ email: "u2@example.com", displayName: "U2" }).returning(),
    );
    await expect(
      db.insert(adminRoles).values({ userId: user1.id, role: "root_god" }),
    ).rejects.toThrow();
    await db.insert(adminRoles).values({ userId: user1.id, role: "payment_reviewer" });

    // Audit log ON DELETE RESTRICT protects actor history from cascade erasure.
    await db.insert(adminAuditLog).values({
      actorUserId: user1.id,
      action: "approve_payment",
      targetType: "manual_payment_session",
      targetId: "sess-1",
    });
    await expect(db.delete(users).where(eq(users.id, user1.id))).rejects.toThrow();

    await expect(
      db.insert(manualPaymentSessions).values({
        userId: user1.id,
        planTier: "creator",
        billingPeriod: "monthly",
        amountCents: 35000,
        currency: "EGP",
        receiptR2Key: "receipts/bad.svg",
        receiptMimeType: "image/svg+xml",
      }),
    ).rejects.toThrow();

    // Tenant-scoped idempotency key: two distinct owners can share a key, same owner cannot duplicate.
    await db.insert(creativePlanRequests).values({
      ownerId: user1.id,
      idempotencyKey: "same-key-1",
      requestFingerprint: "fp1",
    });
    await db.insert(creativePlanRequests).values({
      ownerId: user2.id,
      idempotencyKey: "same-key-1",
      requestFingerprint: "fp2",
    });
    await expect(
      db.insert(creativePlanRequests).values({
        ownerId: user1.id,
        idempotencyKey: "same-key-1",
        requestFingerprint: "fp3",
      }),
    ).rejects.toThrow();

    await db.insert(youtubeChannels).values({
      ownerId: user1.id,
      channelId: "UC_TEST_1",
      channelTitle: "Channel 1",
      encryptedRefreshToken: "v1:iv:tag:ct",
    });
    await expect(
      db.insert(youtubeChannels).values({
        ownerId: user1.id,
        channelId: "UC_TEST_1",
        channelTitle: "Dup",
        encryptedRefreshToken: "v1:iv:tag:ct2",
      }),
    ).rejects.toThrow();
  });
});
