import { describe, expect, it } from "vitest";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import {
  type CustomEffectPresetDto,
  type IEffectsPresetRepository,
  registerEffectsRoutes,
} from "../../src/routes/effects";
import {
  type ITemplatesRepository,
  registerTemplatesRoutes,
  type TemplateDto,
} from "../../src/routes/templates";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
  TEST_USER_ID,
} from "../security/helpers";

const OTHER_USER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function makeInMemoryTemplatesRepo(nowFn: () => number): ITemplatesRepository {
  const store = new Map<string, TemplateDto>();
  let seq = 1;
  return {
    list: async (ownerId, filter) => {
      const rows = Array.from(store.values()).filter((t) => {
        const matchesScope =
          filter.scope === "public"
            ? t.isPublic
            : filter.scope === "mine"
              ? t.ownerId === ownerId
              : t.isPublic || t.ownerId === ownerId;
        const matchesCat = filter.category === undefined || t.category === filter.category;
        return matchesScope && matchesCat;
      });
      return rows;
    },
    findById: async (id) => store.get(id) ?? null,
    create: async (ownerId, input) => {
      const id = `10000000-0000-4000-8000-${String(seq++).padStart(12, "0")}`;
      const ts = new Date(nowFn()).toISOString();
      const dto: TemplateDto = {
        id,
        ownerId,
        name: input.name,
        description: input.description,
        category: input.category,
        isPublic: input.isPublic,
        useCount: 0,
        durationFlicks: input.durationFlicks,
        widthPx: input.widthPx,
        heightPx: input.heightPx,
        fpsNum: input.fpsNum,
        fpsDen: input.fpsDen,
        snapshotJson: input.snapshotJson,
        createdAt: ts,
        updatedAt: ts,
      };
      store.set(id, dto);
      return dto;
    },
    updateForOwner: async (ownerId, id, input) => {
      const ex = store.get(id);
      if (ex === undefined || ex.ownerId !== ownerId) return null;
      const definedPatch = Object.fromEntries(
        Object.entries(input).filter(([, value]) => value !== undefined),
      ) as Partial<TemplateDto>;
      const next: TemplateDto = {
        ...ex,
        ...definedPatch,
        updatedAt: new Date(nowFn()).toISOString(),
      };
      store.set(id, next);
      return next;
    },
    removeForOwner: async (ownerId, id) => {
      const ex = store.get(id);
      if (ex === undefined || ex.ownerId !== ownerId) return false;
      return store.delete(id);
    },
    incrementUseCount: async (id) => {
      const ex = store.get(id);
      if (ex === undefined) return null;
      const next: TemplateDto = {
        ...ex,
        useCount: ex.useCount + 1,
        updatedAt: new Date(nowFn()).toISOString(),
      };
      store.set(id, next);
      return next;
    },
  };
}

function makeInMemoryEffectsRepo(nowFn: () => number): IEffectsPresetRepository {
  const presets: CustomEffectPresetDto[] = [];
  let seq = 1;
  return {
    listByOwner: async (ownerId) => presets.filter((p) => p.ownerId === ownerId),
    create: async (ownerId, input) => {
      const dto: CustomEffectPresetDto = {
        id: `20000000-0000-4000-8000-${String(seq++).padStart(12, "0")}`,
        ownerId,
        name: input.name,
        kind: input.kind,
        baseEffectId: input.baseEffectId,
        intensityNorm: input.intensityNorm,
        paramsJson: input.paramsJson,
        createdAt: new Date(nowFn()).toISOString(),
      };
      presets.push(dto);
      return dto;
    },
  };
}

