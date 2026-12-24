import type { MuejamDatabase } from "@muejam/db";
import { afterEach, describe, expect, it } from "vitest";
import {
  createLedgerTestDb,
  type LedgerTestDb,
  seedUserProject,
} from "../../../../packages/db/tests/ledger/helpers";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { sha256Hex } from "../../src/auth/crypto";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import { registerAssetProxyRoutes } from "../../src/routes/asset-proxy";
import { buildAssetR2Key, createDrizzleMediaRepository } from "../../src/routes/media";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
} from "../security/helpers";
import { InMemoryWasabiAdapter } from "./media/helpers";

let dbCtx: LedgerTestDb | null = null;

afterEach(async () => {
  await dbCtx?.close();
  dbCtx = null;
});

describe("GET /api/asset-proxy/:assetId (Wasabi CORP proxy)", () => {
  it("streams owner-verified assets with CORP, nosniff, private no-store, and blocks other users", async () => {
    dbCtx = await createLedgerTestDb();
    const clock = createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
    const secCfg = loadEdgeSecurityConfig(createTestEnv());
    const alice = await seedUserProject(dbCtx, "alice-proxy@muejam.test");
    const bob = await seedUserProject(dbCtx, "bob-proxy@muejam.test");
    const cookieA = await createAccessCookieHeader(secCfg, {
      sub: alice.userId,
      nowMs: clock.now(),
    });
    const cookieB = await createAccessCookieHeader(secCfg, { sub: bob.userId, nowMs: clock.now() });

    const storage = new InMemoryWasabiAdapter();
    const repo = createDrizzleMediaRepository(dbCtx.db as unknown as MuejamDatabase);
    const bytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]);
    const sha = await sha256Hex(bytes);
    const key = buildAssetR2Key(alice.userId, alice.projectId, sha);
    await storage.putObject({ key, bytes, contentType: "video/mp4" });
    const asset = await repo.insertVerifiedAsset({
      projectId: alice.projectId,
      ownerId: alice.userId,
      sha256: sha,
      r2Key: key,
      mediaType: "video",
      durationFlicks: 705_600_000,
      masterW: 1920,
      masterH: 1080,
      sizeBytes: bytes.byteLength,
    });

    const app = createEdgeSecurityApp({ config: secCfg, nowFn: clock.now });
    registerAssetProxyRoutes(app, { repo, storage, maxBytes: 1_024 });

    const unauth = await app.fetch(new Request(`${TEST_APP_ORIGIN}/api/asset-proxy/${asset.id}`));
    expect(unauth.status).toBe(401);

    const otherUser = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/asset-proxy/${asset.id}`, {
        headers: { cookie: cookieB },
      }),
    );
    expect(otherUser.status).toBe(404);

    const ok = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/asset-proxy/${asset.id}`, {
        headers: { cookie: cookieA },
      }),
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    expect(ok.headers.get("x-content-type-options")).toBe("nosniff");
    expect(ok.headers.get("cache-control")).toBe("private, no-store");
    expect(ok.headers.get("content-security-policy")).toBe("default-src 'none'");
    expect(new Uint8Array(await ok.arrayBuffer())).toEqual(bytes);
  });

  it("enforces maxBytes ceiling and rejects invalid UUIDs with 404", async () => {
    dbCtx = await createLedgerTestDb();
    const clock = createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
    const secCfg = loadEdgeSecurityConfig(createTestEnv());
    const alice = await seedUserProject(dbCtx, "alice-limit@muejam.test");
    const cookieA = await createAccessCookieHeader(secCfg, {
      sub: alice.userId,
      nowMs: clock.now(),
    });

    const storage = new InMemoryWasabiAdapter();
    const repo = createDrizzleMediaRepository(dbCtx.db as unknown as MuejamDatabase);
    const bytes = new Uint8Array(64).fill(7);
    const sha = await sha256Hex(bytes);
    const key = buildAssetR2Key(alice.userId, alice.projectId, sha);
    await storage.putObject({ key, bytes, contentType: "audio/wav" });
    const asset = await repo.insertVerifiedAsset({
      projectId: alice.projectId,
      ownerId: alice.userId,
      sha256: sha,
      r2Key: key,
      mediaType: "audio",
      durationFlicks: 705_600_000,
      masterW: null,
      masterH: null,
      sizeBytes: bytes.byteLength,
    });

    const app = createEdgeSecurityApp({ config: secCfg, nowFn: clock.now });
    registerAssetProxyRoutes(app, { repo, storage, maxBytes: 16 });

    const badId = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/asset-proxy/not-a-uuid`, {
        headers: { cookie: cookieA },
      }),
    );
    expect(badId.status).toBe(404);

    const tooLarge = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/asset-proxy/${asset.id}`, {
        headers: { cookie: cookieA },
      }),
    );
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
  });
});
