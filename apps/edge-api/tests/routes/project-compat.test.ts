import type { MuejamDatabase } from "@muejam/db";
import { afterEach, describe, expect, it } from "vitest";
import {
  createLedgerTestDb,
  type LedgerTestDb,
  seedUserProject,
} from "../../../../packages/db/tests/ledger/helpers";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { randomUuid, sha256Hex } from "../../src/auth/crypto";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import { registerAssetProxyRoutes } from "../../src/routes/asset-proxy";
import { registerAudioProxyRoutes } from "../../src/routes/audio-proxy";
import {
  buildAssetR2Key,
  createDrizzleMediaRepository,
  type ProjectAssetRecord,
} from "../../src/routes/media";
import {
  FLICKS_PER_SECOND,
  type IProjectCompatRepository,
  type ProjectBlockDto,
  type ProjectBlockInput,
  registerProjectCompatRoutes,
  secondsToFlicks,
  type TimelineItemFlicks,
  type VoiceSettingsDto,
} from "../../src/routes/project-compat";
import { registerUploadCompatRoutes } from "../../src/routes/upload-compat";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
} from "../security/helpers";
import { buildValidPng } from "./brand-kits/helpers";
import { authedJsonRequest, InMemoryWasabiAdapter } from "./media/helpers";

let dbCtx: LedgerTestDb | null = null;
afterEach(async () => {
  await dbCtx?.close();
  dbCtx = null;
});

const toB64 = (b: Uint8Array) => btoa(Array.from(b, (c) => String.fromCharCode(c)).join(""));
const makeWav = (len = 16) => {
  const out = new Uint8Array(44 + len);
  const v = new DataView(out.buffer);
  out.set([0x52, 0x49, 0x46, 0x46], 0);
  v.setUint32(4, 36 + len, true);
  out.set([0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20], 8);
  out.set([0x64, 0x61, 0x74, 0x61], 36);
  v.setUint32(40, len, true);
  return out;
};

class MemoryCompatRepo implements IProjectCompatRepository {
  readonly projects = new Map<string, { ownerId: string; rev: number }>();
  readonly voice = new Map<string, VoiceSettingsDto>();
  readonly blocks = new Map<string, ProjectBlockDto[]>();
  readonly assets = new Map<string, ProjectAssetRecord>();
  private owns = (pid: string, oid: string) => this.projects.get(pid)?.ownerId === oid;
  async projectExistsForOwner(pid: string, oid: string) {
    return this.owns(pid, oid);
  }
  async getVoiceSettings(oid: string, pid: string) {
    return this.owns(pid, oid) ? (this.voice.get(pid) ?? null) : null;
  }
  async saveVoiceSettings(oid: string, pid: string, s: VoiceSettingsDto) {
    if (!this.owns(pid, oid)) return null;
    this.voice.set(pid, s);
    return s;
  }
  async upsertBlocks(
    oid: string,
    pid: string,
    input: readonly ProjectBlockInput[],
    replace: boolean,
  ) {
    if (!this.owns(pid, oid)) return null;
    const map = new Map(
      (replace ? [] : (this.blocks.get(pid) ?? [])).map((b) => [b.blockIndex, b]),
    );
    const updatedAt = new Date().toISOString();
    for (const b of input) {
      map.set(b.blockIndex, {
        ...b,
        id: map.get(b.blockIndex)?.id ?? randomUuid(),
        projectId: pid,
        ownerId: oid,
        updatedAt,
      });
    }
    const sorted = [...map.values()].sort((a, b) => a.blockIndex - b.blockIndex);
    this.blocks.set(pid, sorted);
    return sorted;
  }
  async saveTimeline(
    oid: string,
    pid: string,
    items: readonly TimelineItemFlicks[],
    expectedRev?: number,
  ) {
    const p = this.projects.get(pid);
    if (!p || p.ownerId !== oid) return { ok: false as const, reason: "not_found" as const };
    if (expectedRev !== undefined && p.rev !== expectedRev)
      return { ok: false as const, reason: "conflict" as const, currentRev: p.rev };
    p.rev += 1;
    const savedAt = new Date().toISOString();
    return {
      ok: true as const,
      timeline: { projectId: pid, timelineRev: p.rev, itemCount: items.length, items, savedAt },
    };
  }
  async listProjectAssets(oid: string, pid: string, type?: ProjectAssetRecord["mediaType"]) {
    return this.owns(pid, oid)
      ? [...this.assets.values()].filter(
          (a) => a.ownerId === oid && a.projectId === pid && (!type || a.mediaType === type),
        )
      : null;
  }
  async attachAssetToProject(oid: string, pid: string, aid: string) {
    const a = this.assets.get(aid);
    if (!this.owns(pid, oid) || !a || a.ownerId !== oid) return null;
    const next = { ...a, projectId: pid };
    this.assets.set(aid, next);
    return next;
  }
  async deleteProjectAsset(oid: string, pid: string, aid: string) {
    const a = this.assets.get(aid);
    if (!a || a.ownerId !== oid || a.projectId !== pid) return null;
    this.assets.delete(aid);
    return a;
  }
}

