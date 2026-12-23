import { describe, expect, it } from "vitest";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { getOwnerId } from "../../src/middleware/ownership";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
  TEST_USER_ID,
} from "./helpers";

const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";

async function buildPathTestApp() {
  const clock = createTestClock();
  const config = loadEdgeSecurityConfig(createTestEnv());
  const cookie = await createAccessCookieHeader(config, { nowMs: clock.now() });
  const app = createEdgeSecurityApp({ config, nowFn: clock.now });
  app.get("/api/projects", (c) => c.json({ ownerId: getOwnerId(c) }));
  app.post("/api/projects", (c) => c.json({ ok: true, ownerId: getOwnerId(c) }));
  app.get("/api/recipes/:slug", (c) => c.json({ slug: c.get("publicRecipeSlug") }));
  app.get("/studio/home", (c) =>
    c.html(`<html><script nonce="${c.get("cspNonce")}"></script></html>`),
  );
  app.get("/auth/login", (c) => c.html("<html></html>"));
  return { app, cookie };
}

describe("canonical path handling matches Hono routing", () => {
  it("does not bypass default-deny auth with percent-encoded unreserved paths", async () => {
    const { app, cookie } = await buildPathTestApp();
    const unauthenticated = await app.fetch(new Request(`${TEST_APP_ORIGIN}/%61pi/projects`));
    expect(unauthenticated.status).toBe(401);
    expect(await unauthenticated.json()).toMatchObject({ error: { code: "unauthorized" } });

    const authenticated = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/%61pi/projects`, { headers: { cookie } }),
    );
    expect(authenticated.status).toBe(200);
    expect(await authenticated.json()).toEqual({ ownerId: TEST_USER_ID });

    const publicRecipe = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/%61pi/recipes/public-recipe`),
    );
    expect(publicRecipe.status).toBe(200);
    expect(await publicRecipe.json()).toEqual({ slug: "public-recipe" });
  });

  it("enforces CSRF and owner guards on percent-encoded mutation paths", async () => {
    const { app, cookie } = await buildPathTestApp();
    const evilOrigin = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/%61pi/projects`, {
        method: "POST",
        headers: {
          cookie,
          origin: "https://evil.example",
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );
    expect(evilOrigin.status).toBe(403);
    expect(await evilOrigin.json()).toMatchObject({ error: { code: "csrf_origin_mismatch" } });

    const sameOrigin = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/%61pi/projects`, {
        method: "POST",
        headers: { cookie, origin: TEST_APP_ORIGIN, "content-type": "application/json" },
        body: "{}",
      }),
    );
    expect(sameOrigin.status).toBe(200);

    const forgedOwner = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/%61pi/projects?owner_id=${OTHER_USER_ID}`, {
        headers: { cookie },
      }),
    );
    expect(forgedOwner.status).toBe(403);
  });

  it("applies dual-HTML headers and rejects malformed or separator-encoded paths", async () => {
    const { app } = await buildPathTestApp();
    const studio = await app.fetch(new Request(`${TEST_APP_ORIGIN}/%73tudio/home`));
    expect(studio.status).toBe(200);
    expect(studio.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(studio.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(studio.headers.get("cache-control")).toBe("private, no-cache");
    expect(studio.headers.get("content-security-policy")).toMatch(/nonce-[A-Za-z0-9_-]+/);

    const auth = await app.fetch(new Request(`${TEST_APP_ORIGIN}/%61uth/login`));
    expect(auth.status).toBe(200);
    expect(auth.headers.get("cross-origin-opener-policy")).toBe("same-origin-allow-popups");

    for (const path of ["/api%2fprojects", "/api%5cprojects", "/%E0%A4%A", "//api/projects"]) {
      const rejected = await app.fetch(new Request(`${TEST_APP_ORIGIN}${path}`));
      expect(rejected.status, path).toBe(400);
      expect(await rejected.json()).toMatchObject({ error: { code: "invalid_path" } });
    }
  });
});
