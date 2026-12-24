import type { MuejamDatabase } from "@muejam/db";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import {
  createLedgerTestDb,
  type LedgerTestDb,
  seedUserProject,
} from "../../../../packages/db/tests/ledger/helpers";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { sha256Hex } from "../../src/auth/crypto";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import type { EdgeEnv } from "../../src/middleware/types";
import { registerAssetProxyRoutes } from "../../src/routes/asset-proxy";
import { registerAudioProxyRoutes } from "../../src/routes/audio-proxy";
import { buildAssetR2Key, createDrizzleMediaRepository } from "../../src/routes/media";
import {
  FLICKS_PER_SECOND,
  type IProjectCompatRepository,
  registerProjectCompatRoutes,
} from "../../src/routes/project-compat";
import { registerUploadCompatRoutes } from "../../src/routes/upload-compat";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
} from "../security/helpers";
import { authedJsonRequest, InMemoryWasabiAdapter } from "./media/helpers";

let dbCtx: LedgerTestDb | null = null;
afterEach(async () => {
  await dbCtx?.close();
  dbCtx = null;
});

const toB64 = (b: Uint8Array) => btoa(Array.from(b, (c) => String.fromCharCode(c)).join(""));
const encode = (s: string) => new TextEncoder().encode(s);

function makeStubCompatRepo(projectId: string, ownerId: string): IProjectCompatRepository {
  const owns = (pid: string, oid: string) => pid === projectId && oid === ownerId;
  return {
    projectExistsForOwner: async (pid, oid) => owns(pid, oid),
    getVoiceSettings: async () => null,
    saveVoiceSettings: async () => null,
    upsertBlocks: async () => null,
    saveTimeline: async (oid, pid, items) =>
      owns(pid, oid)
        ? {
            ok: true,
            timeline: {
              projectId: pid,
              timelineRev: 1,
              itemCount: items.length,
              items,
              savedAt: new Date().toISOString(),
            },
          }
        : { ok: false, reason: "not_found" },
    listProjectAssets: async () => null,
    attachAssetToProject: async () => null,
    deleteProjectAsset: async () => null,
  };
}

async function setupGuardHarness(maxBytes = 1_024) {
  dbCtx = await createLedgerTestDb();
  const clock = createTestClock(Date.UTC(2026, 11, 24, 14, 30, 0));
  const secCfg = loadEdgeSecurityConfig(createTestEnv());
  const alice = await seedUserProject(dbCtx, "alice-guards@muejam.test");
  const bob = await seedUserProject(dbCtx, "bob-guards@muejam.test");
  const cookieA = await createAccessCookieHeader(secCfg, { sub: alice.userId, nowMs: clock.now() });
  const storage = new InMemoryWasabiAdapter();
  const mediaRepo = createDrizzleMediaRepository(dbCtx.db as unknown as MuejamDatabase);
  const compatRepo = makeStubCompatRepo(alice.projectId, alice.userId);
  const app = createEdgeSecurityApp({ config: secCfg, nowFn: clock.now });
  registerProjectCompatRoutes(app, { repo: compatRepo, storage, nowFn: clock.now });
  registerUploadCompatRoutes(app, {
    repo: mediaRepo,
    storage,
    nowFn: clock.now,
    maxDirectUploadBytes: maxBytes,
  });
  registerAssetProxyRoutes(app, { repo: mediaRepo, storage, maxBytes });
  registerAudioProxyRoutes(app, { repo: mediaRepo, storage, maxBytes });
  return { app, storage, mediaRepo, alice, bob, cookieA, clock };
}