async function setup(maxBytes = 2_048) {
  dbCtx = await createLedgerTestDb();
  const clock = createTestClock(Date.UTC(2026, 11, 24, 14, 0, 0));
  const secCfg = loadEdgeSecurityConfig(createTestEnv());
  const alice = await seedUserProject(dbCtx, "alice-compat@muejam.test");
  const bob = await seedUserProject(dbCtx, "bob-compat@muejam.test");
  const cookieA = await createAccessCookieHeader(secCfg, { sub: alice.userId, nowMs: clock.now() });
  const cookieB = await createAccessCookieHeader(secCfg, { sub: bob.userId, nowMs: clock.now() });
  const storage = new InMemoryWasabiAdapter();
  const mediaRepo = createDrizzleMediaRepository(dbCtx.db as unknown as MuejamDatabase);
  const compatRepo = new MemoryCompatRepo();
  compatRepo.projects.set(alice.projectId, { ownerId: alice.userId, rev: 0 });
  compatRepo.projects.set(bob.projectId, { ownerId: bob.userId, rev: 0 });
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
  const post = (p: string, c: string, b: unknown) => app.fetch(authedJsonRequest(p, "POST", c, b));
  const get = (p: string, c: string) => app.fetch(authedJsonRequest(p, "GET", c));
  return { app, storage, mediaRepo, compatRepo, alice, cookieA, cookieB, post, get };
}

