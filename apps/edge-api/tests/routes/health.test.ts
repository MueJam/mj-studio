import { describe, expect, it } from "vitest";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import { HEALTH_PUBLIC_ROUTES, registerHealthRoutes } from "../../src/routes/health";
import { createTestClock, createTestEnv, TEST_APP_ORIGIN } from "../security/helpers";

describe("GET /api/health and /api/health/deep", () => {
  it("reports liveness and deep probe status without exposing secrets", async () => {
    const clock = createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
    const app = createEdgeSecurityApp({
      config: loadEdgeSecurityConfig(createTestEnv()),
      nowFn: clock.now,
      extraPublicRoutes: HEALTH_PUBLIC_ROUTES,
    });
    registerHealthRoutes(app, {
      nowFn: clock.now,
      probes: [
        { name: "hasura", check: async () => true },
        { name: "wasabi", check: async () => false },
      ],
    });

    const live = await app.fetch(new Request(`${TEST_APP_ORIGIN}/api/health`));
    expect(live.status).toBe(200);
    expect(((await live.json()) as { ok: boolean }).ok).toBe(true);

    const deep = await app.fetch(new Request(`${TEST_APP_ORIGIN}/api/health/deep`));
    expect(deep.status).toBe(503);
    const body = (await deep.json()) as {
      ok: boolean;
      checks: { hasura: { ok: boolean }; wasabi: { ok: boolean } };
    };
    expect(body.ok).toBe(false);
    expect(body.checks.hasura.ok).toBe(true);
    expect(body.checks.wasabi.ok).toBe(false);
  });
});
