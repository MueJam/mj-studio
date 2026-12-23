import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  aiJobs,
  brandKits,
  creditLedger,
  encodeByteaHex,
  muejamSchema,
  projectAssets,
  projects,
  recipes,
  subscriptions,
  users,
  userWallets,
  workspaces,
} from "../../src/schema";

const MIGRATION_PATH = join(import.meta.dirname, "../../drizzle/0000_init.sql");
const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

function mustFirst<T>(rows: readonly T[]): T {
  const row = rows[0];
  if (row === undefined) {
    throw new Error("Expected returning() to yield at least one row.");
  }
  return row;
}

describe("generated drizzle/0000_init.sql on live WASM Postgres (PGlite)", () => {
  let pg: PGlite;
  let db: ReturnType<typeof drizzle<typeof muejamSchema>>;
  let sql: string;

  beforeAll(async () => {
    sql = readFileSync(MIGRATION_PATH, "utf8");
    // Align PGlite OID 17 (bytea) & OID 20 (int8) with @neondatabase/serverless HTTP wire format.
    pg = new PGlite({
      serializers: {
        17: (val: unknown) =>
          typeof val === "string"
            ? val
            : val instanceof Uint8Array
              ? encodeByteaHex(val)
              : String(val),
      },
      parsers: {
        20: (val: string) => val,
      },
    });
    await pg.exec(sql);
    db = drizzle(pg, { schema: muejamSchema });
  });

  afterAll(async () => {
    await pg.close();
  });

  it("avoids deprecated SERIAL, VARCHAR, and timezone-naive TIMESTAMP types", () => {
    expect(sql).not.toMatch(/\bserial\b/i);
    expect(sql).not.toMatch(/\bvarchar\b/i);
    expect(sql).not.toMatch(/\btimestamp\s+(?!with time zone)/i);
  });

  it("round-trips 32-byte BLAKE3 doc_hash and +-MAX_SAFE_INTEGER BIGINT via Drizzle", async () => {
    const userA = mustFirst(
      await db.insert(users).values({ email: "a@example.com", displayName: "User A" }).returning(),
    );
    const wsA = mustFirst(
      await db.insert(workspaces).values({ ownerId: userA.id, name: "WS A" }).returning(),
    );

    const docHash = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) docHash[i] = i ^ 0x5a;

    const proj = mustFirst(
      await db
        .insert(projects)
        .values({
          ownerId: userA.id,
          workspaceId: wsA.id,
          title: "Demo",
          timelineRev: Number.MAX_SAFE_INTEGER,
          docHash,
          fpsNum: 30000,
          fpsDen: 1001,
          width: 1920,
          height: 1080,
        })
        .returning(),
    );

    const fetched = mustFirst(await db.select().from(projects).where(eq(projects.id, proj.id)));
    expect(fetched.timelineRev).toBe(Number.MAX_SAFE_INTEGER);
    expect(fetched.docHash).toEqual(docHash);

    await db.insert(userWallets).values({
      userId: userA.id,
      available: Number.MAX_SAFE_INTEGER,
      reserved: 0,
    });
    const wallet = mustFirst(
      await db.select().from(userWallets).where(eq(userWallets.userId, userA.id)),
    );
    expect(wallet.available).toBe(Number.MAX_SAFE_INTEGER);

    // Negative MIN_SAFE_INTEGER round-trip on credit_ledger delta_credits.
    await db.insert(creditLedger).values({
      userId: userA.id,
      provider: "test",
      providerTxId: "min-int53",
      deltaCredits: Number.MIN_SAFE_INTEGER,
      status: "settled",
    });
    const minRow = mustFirst(
      await db.select().from(creditLedger).where(eq(creditLedger.providerTxId, "min-int53")),
    );
    expect(minRow.deltaCredits).toBe(Number.MIN_SAFE_INTEGER);
  });

  it("enforces discriminated project_assets nullability, composite FKs, and tenant-scoped sha256", async () => {
    const userA = mustFirst(
      await db
        .insert(users)
        .values({ email: "owner-a@example.com", displayName: "Owner A" })
        .returning(),
    );
    const userB = mustFirst(
      await db
        .insert(users)
        .values({ email: "owner-b@example.com", displayName: "Owner B" })
        .returning(),
    );
    const wsA = mustFirst(
      await db.insert(workspaces).values({ ownerId: userA.id, name: "WS A2" }).returning(),
    );
    const wsB = mustFirst(
      await db.insert(workspaces).values({ ownerId: userB.id, name: "WS B2" }).returning(),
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
          width: 1080,
          height: 1920,
        })
        .returning(),
    );
    const projB = mustFirst(
      await db
        .insert(projects)
        .values({
          ownerId: userB.id,
          workspaceId: wsB.id,
          title: "Proj B",
          fpsNum: 30,
          fpsDen: 1,
          width: 1080,
          height: 1920,
        })
        .returning(),
    );

    // Audio asset: master_w/master_h NULL, duration_flicks NOT NULL >= 1.
    await db.insert(projectAssets).values({
      projectId: projA.id,
      ownerId: userA.id,
      sha256: SHA_A,
      r2Key: "u/a/audio.wav",
      mediaType: "audio",
      durationFlicks: 705_600_000,
      sizeBytes: 1024,
    });
    // Same SHA allowed in User B's project (zero cross-tenant oracle conflict).
    await db.insert(projectAssets).values({
      projectId: projB.id,
      ownerId: userB.id,
      sha256: SHA_A,
      r2Key: "u/b/audio.wav",
      mediaType: "audio",
      durationFlicks: 705_600_000,
      sizeBytes: 1024,
    });
    // Still image: duration_flicks NULL, master_w/master_h >= 1.
    await db.insert(projectAssets).values({
      projectId: projA.id,
      ownerId: userA.id,
      sha256: SHA_B,
      r2Key: "u/a/img.png",
      mediaType: "image",
      masterW: 1920,
      masterH: 1080,
      sizeBytes: 2048,
    });

    // Audio with non-null dims rejected.
    await expect(
      db.insert(projectAssets).values({
        projectId: projA.id,
        ownerId: userA.id,
        sha256: "c".repeat(64),
        r2Key: "u/a/bad.wav",
        mediaType: "audio",
        durationFlicks: 100,
        masterW: 100,
        masterH: 100,
        sizeBytes: 10,
      }),
    ).rejects.toThrow();

    // Cross-tenant hijack: User B asset referencing User A's project rejected by composite FK.
    await expect(
      db.insert(projectAssets).values({
        projectId: projA.id,
        ownerId: userB.id,
        sha256: "d".repeat(64),
        r2Key: "u/b/hijack.wav",
        mediaType: "audio",
        durationFlicks: 100,
        sizeBytes: 10,
      }),
    ).rejects.toThrow();
  });

  it("enforces wallet bounds, PNG/WebP logos, recipe slug, rollover cap, webhook UNIQUE, and RESTRICT reservation FK", async () => {
    const u = mustFirst(
      await db
        .insert(users)
        .values({ email: "billing@example.com", displayName: "Bill" })
        .returning(),
    );
    const ws = mustFirst(
      await db.insert(workspaces).values({ ownerId: u.id, name: "Bill WS" }).returning(),
    );
    const proj = mustFirst(
      await db
        .insert(projects)
        .values({
          ownerId: u.id,
          workspaceId: ws.id,
          title: "Bill Proj",
          fpsNum: 60,
          fpsDen: 1,
          width: 1920,
          height: 1080,
        })
        .returning(),
    );

    await expect(
      db.insert(userWallets).values({ userId: u.id, available: -1, reserved: 0 }),
    ).rejects.toThrow();

    await expect(
      db.insert(brandKits).values({
        ownerId: u.id,
        name: "Evil",
        fontsJson: {},
        paletteJson: {},
        logoR2Key: "logo.svg",
        logoMimeType: "image/svg+xml",
        captionPresetJson: {},
      }),
    ).rejects.toThrow();

    await expect(
      db.insert(recipes).values({
        slug: "bad-slug-",
        ownerId: u.id,
        name: "Bad",
        presetJson: {},
      }),
    ).rejects.toThrow();

    const now = new Date();
    const later = new Date(now.getTime() + 86_400_000);
    await expect(
      db.insert(subscriptions).values({
        userId: u.id,
        planTier: "free",
        provider: "stripe",
        monthlyCreditGrant: 0,
        rolloverCapCredits: 100,
        currentPeriodStart: now,
        currentPeriodEnd: later,
      }),
    ).rejects.toThrow();

    const ledgerRow = mustFirst(
      await db
        .insert(creditLedger)
        .values({
          userId: u.id,
          provider: "internal",
          providerTxId: "job-1:reserve",
          deltaCredits: -40,
          status: "reserved",
        })
        .returning(),
    );
    await expect(
      db.insert(creditLedger).values({
        userId: u.id,
        provider: "internal",
        providerTxId: "job-1:reserve",
        deltaCredits: -40,
        status: "reserved",
      }),
    ).rejects.toThrow();

    const job1 = mustFirst(
      await db
        .insert(aiJobs)
        .values({
          projectId: proj.id,
          ownerId: u.id,
          workspaceId: ws.id,
          fingerprintSha256: "e".repeat(64),
          status: "queued",
          provider: "prov-a",
          modelId: "m-1",
          reservationId: ledgerRow.id,
        })
        .returning(),
    );
    await expect(
      db.insert(aiJobs).values({
        projectId: proj.id,
        ownerId: u.id,
        workspaceId: ws.id,
        fingerprintSha256: "e".repeat(64),
        status: "running",
        provider: "prov-a",
        modelId: "m-1",
      }),
    ).rejects.toThrow();

    await expect(
      db.delete(creditLedger).where(eq(creditLedger.id, ledgerRow.id)),
    ).rejects.toThrow();

    await db.update(aiJobs).set({ status: "failed" }).where(eq(aiJobs.id, job1.id));
    await db.insert(aiJobs).values({
      projectId: proj.id,
      ownerId: u.id,
      workspaceId: ws.id,
      fingerprintSha256: "e".repeat(64),
      status: "queued",
      provider: "prov-a",
      modelId: "m-1",
    });
  });
});