describe("T-043 Studio project-compat, upload-compat, asset-proxy & audio-proxy routes", () => {
  it("converts seconds to exact int53 Flicks and rejects NaN, Infinity, and overflow", () => {
    expect(secondsToFlicks(0)).toBe(0);
    expect(secondsToFlicks(1)).toBe(FLICKS_PER_SECOND);
    expect(secondsToFlicks(2.5)).toBe(1_764_000_000);
    expect(secondsToFlicks(1 / 30)).toBe(23_520_000);
    expect(() => secondsToFlicks(Number.NaN)).toThrow(RangeError);
    expect(() => secondsToFlicks(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => secondsToFlicks(1e10)).toThrow(RangeError);
  });

  it("persists voice-settings GET/PUT with strict tenant isolation", async () => {
    const { app, alice, cookieA, cookieB, get } = await setup();
    const path = `/api/projects/${alice.projectId}/voice-settings`;
    expect((await app.fetch(new Request(`${TEST_APP_ORIGIN}${path}`))).status).toBe(401);
    const put = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}${path}`, {
        method: "PUT",
        headers: { cookie: cookieA, origin: TEST_APP_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ voiceId: "eg-cairo-01", provider: "elevenlabs", speed: 1.1 }),
      }),
    );
    expect(put.status).toBe(200);
    const res = await get(path, cookieA);
    expect(((await res.json()) as { voiceSettings: VoiceSettingsDto }).voiceSettings.voiceId).toBe(
      "eg-cairo-01",
    );
    expect((await get(path, cookieB)).status).toBe(404);
  });

  it("saves blocks and timeline with exact 705,600,000 Hz Flicks and rejects bad inputs", async () => {
    const { alice, cookieA, cookieB, post } = await setup();
    const pid = alice.projectId;
    const u = await post("/api/projects/update-blocks", cookieA, {
      projectId: pid,
      blocks: [{ blockIndex: 0, title: "Intro", contentJson: { text: "Ahlan" }, durationSec: 1.5 }],
    });
    expect(((await u.json()) as { blocks: ProjectBlockDto[] }).blocks[0]?.durationFlicks).toBe(
      1_058_400_000,
    );
    const ed = await post("/api/project/save-editor-blocks", cookieA, {
      projectId: pid,
      blocks: [
        { blockIndex: 0, title: "B0", durationSec: 2 },
        { blockIndex: 1, title: "B1", durationSec: 0.5 },
      ],
    });
    expect(((await ed.json()) as { blocks: ProjectBlockDto[] }).blocks).toHaveLength(2);
    const mg = await post("/api/project/save-merged-block", cookieA, {
      projectId: pid,
      blockIndex: 0,
      title: "Merged",
      durationSec: 2.5,
    });
    expect(((await mg.json()) as { block: ProjectBlockDto }).block.durationFlicks).toBe(
      1_764_000_000,
    );
    const item = {
      id: "c1",
      trackId: "v1",
      kind: "video",
      startSec: 1.25,
      durationSec: 3.5,
      sourceInSec: 0.5,
    };
    const tl = await post("/api/project/save-timeline", cookieA, {
      projectId: pid,
      expectedRev: 0,
      items: [item],
    });
    const b = (await tl.json()) as {
      timeline: { timelineRev: number; items: TimelineItemFlicks[] };
    };
    expect(b.timeline.timelineRev).toBe(1);
    expect(b.timeline.items[0]?.startFlicks).toBe(882_000_000);
    expect(b.timeline.items[0]?.durationFlicks).toBe(2_469_600_000);
    expect(b.timeline.items[0]?.sourceInFlicks).toBe(352_800_000);
    const bads: Array<[string, unknown, number]> = [
      [cookieA, { projectId: pid, expectedRev: 0, items: [] }, 409],
      [cookieA, { projectId: pid, items: [{ ...item, startSec: -0.1 }] }, 400],
      [cookieA, { projectId: pid, items: [{ ...item, startSec: 1e12 }] }, 400],
      [cookieB, { projectId: pid, items: [item] }, 404],
    ];
    for (const [c, payload, status] of bads) {
      expect((await post("/api/project/save-timeline", c, payload)).status).toBe(status);
    }
  });

  it("manages owned assets and returns presigned Wasabi GET records", async () => {
    const { compatRepo, storage, alice, cookieA, cookieB, post, get } = await setup();
    const wav = makeWav();
    const sha = await sha256Hex(wav);
    const key = buildAssetR2Key(alice.userId, alice.projectId, sha);
    await storage.putObject({ key, bytes: wav, contentType: "audio/wav" });
    const assetId = randomUuid();
    compatRepo.assets.set(assetId, {
      id: assetId,
      projectId: alice.projectId,
      ownerId: alice.userId,
      sha256: sha,
      r2Key: key,
      mediaType: "audio",
      durationFlicks: FLICKS_PER_SECOND,
      masterW: null,
      masterH: null,
      sizeBytes: wav.byteLength,
      createdAt: new Date(),
    });
    const rec = await get(`/api/project/get-records?projectId=${alice.projectId}`, cookieA);
    expect(
      ((await rec.json()) as { records: Array<{ downloadUrl: string }> }).records[0]?.downloadUrl,
    ).toContain("X-Amz-Signature=");
    expect(
      (await get(`/api/project/get-records?projectId=${alice.projectId}`, cookieB)).status,
    ).toBe(404);
    const list = await post("/api/project/manage-assets", cookieA, {
      action: "list",
      projectId: alice.projectId,
    });
    expect(((await list.json()) as { assets: ProjectAssetRecord[] }).assets).toHaveLength(1);
    const del = await post("/api/project/manage-assets", cookieA, {
      action: "delete",
      projectId: alice.projectId,
      assetId,
    });
    expect(del.status).toBe(200);
    expect(storage.deleteCalls).toContain(key);
  });

  it("supports presign/complete and direct upload with magic-byte and tenant guards", async () => {
    const { storage, alice, cookieA, cookieB, post } = await setup(4_096);
    const wav = makeWav(32);
    const sha = await sha256Hex(wav);
    const meta = {
      projectId: alice.projectId,
      assetSha256: sha,
      mediaType: "audio",
      sizeBytes: wav.byteLength,
      contentType: "audio/wav",
      durationFlicks: FLICKS_PER_SECOND,
    };
    const { r2Key } = (await (await post("/api/upload/presign", cookieA, meta)).json()) as {
      r2Key: string;
    };
    expect(r2Key).toBe(buildAssetR2Key(alice.userId, alice.projectId, sha));
    await storage.putObject({ key: r2Key, bytes: wav, contentType: "audio/wav" });
    const comp = await post("/api/upload/complete", cookieA, meta);
    expect(((await comp.json()) as { promotionState: string }).promotionState).toBe("CloudBacked");
    expect(
      (await post("/api/upload/presign", cookieA, { ...meta, r2Key: "evil/key" })).status,
    ).toBe(400);
    const wavBody = {
      projectId: alice.projectId,
      contentType: "audio/wav",
      dataBase64: toB64(makeWav(24)),
      durationSec: 1.5,
    };
    expect((await post("/api/project/upload-audio", cookieA, wavBody)).status).toBe(201);
    const svgB64 = toB64(new TextEncoder().encode("<svg onload=alert(1)/>"));
    expect(
      (await post("/api/project/upload-audio", cookieA, { ...wavBody, dataBase64: svgB64 })).status,
    ).toBe(400);
    const pngBody = {
      projectId: alice.projectId,
      mediaType: "image",
      contentType: "image/png",
      dataBase64: toB64(buildValidPng(4, 4)),
    };
    expect((await post("/api/project/upload-asset", cookieA, pngBody)).status).toBe(201);
    expect((await post("/api/upload", cookieB, pngBody)).status).toBe(404);
  });

  it("serves GET/HEAD /api/asset-proxy and GET /api/audio & /api/proxy-audio with Range 206 and zero SSRF", async () => {
    const { app, storage, mediaRepo, alice, cookieA, cookieB } = await setup(1_024);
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
    const req = (cookie: string, path: string, init?: RequestInit) =>
      app.fetch(
        new Request(`${TEST_APP_ORIGIN}${path}`, {
          ...init,
          headers: { cookie, ...(init?.headers ?? {}) },
        }),
      );

    const qGet = await req(cookieA, `/api/asset-proxy?assetId=${asset.id}`);
    expect(qGet.status).toBe(200);
    expect(qGet.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    expect(qGet.headers.get("cache-control")).toBe("private, max-age=300");
    expect(new Uint8Array(await qGet.arrayBuffer())).toEqual(bytes);
    const qHead = await req(cookieA, `/api/asset-proxy?assetId=${asset.id}`, { method: "HEAD" });
    expect(qHead.status).toBe(200);
    expect(qHead.headers.get("content-length")).toBe("16");

    for (const p of [
      "/api/asset-proxy?url=http://169.254.169.254/latest/meta-data/",
      "/api/asset-proxy?url=https://evil.com/a.mp3",
      "/api/audio?url=http://169.254.169.254/latest/meta-data/",
      "/api/proxy-audio?url=https://evil.com/a.mp3",
    ]) {
      const r = await req(cookieA, p);
      expect(r.status).toBe(403);
      expect(r.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    }
    for (const ep of ["/api/audio", "/api/proxy-audio"]) {
      const r = await req(cookieA, `${ep}?assetId=${asset.id}`, {
        headers: { range: "bytes=2-5" },
      });
      expect(r.status).toBe(206);
      expect(r.headers.get("content-range")).toBe("bytes 2-5/16");
      expect(r.headers.get("accept-ranges")).toBe("bytes");
      expect(r.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      expect(new Uint8Array(await r.arrayBuffer())).toEqual(new Uint8Array([2, 3, 4, 5]));
    }
    expect(
      (await req(cookieA, `/api/audio?assetId=${asset.id}`, { headers: { range: "bytes=99-120" } }))
        .status,
    ).toBe(416);
    expect((await req(cookieA, `/api/audio?key=${encodeURIComponent(key)}`)).status).toBe(200);
    expect((await req(cookieB, `/api/audio?key=${encodeURIComponent(key)}`)).status).toBe(403);
  });
});
