import { afterEach, describe, expect, it } from "vitest";
import { sha256Hex } from "../../../src/auth/crypto";
import { buildAssetR2Key, hexSha256ToBase64 } from "../../../src/routes/media";
import { TEST_APP_ORIGIN } from "../../security/helpers";
import { authedJsonRequest, createMediaTestContext, type MediaTestContext } from "./helpers";

let ctx: MediaTestContext | null = null;

afterEach(async () => {
  await ctx?.dbCtx.close();
  ctx = null;
});

describe("T-027 media presign, promotion flow, HeadObject verify & tenant isolation", () => {
  it("completes LocalOnly -> Hashing -> Uploading -> Verified -> CloudBacked with CORP headers", async () => {
    ctx = await createMediaTestContext();
    const videoBytes = new Uint8Array([
      0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32,
    ]);
    const sha = await sha256Hex(videoBytes);
    const body = {
      assetSha256: sha,
      mediaType: "video",
      sizeBytes: videoBytes.byteLength,
      contentType: "video/mp4",
      durationFlicks: 705_600_000,
      masterW: 1920,
      masterH: 1080,
    };

    const presignRes = await ctx.app.fetch(
      authedJsonRequest(
        `/api/media/projects/${ctx.userA.projectId}/assets/presign-put`,
        "POST",
        ctx.userA.cookie,
        body,
      ),
    );
    expect(presignRes.status).toBe(200);
    expect(presignRes.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    expect(presignRes.headers.get("cache-control")).toBe("no-store");
    const presignJson = (await presignRes.json()) as {
      alreadyUploaded: boolean;
      promotionState: string;
      r2Key: string;
      requiredHeaders: Record<string, string>;
    };
    expect(presignJson.alreadyUploaded).toBe(false);
    expect(presignJson.promotionState).toBe("Uploading");
    expect(presignJson.r2Key).toBe(buildAssetR2Key(ctx.userA.userId, ctx.userA.projectId, sha));
    expect(presignJson.requiredHeaders["x-amz-checksum-sha256"]).toBe(hexSha256ToBase64(sha));

    // Direct browser PUT to Wasabi.
    await ctx.storage.putObject({
      key: presignJson.r2Key,
      bytes: videoBytes,
      contentType: "video/mp4",
    });

    // Server verifies via HeadObject and persists project_assets row in live PGlite.
    const verifyRes = await ctx.app.fetch(
      authedJsonRequest(
        `/api/media/projects/${ctx.userA.projectId}/assets/verify`,
        "POST",
        ctx.userA.cookie,
        body,
      ),
    );
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    const verifyJson = (await verifyRes.json()) as {
      promotionState: string;
      asset: { id: string; sha256: string; r2Key: string };
    };
    expect(verifyJson.promotionState).toBe("CloudBacked");
    expect(verifyJson.asset.sha256).toBe(sha);

    // Repeat presign-put is idempotent CloudBacked.
    const repeatRes = await ctx.app.fetch(
      authedJsonRequest(
        `/api/media/projects/${ctx.userA.projectId}/assets/presign-put`,
        "POST",
        ctx.userA.cookie,
        body,
      ),
    );
    const repeatJson = (await repeatRes.json()) as {
      alreadyUploaded: boolean;
      promotionState: string;
    };
    expect(repeatJson.alreadyUploaded).toBe(true);
    expect(repeatJson.promotionState).toBe("CloudBacked");

    // Stale mismatched /verify retry NEVER deletes the live CloudBacked object.
    const deletesBefore = ctx.storage.deleteCalls.length;
    const staleVerify = await ctx.app.fetch(
      authedJsonRequest(
        `/api/media/projects/${ctx.userA.projectId}/assets/verify`,
        "POST",
        ctx.userA.cookie,
        { ...body, sizeBytes: 999 },
      ),
    );
    expect(staleVerify.status).toBe(409);
    expect(ctx.storage.deleteCalls.length).toBe(deletesBefore);
    expect(ctx.storage.objects.has(presignJson.r2Key)).toBe(true);

    // Presign GET succeeds for owner and returns CORP header.
    const getRes = await ctx.app.fetch(
      authedJsonRequest(
        `/api/media/assets/${verifyJson.asset.id}/presign-get`,
        "GET",
        ctx.userA.cookie,
      ),
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
  });

  it("enforces discriminated audio CHECK constraints and rejects client r2Key injection", async () => {
    ctx = await createMediaTestContext();
    const audioBytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const sha = await sha256Hex(audioBytes);
    const key = buildAssetR2Key(ctx.userA.userId, ctx.userA.projectId, sha);
    await ctx.storage.putObject({ key, bytes: audioBytes, contentType: "audio/mpeg" });

    // Audio with masterW must fail validation.
    const badAudio = await ctx.app.fetch(
      authedJsonRequest(
        `/api/media/projects/${ctx.userA.projectId}/assets/presign-put`,
        "POST",
        ctx.userA.cookie,
        {
          assetSha256: sha,
          mediaType: "audio",
          sizeBytes: audioBytes.byteLength,
          contentType: "audio/mpeg",
          durationFlicks: 1000,
          masterW: 1920,
          masterH: 1080,
        },
      ),
    );
    expect(badAudio.status).toBe(400);

    // Client-supplied r2Key rejected by .strict().
    const badKey = await ctx.app.fetch(
      authedJsonRequest(
        `/api/media/projects/${ctx.userA.projectId}/assets/verify`,
        "POST",
        ctx.userA.cookie,
        {
          assetSha256: sha,
          mediaType: "audio",
          sizeBytes: audioBytes.byteLength,
          contentType: "audio/mpeg",
          durationFlicks: 1000,
          r2Key: "projects/other/evil/assets/hack",
        },
      ),
    );
    expect(badKey.status).toBe(400);

    // Valid audio succeeds.
    const okAudio = await ctx.app.fetch(
      authedJsonRequest(
        `/api/media/projects/${ctx.userA.projectId}/assets/verify`,
        "POST",
        ctx.userA.cookie,
        {
          assetSha256: sha,
          mediaType: "audio",
          sizeBytes: audioBytes.byteLength,
          contentType: "audio/mpeg",
          durationFlicks: 705_600_000,
        },
      ),
    );
    expect(okAudio.status).toBe(200);
  });

  it("fails closed and cleans up unverified orphans on missing checksum, hash mismatch, or size mismatch", async () => {
    ctx = await createMediaTestContext();
    const bytes = new Uint8Array([9, 8, 7, 6]);
    const sha = await sha256Hex(bytes);
    const key = buildAssetR2Key(ctx.userA.userId, ctx.userA.projectId, sha);
    const baseReq = {
      assetSha256: sha,
      mediaType: "image",
      sizeBytes: bytes.byteLength,
      contentType: "image/png",
      masterW: 1,
      masterH: 1,
    };

    // Object missing -> 409 object_not_found.
    const missing = await ctx.app.fetch(
      authedJsonRequest(
        `/api/media/projects/${ctx.userA.projectId}/assets/verify`,
        "POST",
        ctx.userA.cookie,
        baseReq,
      ),
    );
    expect(missing.status).toBe(409);

    // Missing checksum header -> fail closed 409 hash_mismatch + orphan deleted.
    ctx.storage.objects.set(key, {
      bytes,
      contentType: "image/png",
      checksumSha256Base64: null,
      etag: '"deadbeef"',
    });
    const noChecksum = await ctx.app.fetch(
      authedJsonRequest(
        `/api/media/projects/${ctx.userA.projectId}/assets/verify`,
        "POST",
        ctx.userA.cookie,
        baseReq,
      ),
    );
    expect(noChecksum.status).toBe(409);
    expect(((await noChecksum.json()) as { error: { code: string } }).error.code).toBe(
      "hash_mismatch",
    );
    expect(ctx.storage.objects.has(key)).toBe(false);

    // Size mismatch -> 409 size_mismatch + orphan deleted.
    await ctx.storage.putObject({ key, bytes, contentType: "image/png" });
    const badSize = await ctx.app.fetch(
      authedJsonRequest(
        `/api/media/projects/${ctx.userA.projectId}/assets/verify`,
        "POST",
        ctx.userA.cookie,
        { ...baseReq, sizeBytes: bytes.byteLength + 10 },
      ),
    );
    expect(badSize.status).toBe(409);
    expect(ctx.storage.objects.has(key)).toBe(false);
  });

  it("eliminates cross-tenant hash-oracle disclosure and returns uniform 404 across tenants", async () => {
    ctx = await createMediaTestContext();
    const bytes = new Uint8Array([42, 43, 44, 45]);
    const sha = await sha256Hex(bytes);
    const reqBody = {
      assetSha256: sha,
      mediaType: "image",
      sizeBytes: bytes.byteLength,
      contentType: "image/png",
      masterW: 1,
      masterH: 1,
    };

    const keyA = buildAssetR2Key(ctx.userA.userId, ctx.userA.projectId, sha);
    await ctx.storage.putObject({ key: keyA, bytes, contentType: "image/png" });
    const verifyA = await ctx.app.fetch(
      authedJsonRequest(
        `/api/media/projects/${ctx.userA.projectId}/assets/verify`,
        "POST",
        ctx.userA.cookie,
        reqBody,
      ),
    );
    const assetA = ((await verifyA.json()) as { asset: { id: string } }).asset;

    // User B uploading identical SHA-256 gets an independent upload flow (no oracle!).
    const presignB = await ctx.app.fetch(
      authedJsonRequest(
        `/api/media/projects/${ctx.userB.projectId}/assets/presign-put`,
        "POST",
        ctx.userB.cookie,
        reqBody,
      ),
    );
    expect(presignB.status).toBe(200);
    const jsonB = (await presignB.json()) as { alreadyUploaded: boolean; r2Key: string };
    expect(jsonB.alreadyUploaded).toBe(false);
    expect(jsonB.r2Key).toBe(buildAssetR2Key(ctx.userB.userId, ctx.userB.projectId, sha));

    // User B gets uniform 404 on User A's project and asset.
    expect(
      (
        await ctx.app.fetch(
          authedJsonRequest(
            `/api/media/projects/${ctx.userA.projectId}/assets/presign-put`,
            "POST",
            ctx.userB.cookie,
            reqBody,
          ),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await ctx.app.fetch(
          authedJsonRequest(`/api/media/assets/${assetA.id}/presign-get`, "GET", ctx.userB.cookie),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await ctx.app.fetch(
          authedJsonRequest(`/api/media/assets/${assetA.id}`, "DELETE", ctx.userB.cookie),
        )
      ).status,
    ).toBe(404);

    // Unauthenticated -> 401; cross-origin CSRF -> 403.
    expect(
      (
        await ctx.app.fetch(
          new Request(`${TEST_APP_ORIGIN}/api/media/assets/${assetA.id}/presign-get`),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await ctx.app.fetch(
          authedJsonRequest(
            `/api/media/assets/${assetA.id}`,
            "DELETE",
            ctx.userA.cookie,
            undefined,
            "https://evil.example",
          ),
        )
      ).status,
    ).toBe(403);
  });
});
