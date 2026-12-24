import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadEdgeSecurityConfig } from "../../../src/auth/config";
import type { EdgeEnv } from "../../../src/middleware/types";
import {
  type IBrandKitRepository,
  MAX_LOGO_BYTES,
  registerBrandKitRoutes,
} from "../../../src/routes/brand-kits";
import { createTestEnv, TEST_APP_ORIGIN } from "../../security/helpers";
import { InMemoryWasabiAdapter } from "../media/helpers";
import {
  type BrandKitTestContext,
  buildValidPng,
  buildValidVp8lWebp,
  createBrandKitTestContext,
  kitRequest,
} from "./helpers";

let ctx: BrandKitTestContext;

beforeAll(async () => {
  ctx = await createBrandKitTestContext();
});

afterAll(async () => {
  await ctx?.dbCtx.close();
});

describe("T-027 Brand Kit CRUD & strict pre-R2 PNG/WebP logo uploads", () => {
  it("never calls r2.put() on rejected SVG, polyglot, MIME-mismatch, or cross-tenant uploads", async () => {
    const createRes = await ctx.app.fetch(
      kitRequest(
        "/api/brand-kits",
        "POST",
        ctx.userA.cookie,
        "application/json",
        JSON.stringify({ name: "Creator Kit", paletteJson: { accent: "#e37444" } }),
      ),
    );
    expect(createRes.status).toBe(201);
    const kit = ((await createRes.json()) as { brandKit: { id: string } }).brandKit;

    // Client-supplied logoR2Key rejected.
    const badCreate = await ctx.app.fetch(
      kitRequest(
        "/api/brand-kits",
        "POST",
        ctx.userA.cookie,
        "application/json",
        JSON.stringify({ name: "Evil", logoR2Key: "brand-kits/other/evil.svg" }),
      ),
    );
    expect(badCreate.status).toBe(400);

    // SVG rejected with 415 -> 0 r2.put().
    const svgBytes = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>");
    expect(
      (
        await ctx.app.fetch(
          kitRequest(
            `/api/brand-kits/${kit.id}/logo`,
            "PUT",
            ctx.userA.cookie,
            "image/svg+xml",
            svgBytes,
          ),
        )
      ).status,
    ).toBe(415);

    // SVG disguised as image/png rejected with 400 -> 0 r2.put().
    expect(
      (
        await ctx.app.fetch(
          kitRequest(
            `/api/brand-kits/${kit.id}/logo`,
            "PUT",
            ctx.userA.cookie,
            "image/png",
            svgBytes,
          ),
        )
      ).status,
    ).toBe(400);

    // PNG+HTML polyglot rejected with 400 -> 0 r2.put().
    const polyglot = new Uint8Array([
      ...buildValidPng(8, 8),
      ...new TextEncoder().encode("<script/>"),
    ]);
    expect(
      (
        await ctx.app.fetch(
          kitRequest(
            `/api/brand-kits/${kit.id}/logo`,
            "PUT",
            ctx.userA.cookie,
            "image/png",
            polyglot,
          ),
        )
      ).status,
    ).toBe(400);

    // Cross-tenant upload rejected with 404 -> 0 r2.put().
    expect(
      (
        await ctx.app.fetch(
          kitRequest(
            `/api/brand-kits/${kit.id}/logo`,
            "PUT",
            ctx.userB.cookie,
            "image/png",
            buildValidPng(),
          ),
        )
      ).status,
    ).toBe(404);

    expect(ctx.storage.putCalls.length).toBe(0);
  });

  it("uploads PNG, serves with CORP/nosniff/CSP, replaces with WebP & cleans up old key on replace/delete", async () => {
    const createRes = await ctx.app.fetch(
      kitRequest(
        "/api/brand-kits",
        "POST",
        ctx.userA.cookie,
        "application/json",
        JSON.stringify({ name: "Studio Kit" }),
      ),
    );
    const kit = ((await createRes.json()) as { brandKit: { id: string } }).brandKit;

    const pngBytes = buildValidPng(16, 16);
    const upPng = await ctx.app.fetch(
      kitRequest(`/api/brand-kits/${kit.id}/logo`, "PUT", ctx.userA.cookie, "image/png", pngBytes),
    );
    expect(upPng.status).toBe(200);
    const pngKey = ((await upPng.json()) as { brandKit: { logoR2Key: string } }).brandKit.logoR2Key;
    expect(ctx.storage.objects.has(pngKey)).toBe(true);

    // Serve PNG with CORP: cross-origin, nosniff, and locked CSP.
    const getPng = await ctx.app.fetch(
      kitRequest(`/api/brand-kits/${kit.id}/logo`, "GET", ctx.userA.cookie),
    );
    expect(getPng.status).toBe(200);
    expect(getPng.headers.get("content-type")).toBe("image/png");
    expect(getPng.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    expect(getPng.headers.get("x-content-type-options")).toBe("nosniff");
    expect(getPng.headers.get("content-security-policy")).toBe("default-src 'none'");
    expect(new Uint8Array(await getPng.arrayBuffer())).toEqual(pngBytes);

    // Cross-tenant GET returns uniform 404.
    expect(
      (await ctx.app.fetch(kitRequest(`/api/brand-kits/${kit.id}/logo`, "GET", ctx.userB.cookie)))
        .status,
    ).toBe(404);

    // Replace with WebP -> old PNG key deleted.
    const webpBytes = buildValidVp8lWebp(24, 24);
    const upWebp = await ctx.app.fetch(
      kitRequest(
        `/api/brand-kits/${kit.id}/logo`,
        "PUT",
        ctx.userA.cookie,
        "image/webp",
        webpBytes,
      ),
    );
    expect(upWebp.status).toBe(200);
    const webpKey = ((await upWebp.json()) as { brandKit: { logoR2Key: string } }).brandKit
      .logoR2Key;
    expect(ctx.storage.objects.has(pngKey)).toBe(false);
    expect(ctx.storage.objects.has(webpKey)).toBe(true);

    // Delete Brand Kit -> WebP key deleted too.
    const delRes = await ctx.app.fetch(
      kitRequest(`/api/brand-kits/${kit.id}`, "DELETE", ctx.userA.cookie),
    );
    expect(delRes.status).toBe(200);
    expect(ctx.storage.objects.has(webpKey)).toBe(false);
  });

  it("cleans up uploaded logo when setLogo returns null and enforces 256 KiB fallback stream cap", async () => {
    const storage = new InMemoryWasabiAdapter();
    const kitId = "11111111-1111-4111-8111-111111111111";
    const ownerId = "22222222-2222-4222-8222-222222222222";
    const fakeRepo: IBrandKitRepository = {
      listByOwner: async () => [],
      findByIdForOwner: async () => ({
        id: kitId,
        ownerId,
        name: "Race Kit",
        fontsJson: {},
        paletteJson: {},
        logoR2Key: null,
        logoMimeType: null,
        captionPresetJson: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      create: async () => {
        throw new Error("unused");
      },
      update: async () => null,
      setLogo: async () => null, // Simulate concurrent delete before setLogo commits.
      delete: async () => null,
    };
    loadEdgeSecurityConfig(createTestEnv());
    const standalone = new Hono<EdgeEnv>();
    standalone.use("*", async (c, next) => {
      c.set("ownerId", ownerId);
      await next();
    });
    registerBrandKitRoutes(standalone, { repo: fakeRepo, storage });

    // Without T-026 middleware pre-buffering, oversized binary stream must return 413.
    const oversized = new Uint8Array(MAX_LOGO_BYTES + 16);
    const tooBig = await standalone.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/brand-kits/${kitId}/logo`, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: oversized as unknown as BodyInit,
      }),
    );
    expect(tooBig.status).toBe(413);
    expect(storage.putCalls.length).toBe(0);

    // Concurrent delete (setLogo -> null) must delete the newly uploaded Wasabi logo.
    const raceRes = await standalone.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/brand-kits/${kitId}/logo`, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: buildValidPng(8, 8) as unknown as BodyInit,
      }),
    );
    expect(raceRes.status).toBe(404);
    expect(storage.putCalls.length).toBe(1);
    expect(storage.deleteCalls).toEqual(storage.putCalls);
    expect(storage.objects.size).toBe(0);
  });
});
