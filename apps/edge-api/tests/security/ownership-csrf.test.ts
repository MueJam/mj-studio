import { describe, expect, it } from "vitest";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { assertResourceOwner, getOwnerId } from "../../src/middleware/ownership";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
  TEST_USER_ID,
} from "./helpers";

const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";

async function buildOwnershipApp() {
  const clock = createTestClock();
  const config = loadEdgeSecurityConfig(createTestEnv());
  const cookie = await createAccessCookieHeader(config, { nowMs: clock.now() });
  const app = createEdgeSecurityApp({
    config,
    nowFn: clock.now,
    extraPublicRoutes: [
      { method: "POST", path: "/api/auth/refresh", kind: "auth" },
      { method: "POST", path: "/api/billing/webhook", kind: "webhook" },
    ],
  });
  app.get("/api/projects/own", (c) => c.json({ ownerId: getOwnerId(c) }));
  app.get("/api/projects/:id", (c) => {
    const recordOwner = c.req.query("recordOwner") ?? TEST_USER_ID;
    assertResourceOwner(c.get("auth"), recordOwner);
    return c.json({ ok: true, ownerId: getOwnerId(c) });
  });
  app.post("/api/projects", async (c) => {
    const body = (await c.req.json()) as Record<string, unknown>;
    return c.json({ ok: true, ownerId: getOwnerId(c), body });
  });
  app.post("/api/auth/refresh", (c) => c.json({ ok: true }));
  app.post("/api/billing/webhook", (c) => c.json({ ok: true }));
  return { app, cookie, config, clock };
}

describe("owner_id == auth.sub enforcement", () => {
  it("derives owner scope exclusively from the authenticated subject", async () => {
    const { app, cookie } = await buildOwnershipApp();
    const response = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/projects/own`, { headers: { cookie } }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ownerId: TEST_USER_ID });
  });

  it("returns 403 for cross-tenant resources and forged owner fields or headers", async () => {
    const { app, cookie } = await buildOwnershipApp();
    const crossTenant = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/projects/p1?recordOwner=${OTHER_USER_ID}`, {
        headers: { cookie },
      }),
    );
    expect(crossTenant.status).toBe(403);
    expect(await crossTenant.json()).toMatchObject({ error: { code: "forbidden" } });

    const forgedQuery = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/projects/own?owner_id=${OTHER_USER_ID}`, {
        headers: { cookie },
      }),
    );
    expect(forgedQuery.status).toBe(403);

    const forgedDuplicateQuery = await app.fetch(
      new Request(
        `${TEST_APP_ORIGIN}/api/projects/own?owner_id=${TEST_USER_ID}&owner_id=${OTHER_USER_ID}`,
        { headers: { cookie } },
      ),
    );
    expect(forgedDuplicateQuery.status).toBe(403);

    const forgedHeader = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/projects/own`, {
        headers: { cookie, "x-owner-id": OTHER_USER_ID },
      }),
    );
    expect(forgedHeader.status).toBe(403);

    const forgedBody = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/projects`, {
        method: "POST",
        headers: {
          cookie,
          origin: TEST_APP_ORIGIN,
          "content-type": "application/json",
        },
        body: JSON.stringify({ owner_id: OTHER_USER_ID }),
      }),
    );
    expect(forgedBody.status).toBe(403);

    const forgedTextPlainBody = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/projects`, {
        method: "POST",
        headers: {
          cookie,
          origin: TEST_APP_ORIGIN,
          "content-type": "text/plain",
        },
        body: JSON.stringify({ owner_id: OTHER_USER_ID }),
      }),
    );
    expect(forgedTextPlainBody.status).toBe(403);

    const forgedNestedBody = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/projects`, {
        method: "POST",
        headers: {
          cookie,
          origin: TEST_APP_ORIGIN,
          "content-type": "application/json",
        },
        body: JSON.stringify({ items: [{ meta: { ownerId: OTHER_USER_ID } }] }),
      }),
    );
    expect(forgedNestedBody.status).toBe(403);

    const forgedArrayBody = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/projects`, {
        method: "POST",
        headers: {
          cookie,
          origin: TEST_APP_ORIGIN,
          "content-type": "application/json",
        },
        body: JSON.stringify([{ owner_id: OTHER_USER_ID }]),
      }),
    );
    expect(forgedArrayBody.status).toBe(403);

    const equalOwner = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/projects`, {
        method: "POST",
        headers: {
          cookie,
          origin: TEST_APP_ORIGIN,
          "content-type": "application/json",
        },
        body: JSON.stringify({ ownerId: TEST_USER_ID, nested: { owner_id: TEST_USER_ID } }),
      }),
    );
    expect(equalOwner.status).toBe(200);
  });
});

describe("CSRF origin guard for cookie-authenticated mutations", () => {
  it("requires Origin === APP_ORIGIN or Sec-Fetch-Site: same-origin", async () => {
    const { app, cookie } = await buildOwnershipApp();
    const body = JSON.stringify({ title: "x" });

    const okOrigin = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/projects`, {
        method: "POST",
        headers: { cookie, origin: TEST_APP_ORIGIN, "content-type": "application/json" },
        body,
      }),
    );
    expect(okOrigin.status).toBe(200);

    const okFetchSite = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/projects`, {
        method: "POST",
        headers: { cookie, "sec-fetch-site": "same-origin", "content-type": "application/json" },
        body,
      }),
    );
    expect(okFetchSite.status).toBe(200);

    const rejectedHeaders: Array<Record<string, string>> = [
      { cookie, origin: "https://evil.example", "content-type": "application/json" },
      { cookie, origin: "null", "content-type": "application/json" },
      { cookie, "sec-fetch-site": "same-site", "content-type": "application/json" },
      { cookie, "content-type": "application/json" },
    ];
    for (const headers of rejectedHeaders) {
      const response = await app.fetch(
        new Request(`${TEST_APP_ORIGIN}/api/projects`, {
          method: "POST",
          headers,
          body,
        }),
      );
      expect(response.status, JSON.stringify(headers)).toBe(403);
      expect(await response.json()).toMatchObject({
        error: { code: expect.stringMatching(/^csrf_/) },
      });
    }

    const refreshNoOrigin = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/auth/refresh`, {
        method: "POST",
        headers: { cookie },
      }),
    );
    expect(refreshNoOrigin.status).toBe(403);

    const getWithoutOrigin = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/projects/own`, { headers: { cookie } }),
    );
    expect(getWithoutOrigin.status).toBe(200);

    const noCookieMutation = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/billing/webhook`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    );
    expect(noCookieMutation.status).toBe(200);
  });
});
