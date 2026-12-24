import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, describe, expect, it } from "vitest";
import {
  creditLedger,
  encodeByteaHex,
  type MuejamDatabase,
  muejamSchema,
  subscriptions,
  users,
  userWallets,
} from "../../../../packages/db/src/schema";
import { createDrizzleProfileRepository } from "../../src/repositories/profile";
import { createDrizzleProjectsRepository } from "../../src/repositories/projects";
import { createDrizzleRecipesRepository } from "../../src/repositories/recipes";
import { createDrizzleUsageRepositoryForTest } from "./helpers";

const MIGRATIONS = [
  "../../../../packages/db/drizzle/0000_init.sql",
  "../../../../packages/db/drizzle/0002_app_endpoints.sql",
] as const;

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length > 0) await closers.pop()?.();
});

async function setup() {
  const pg = new PGlite({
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
  for (const rel of MIGRATIONS) {
    await pg.exec(readFileSync(join(import.meta.dirname, rel), "utf8"));
  }
  const db = drizzle(pg, { schema: muejamSchema }) as unknown as MuejamDatabase;
  closers.push(() => pg.close());
  const user = await db
    .insert(users)
    .values({ email: "repo@example.com", displayName: "Repo User" })
    .returning();
  const ownerId = user[0]?.id;
  if (ownerId === undefined) throw new Error("Failed to seed user.");
  return { db, ownerId };
}

const TX_ID = "33333333-3333-4333-8333-333333333333";

describe("Drizzle repositories over the Hasura PostgreSQL schema", () => {
  it("creates, lists, updates, deletes projects and appends revision transactions atomically", async () => {
    const { db, ownerId } = await setup();
    const repo = createDrizzleProjectsRepository(db);
    const created = await repo.create(ownerId, {
      title: "Launch film",
      width: 1920,
      height: 1080,
      fpsNum: 30,
      fpsDen: 1,
      colorSpace: "rec709",
      audioSampleRate: 48000,
    });
    expect(created.workspaceId).toBeTruthy();
    expect((await repo.listByOwner(ownerId)).map((p) => p.title)).toEqual(["Launch film"]);
    expect((await repo.findByIdForOwner(ownerId, created.id))?.id).toBe(created.id);

    const updated = await repo.update(ownerId, created.id, { title: "Renamed" });
    expect(updated?.title).toBe("Renamed");

    const ops = btoa(String.fromCharCode(1, 2, 3, 4));
    const appended = await repo.appendTxAtomic(ownerId, created.id, {
      baseRev: 0,
      txId: TX_ID,
      opsCborBase64: ops,
      provenanceJson: { source: "test" },
    });
    expect(appended).toEqual({ ok: true, rev: 1 });
    const conflict = await repo.appendTxAtomic(ownerId, created.id, {
      baseRev: 0,
      txId: "44444444-4444-4444-8444-444444444444",
      opsCborBase64: ops,
      provenanceJson: {},
    });
    expect(conflict).toMatchObject({ ok: false, reason: "conflict", currentRev: 1 });
    if (!conflict.ok && conflict.reason === "conflict") {
      expect(conflict.missing).toHaveLength(1);
      expect(conflict.missing[0]?.rev).toBe(1);
      expect(conflict.missing[0]?.opsCborBase64).toBe(ops);
    }
    const txLog = await repo.listTxSince(ownerId, created.id, 0);
    expect(txLog?.[0]?.txId).toBe(TX_ID);

    expect(await repo.remove(ownerId, created.id)).toBe(true);
    expect(await repo.findByIdForOwner(ownerId, created.id)).toBeNull();
  });

  it("persists recipes, usage summaries, ledger history and profile updates", async () => {
    const { db, ownerId } = await setup();
    const recipesRepo = createDrizzleRecipesRepository(db);
    const recipe = await recipesRepo.create(ownerId, {
      slug: "clean-cut",
      name: "Clean Cut",
      description: "Reusable look",
      presetJson: { pacing: "tight" },
      isPublic: true,
    });
    expect(recipe.slug).toBe("clean-cut");
    expect((await recipesRepo.listForOwner(ownerId)).length).toBe(1);
    expect(
      (await recipesRepo.findReadable("99999999-9999-4999-8999-999999999999", "clean-cut"))?.name,
    ).toBe("Clean Cut");

    const now = Date.now();
    await db.insert(userWallets).values({ userId: ownerId, available: 250, reserved: 5 });
    await db.insert(subscriptions).values({
      userId: ownerId,
      planTier: "creator",
      billingPeriod: "monthly",
      status: "active",
      provider: "paymob",
      monthlyCreditGrant: 250,
      rolloverCapCredits: 0,
      amountCents: 49900,
      currency: "EGP",
      currentPeriodStart: new Date(now - 86_400_000),
      currentPeriodEnd: new Date(now + 86_400_000),
    });
    await db.insert(creditLedger).values({
      userId: ownerId,
      provider: "paymob",
      providerTxId: "tx-1",
      deltaCredits: 250,
      status: "settled",
      amountCents: 49900,
      currency: "EGP",
      billingPeriod: "monthly",
    });
    const usage = createDrizzleUsageRepositoryForTest(db, () => now);
    expect(await usage.getSummary(ownerId)).toMatchObject({
      availableCredits: 250,
      reservedCredits: 5,
      planTier: "creator",
    });
    expect((await usage.getSubscription(ownerId))?.planTier).toBe("creator");
    expect((await usage.getLedgerHistory(ownerId, 10))[0]?.deltaCredits).toBe(250);

    const profileRepo = createDrizzleProfileRepository(db);
    expect((await profileRepo.getById(ownerId))?.displayName).toBe("Repo User");
    expect((await profileRepo.updateDisplayName(ownerId, "Updated"))?.displayName).toBe("Updated");
    const avatar = await profileRepo.setAvatar(ownerId, "avatars/u/a.png", "image/png");
    expect(avatar?.updated.avatarKey).toBe("avatars/u/a.png");
    expect(avatar?.previousKey).toBeNull();
  });
});