function authedReq(method: string, path: string, cookie: string, body?: unknown): Request {
  const headers: Record<string, string> = { cookie, origin: TEST_APP_ORIGIN };
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${TEST_APP_ORIGIN}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function setupHarness() {
  const clock = createTestClock(Date.UTC(2026, 11, 24, 15, 0, 0));
  const config = loadEdgeSecurityConfig(createTestEnv());
  const app = createEdgeSecurityApp({ config, nowFn: clock.now });
  registerTemplatesRoutes(app, { repo: makeInMemoryTemplatesRepo(clock.now) });
  registerEffectsRoutes(app, { repo: makeInMemoryEffectsRepo(clock.now) });
  const cookieA = await createAccessCookieHeader(config, { sub: TEST_USER_ID, nowMs: clock.now() });
  const cookieB = await createAccessCookieHeader(config, {
    sub: OTHER_USER_ID,
    nowMs: clock.now(),
  });
  return { app, cookieA, cookieB };
}

describe("Templates & Effects Edge API routes (T-046)", () => {
  it("enforces default-deny auth and 64 KiB snapshot cap + Flicks validation", async () => {
    const { app, cookieA } = await setupHarness();

    expect((await app.fetch(new Request(`${TEST_APP_ORIGIN}/api/templates`))).status).toBe(401);
    expect((await app.fetch(new Request(`${TEST_APP_ORIGIN}/api/effects`))).status).toBe(401);

    // Reject snapshotJson > 64 KiB with 413.
    const oversized = await app.fetch(
      authedReq("POST", "/api/templates", cookieA, {
        name: "Oversized",
        durationFlicks: 705_600_000,
        snapshotJson: { blob: "x".repeat(70_000) },
      }),
    );
    expect(oversized.status).toBe(413);

    // Reject zero/non-integer durationFlicks with 400.
    const badFlicks = await app.fetch(
      authedReq("POST", "/api/templates", cookieA, {
        name: "Zero",
        durationFlicks: 0,
        snapshotJson: { tracks: [] },
      }),
    );
    expect(badFlicks.status).toBe(400);
  });

  it("supports Templates CRUD, scope/category filters, tenant isolation, duplicate, and use", async () => {
    const { app, cookieA, cookieB } = await setupHarness();

    // User A creates one public template and one private template.
    const pubRes = await app.fetch(
      authedReq("POST", "/api/templates", cookieA, {
        name: "Podcast Intro",
        description: "Arabic/English podcast intro",
        category: "podcast",
        isPublic: true,
        durationFlicks: 705_600_000 * 10,
        snapshotJson: { tracks: [{ id: "t_main", items: [] }] },
      }),
    );
    expect(pubRes.status).toBe(201);
    const pubTpl = ((await pubRes.json()) as { template: TemplateDto }).template;

    const privRes = await app.fetch(
      authedReq("POST", "/api/templates", cookieA, {
        name: "Private Draft",
        category: "shorts",
        isPublic: false,
        durationFlicks: 705_600_000 * 5,
        widthPx: 1080,
        heightPx: 1920,
        snapshotJson: { tracks: [] },
      }),
    );
    expect(privRes.status).toBe(201);
    const privTpl = ((await privRes.json()) as { template: TemplateDto }).template;

    // Scope & category filtering for User B.
    const listAllB = await app.fetch(
      authedReq("GET", "/api/templates?scope=all&category=podcast", cookieB),
    );
    expect(listAllB.status).toBe(200);
    const listAllBJson = (await listAllB.json()) as { templates: TemplateDto[] };
    expect(listAllBJson.templates.map((t) => t.id)).toEqual([pubTpl.id]);

    const listMineB = await app.fetch(authedReq("GET", "/api/templates?scope=mine", cookieB));
    expect(((await listMineB.json()) as { templates: TemplateDto[] }).templates).toHaveLength(0);

    // Public readable by User B; private hidden (404) from User B.
    expect((await app.fetch(authedReq("GET", `/api/templates/${pubTpl.id}`, cookieB))).status).toBe(
      200,
    );
    expect(
      (await app.fetch(authedReq("GET", `/api/templates/${privTpl.id}`, cookieB))).status,
    ).toBe(404);

    // Cross-tenant PATCH/DELETE blocked: 403 on public, 404 on private.
    expect(
      (
        await app.fetch(
          authedReq("PATCH", `/api/templates/${pubTpl.id}`, cookieB, { name: "Hijack" }),
        )
      ).status,
    ).toBe(403);
    expect(
      (await app.fetch(authedReq("DELETE", `/api/templates/${pubTpl.id}`, cookieB))).status,
    ).toBe(403);
    expect(
      (
        await app.fetch(
          authedReq("PATCH", `/api/templates/${privTpl.id}`, cookieB, { name: "Hijack" }),
        )
      ).status,
    ).toBe(404);

    // User B duplicates User A's public template -> gets private copy owned by User B.
    const dupRes = await app.fetch(
      authedReq("POST", `/api/templates/${pubTpl.id}/duplicate`, cookieB, {
        name: "My Podcast Fork",
      }),
    );
    expect(dupRes.status).toBe(201);
    const dupTpl = ((await dupRes.json()) as { template: TemplateDto }).template;
    expect(dupTpl.ownerId).toBe(OTHER_USER_ID);
    expect(dupTpl.isPublic).toBe(false);
    expect(dupTpl.name).toBe("My Podcast Fork");

    // User B cannot duplicate User A's private template.
    expect(
      (await app.fetch(authedReq("POST", `/api/templates/${privTpl.id}/duplicate`, cookieB)))
        .status,
    ).toBe(404);

    // POST /api/templates/:id/use increments useCount and returns cloned Flicks project payload.
    const use1 = await app.fetch(authedReq("POST", `/api/templates/${pubTpl.id}/use`, cookieB));
    expect(use1.status).toBe(200);
    const use1Body = (await use1.json()) as {
      template: TemplateDto;
      projectPayload: { sourceTemplateId: string; durationFlicks: number };
    };
    expect(use1Body.template.useCount).toBe(1);
    expect(use1Body.projectPayload.sourceTemplateId).toBe(pubTpl.id);
    expect(use1Body.projectPayload.durationFlicks).toBe(705_600_000 * 10);

    const use2 = await app.fetch(authedReq("POST", `/api/templates/${pubTpl.id}/use`, cookieA));
    expect(((await use2.json()) as { template: TemplateDto }).template.useCount).toBe(2);

    // Owner A can PATCH and DELETE their own template.
    const patchA = await app.fetch(
      authedReq("PATCH", `/api/templates/${privTpl.id}`, cookieA, { name: "Updated Private" }),
    );
    expect(patchA.status).toBe(200);
    expect(((await patchA.json()) as { template: TemplateDto }).template.name).toBe(
      "Updated Private",
    );
    const delA = await app.fetch(authedReq("DELETE", `/api/templates/${privTpl.id}`, cookieA));
    expect(delA.status).toBe(200);
    expect(
      (await app.fetch(authedReq("GET", `/api/templates/${privTpl.id}`, cookieA))).status,
    ).toBe(404);
  });

  it("serves built-in effects/filters/transitions/captions/6 motion packs and tenant-scoped POST /api/effects", async () => {
    const { app, cookieA, cookieB } = await setupHarness();

    const createRes = await app.fetch(
      authedReq("POST", "/api/effects", cookieA, {
        name: "My Warm Look",
        kind: "filter",
        baseEffectId: "warm-desert",
        intensityNorm: 0.72,
        paramsJson: { contrast: 1.1 },
      }),
    );
    expect(createRes.status).toBe(201);
    const created = ((await createRes.json()) as { preset: CustomEffectPresetDto }).preset;
    expect(created.ownerId).toBe(TEST_USER_ID);

    // Invalid intensity rejected (400), oversized paramsJson rejected (413).
    expect(
      (
        await app.fetch(
          authedReq("POST", "/api/effects", cookieA, {
            name: "Bad",
            kind: "effect",
            baseEffectId: "vignette",
            intensityNorm: 1.5,
          }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await app.fetch(
          authedReq("POST", "/api/effects", cookieA, {
            name: "Huge",
            kind: "effect",
            baseEffectId: "vignette",
            paramsJson: { blob: "y".repeat(20_000) },
          }),
        )
      ).status,
    ).toBe(413);

    // GET /api/effects returns full catalog + caller-only customPresets.
    const getA = await app.fetch(authedReq("GET", "/api/effects", cookieA));
    expect(getA.status).toBe(200);
    const bodyA = (await getA.json()) as {
      effects: unknown[];
      filters: unknown[];
      transitions: unknown[];
      captionTemplates: unknown[];
      motionPacks: unknown[];
      customPresets: CustomEffectPresetDto[];
    };
    expect(bodyA.effects.length).toBeGreaterThanOrEqual(6);
    expect(bodyA.filters.length).toBeGreaterThanOrEqual(6);
    expect(bodyA.transitions).toHaveLength(6);
    expect(bodyA.captionTemplates).toHaveLength(6);
    expect(bodyA.motionPacks).toHaveLength(6);
    expect(bodyA.customPresets).toHaveLength(1);
    expect(bodyA.customPresets[0]?.id).toBe(created.id);

    // User B does not see User A's custom presets.
    const getB = await app.fetch(authedReq("GET", "/api/effects", cookieB));
    const bodyB = (await getB.json()) as { customPresets: CustomEffectPresetDto[] };
    expect(bodyB.customPresets).toHaveLength(0);
  });
});
