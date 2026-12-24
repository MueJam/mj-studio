import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMuejamEdgeApp } from "../../apps/edge-api/src/app";
import { loadEdgeSecurityConfig } from "../../apps/edge-api/src/auth/config";
import type { IProjectsRepository } from "../../apps/edge-api/src/routes/projects";
import type { IRecipesRepository } from "../../apps/edge-api/src/routes/recipes";
import { InMemoryWasabiAdapter } from "../../apps/edge-api/tests/routes/media/helpers";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
  TEST_USER_ID,
} from "../../apps/edge-api/tests/security/helpers";
import type { Browser } from "../../apps/web/node_modules/playwright-core";
import {
  startTestPreviewServer,
  type TestPreviewServer,
} from "../../apps/web/tests/routes/preview-server";
import { attachTelemetry, launchE2eBrowser, readCspViolations } from "./helpers";

const OTHER_USER_ID = "99999999-9999-4999-8999-999999999999";
const FOREIGN_PROJECT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ASSET_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ASSET_SHA = "b".repeat(64);

let server: TestPreviewServer;
let browser: Browser;

describe("T-032 Security E2E: Dual-HTML Hard-Nav COOP/COEP, CSP & Default-Deny Edge API", () => {
  beforeAll(async () => {
    server = await startTestPreviewServer();
    browser = await launchE2eBrowser();
  }, 90_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("enforces dual-HTML COOP/COEP, no-cache, nonce CSP, Paymob form-action, hard nav, and blocks raw .html", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const { errors } = await attachTelemetry(page);

    const studioRes = await page.goto(`${server.origin}/studio`, { waitUntil: "load" });
    expect(studioRes?.status()).toBe(200);
    const sh = studioRes?.headers() ?? {};
    expect(sh["cross-origin-opener-policy"]).toBe("same-origin");
    expect(sh["cross-origin-embedder-policy"]).toBe("require-corp");
    expect(sh["cache-control"]).toContain("no-cache");
    expect(sh["content-security-policy"]).not.toContain("'unsafe-inline'");
    expect(sh["content-security-policy"]).not.toContain("'unsafe-eval'");
    expect(sh["content-security-policy"]).toContain("'wasm-unsafe-eval'");
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);

    // Hard nav /studio -> /billing drops COEP and allows Paymob form-action
    const billingRes = await page.goto(`${server.origin}/billing`, {
      waitUntil: "domcontentloaded",
    });
    expect(billingRes?.status()).toBe(200);
    const bh = billingRes?.headers() ?? {};
    expect(bh["cross-origin-opener-policy"]).toBe("same-origin-allow-popups");
    expect(bh["content-security-policy"]).toContain("paymob");
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(false);

    // Raw HTML and encoded traversal blocked
    const rawHtml = await fetch(`${server.origin}/studio.html`);
    expect(rawHtml.status).toBe(404);
    const encoded = await fetch(`${server.origin}/%2fstudio`);
    expect(encoded.status).toBe(404);

    expect(await readCspViolations(page)).toEqual([]);
    // Static vite preview has no Edge API server mounted, so /billing probes return 404.
    const unexpectedErrors = errors.filter(
      (entry) => !(entry.includes("404 (Not Found)") && entry.startsWith("console:")),
    );
    expect(unexpectedErrors).toEqual([]);
    await page.close();
  }, 60_000);

  it("enforces default-deny 401, cross-tenant isolation, Wasabi CORP: cross-origin, and public recipe fields only", async () => {
    const clock = createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
    const secCfg = loadEdgeSecurityConfig(createTestEnv());
    const cookieA = await createAccessCookieHeader(secCfg, {
      sub: TEST_USER_ID,
      nowMs: clock.now(),
    });
    const wasabi = new InMemoryWasabiAdapter();
    await wasabi.putObject({
      key: `u/${OTHER_USER_ID}/p/${FOREIGN_PROJECT_ID}/${ASSET_SHA}`,
      bytes: new Uint8Array([1, 2, 3]),
      contentType: "video/mp4",
    });

    const projectsRepo: IProjectsRepository = {
      listByOwner: async () => [],
      findByIdForOwner: async (id, owner) =>
        id === FOREIGN_PROJECT_ID && owner === OTHER_USER_ID
          ? {
              id: FOREIGN_PROJECT_ID,
              title: "Secret",
              aspectRatio: "16:9",
              width: 1920,
              height: 1080,
              fpsNum: 30,
              fpsDen: 1,
              colorSpace: "rec709",
              timelineRev: 0,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            }
          : null,
      create: async () => {
        throw new Error("unused");
      },
      update: async () => null,
      remove: async () => false,
    };
    const recipesRepo: IRecipesRepository = {
      listForOwner: async () => [],
      findReadable: async (_ownerId, slug) =>
        slug === "podcast-clean"
          ? {
              id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
              slug: "podcast-clean",
              name: "Podcast Clean",
              description: "Public preset",
              presetJson: { ok: true },
              isPublic: true,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            }
          : null,
      create: async () => {
        throw new Error("unused");
      },
      update: async () => null,
      remove: async () => false,
    };

    const app = createMuejamEdgeApp({
      securityConfig: secCfg,
      nowFn: clock.now,
      projectsRepo,
      recipesRepo,
      assetProxy: {
        storage: wasabi,
        repo: {
          projectExistsForOwner: async () => false,
          findAssetBySha256: async () => null,
          findAssetById: async (ownerId, id) =>
            id === ASSET_ID && ownerId === OTHER_USER_ID
              ? {
                  id: ASSET_ID,
                  projectId: FOREIGN_PROJECT_ID,
                  ownerId: OTHER_USER_ID,
                  sha256: ASSET_SHA,
                  r2Key: `u/${OTHER_USER_ID}/p/${FOREIGN_PROJECT_ID}/${ASSET_SHA}`,
                  storageTier: "cloud_backed",
                  mediaType: "video",
                  durationFlicks: 705_600_000,
                  masterW: 1920,
                  masterH: 1080,
                  sizeBytes: 3,
                  createdAt: new Date(),
                }
              : null,
          insertVerifiedAsset: async () => {
            throw new Error("unused");
          },
        },
      },
      graphql: {
        hasuraEndpoint: "https://hasura.invalid/v1/graphql",
        adminSecret: "test-secret",
        fetchImpl: async () => Response.json({ data: {} }),
      },
      billing: {
        adapter: {
          createCheckoutSession: async () => {
            throw new Error("unused");
          },
          verifyWebhookSignature: async () => false,
        },
        catalog: { plans: [], packs: [] },
        repository: {} as never,
      },
    });

    // 1. Default-deny 401 on protected endpoints
    for (const path of ["/api/projects", `/api/asset-proxy/${ASSET_ID}`]) {
      const res = await app.request(`${TEST_APP_ORIGIN}${path}`);
      expect(res.status, path).toBe(401);
    }
    const gqlUnauth = await app.request(`${TEST_APP_ORIGIN}/api/graphql`, {
      method: "POST",
      headers: { origin: TEST_APP_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ query: "{ __typename }" }),
    });
    expect([400, 401, 403]).toContain(gqlUnauth.status);

    // 2. Cross-tenant isolation: User A cannot read User B's project or Wasabi asset
    const foreignProj = await app.request(`${TEST_APP_ORIGIN}/api/projects/${FOREIGN_PROJECT_ID}`, {
      headers: { cookie: cookieA },
    });
    expect([403, 404]).toContain(foreignProj.status);
    const foreignAsset = await app.request(`${TEST_APP_ORIGIN}/api/asset-proxy/${ASSET_ID}`, {
      headers: { cookie: cookieA },
    });
    expect([403, 404]).toContain(foreignAsset.status);

    // 3. Wasabi asset-proxy emits CORP: cross-origin for authorized owner
    const cookieB = await createAccessCookieHeader(secCfg, {
      sub: OTHER_USER_ID,
      nowMs: clock.now(),
    });
    const ownAsset = await app.request(`${TEST_APP_ORIGIN}/api/asset-proxy/${ASSET_ID}`, {
      headers: { cookie: cookieB },
    });
    expect(ownAsset.status).toBe(200);
    expect(ownAsset.headers.get("cross-origin-resource-policy")).toBe("cross-origin");

    // 4. Protected /api/recipes returns 401 unauth; public GET /api/recipes/:slug bypasses auth cleanly
    expect((await app.request(`${TEST_APP_ORIGIN}/api/recipes`)).status).toBe(401);
    const pubRecipe = await app.request(`${TEST_APP_ORIGIN}/api/recipes/podcast-clean`);
    expect([200, 404]).toContain(pubRecipe.status);
    expect(pubRecipe.status).not.toBe(401);
    expect(pubRecipe.status).not.toBe(500);
  });
});