describe("T-043 verifier edge-case & security guards", () => {
  it("supports Range 206 & 416 on GET /api/asset-proxy and returns 502 with CORP when HEAD fails", async () => {
    const { app, storage, mediaRepo, alice, cookieA } = await setupGuardHarness();
    const bytes = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    const sha = await sha256Hex(bytes);
    const key = buildAssetR2Key(alice.userId, alice.projectId, sha);
    await storage.putObject({ key, bytes, contentType: "audio/wav" });
    const asset = await mediaRepo.insertVerifiedAsset({
      projectId: alice.projectId,
      ownerId: alice.userId,
      sha256: sha,
      r2Key: key,
      mediaType: "audio",
      durationFlicks: FLICKS_PER_SECOND,
      masterW: null,
      masterH: null,
      sizeBytes: bytes.byteLength,
    });

    for (const path of [`/api/asset-proxy?assetId=${asset.id}`, `/api/asset-proxy/${asset.id}`]) {
      const ok206 = await app.fetch(
        new Request(`${TEST_APP_ORIGIN}${path}`, {
          headers: { cookie: cookieA, range: "bytes=4-7" },
        }),
      );
      expect(ok206.status).toBe(206);
      expect(ok206.headers.get("accept-ranges")).toBe("bytes");
      expect(ok206.headers.get("content-range")).toBe("bytes 4-7/16");
      expect(ok206.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
      expect(new Uint8Array(await ok206.arrayBuffer())).toEqual(new Uint8Array([4, 5, 6, 7]));

      const bad416 = await app.fetch(
        new Request(`${TEST_APP_ORIGIN}${path}`, {
          headers: { cookie: cookieA, range: "bytes=50-60" },
        }),
      );
      expect(bad416.status).toBe(416);
      expect(bad416.headers.get("content-range")).toBe("bytes */16");
      expect(bad416.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    }

    storage.headObject = async () => {
      throw new Error("Wasabi timeout");
    };
    const head502 = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/asset-proxy?assetId=${asset.id}`, {
        method: "HEAD",
        headers: { cookie: cookieA },
      }),
    );
    expect(head502.status).toBe(502);
    expect(head502.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
  });

  it("blocks ?key= path traversal and serves suffix range bytes=-4 on /api/audio", async () => {
    const { app, storage, mediaRepo, alice, bob, cookieA } = await setupGuardHarness();
    const bytes = new Uint8Array([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    const sha = await sha256Hex(bytes);
    const key = buildAssetR2Key(alice.userId, alice.projectId, sha);
    await storage.putObject({ key, bytes, contentType: "audio/wav" });
    const asset = await mediaRepo.insertVerifiedAsset({
      projectId: alice.projectId,
      ownerId: alice.userId,
      sha256: sha,
      r2Key: key,
      mediaType: "audio",
      durationFlicks: FLICKS_PER_SECOND,
      masterW: null,
      masterH: null,
      sizeBytes: bytes.byteLength,
    });

    const suffixRes = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/audio?assetId=${asset.id}`, {
        headers: { cookie: cookieA, range: "bytes=-4" },
      }),
    );
    expect(suffixRes.status).toBe(206);
    expect(suffixRes.headers.get("content-range")).toBe("bytes 6-9/10");
    expect(new Uint8Array(await suffixRes.arrayBuffer())).toEqual(new Uint8Array([16, 17, 18, 19]));

    const traversalKeys = [
      `tenants/${alice.userId}/../../tenants/${bob.userId}/assets/${sha}`,
      `projects/${alice.userId}/../${bob.userId}/${bob.projectId}/assets/${sha}`,
    ];
    for (const badKey of traversalKeys) {
      const res = await app.fetch(
        new Request(`${TEST_APP_ORIGIN}/api/audio?key=${encodeURIComponent(badKey)}`, {
          headers: { cookie: cookieA },
        }),
      );
      expect(res.status).toBe(403);
      expect(res.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    }
  });

  it("rejects SVG, SVG-as-PNG, <!--ftyp--><svg/> polyglots, streaming overflow, and zero timeline duration", async () => {
    const { app, storage, mediaRepo, alice, cookieA } = await setupGuardHarness(256);
    const post = (p: string, body: unknown) =>
      app.fetch(authedJsonRequest(p, "POST", cookieA, body));

    const svgRes = await post("/api/project/upload-asset", {
      projectId: alice.projectId,
      contentType: "image/svg+xml",
      dataBase64: toB64(encode("<svg xmlns='http://www.w3.org/2000/svg'/>")),
    });
    expect(svgRes.status).toBe(415);

    const svgAsPng = await post("/api/project/upload-asset", {
      projectId: alice.projectId,
      mediaType: "image",
      contentType: "image/png",
      dataBase64: toB64(encode("<svg onload=alert(1)/>")),
    });
    expect(svgAsPng.status).toBe(400);

    const polyglotB64 = toB64(encode("<!--ftyp--><svg onload=alert(1)/>"));
    const polyVideo = await post("/api/project/upload-asset", {
      projectId: alice.projectId,
      mediaType: "video",
      contentType: "video/mp4",
      dataBase64: polyglotB64,
      durationSec: 1,
    });
    expect(polyVideo.status).toBe(400);

    const polyAudio = await post("/api/project/upload-audio", {
      projectId: alice.projectId,
      contentType: "audio/mp4",
      dataBase64: polyglotB64,
      durationSec: 1,
    });
    expect(polyAudio.status).toBe(400);

    const zeroDur = await post("/api/project/save-timeline", {
      projectId: alice.projectId,
      items: [{ id: "c0", trackId: "v1", kind: "video", startSec: 0, durationSec: 0 }],
    });
    expect(zeroDur.status).toBe(400);

    // Incremental stream reader aborts immediately without buffering unbounded body when > maxBytes.
    const rawApp = new Hono<EdgeEnv>();
    rawApp.use("*", async (c, next) => {
      c.set("ownerId", alice.userId);
      await next();
    });
    registerUploadCompatRoutes(rawApp, { repo: mediaRepo, storage, maxDirectUploadBytes: 32 });
    let chunksPulled = 0;
    const hugeStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        controller.enqueue(new Uint8Array(24).fill(0x52));
      },
    });
    const streamRes = await rawApp.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/project/upload-audio?projectId=${alice.projectId}`, {
        method: "POST",
        headers: { "content-type": "audio/wav" },
        body: hugeStream,
        duplex: "half",
      } as RequestInit),
    );
    expect(streamRes.status).toBe(413);
    expect(chunksPulled).toBeLessThanOrEqual(3);
  });
});
