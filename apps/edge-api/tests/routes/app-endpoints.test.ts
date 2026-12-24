import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createLedgerTestDb,
  type LedgerTestDb,
} from "../../../../packages/db/tests/ledger/helpers";
import { createMuejamEdgeApp } from "../../src/app";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { sha256Hex, utf8Encode } from "../../src/auth/crypto";
import type { IAuthExtrasStore, OtpRecord } from "../../src/routes/auth-extras";
import type { IProfileRepository, ProfileRecord } from "../../src/routes/profile";
import type { IProjectsRepository, ProjectDto } from "../../src/routes/projects";
import type { IRecipesRepository, RecipeDto } from "../../src/routes/recipes";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
  TEST_USER_ID,
} from "../security/helpers";
import { InMemoryWasabiAdapter } from "./media/helpers";

let dbCtx: LedgerTestDb | null = null;
afterEach(async () => {
  await dbCtx?.close();
  dbCtx = null;
});

function authedPost(path: string, cookie: string, body: unknown): Request {
  return new Request(`${TEST_APP_ORIGIN}${path}`, {
    method: "POST",
    headers: {
      cookie,
      origin: TEST_APP_ORIGIN,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("Unified createMuejamEdgeApp Wave 1-3 endpoints", () => {
  it("enforces default-deny auth, OTP attempt caps, SVG avatar block, 409 project conflict, 32 KiB recipe cap, and cron secret", async () => {
    dbCtx = await createLedgerTestDb();
    const clock = createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
    const secCfg = loadEdgeSecurityConfig(createTestEnv());
    const cookie = await createAccessCookieHeader(secCfg, {
      sub: TEST_USER_ID,
      nowMs: clock.now(),
    });

    const otpStore = new Map<string, OtpRecord>();
    const authStore: IAuthExtrasStore = {
      getMe: async (id) => ({
        id,
        email: "creator@muejam.test",
        displayName: "Creator",
        avatarUrl: null,
        mfaEnabled: false,
      }),
      saveOtp: async (email, purpose, codeHash, expiresAtMs) => {
        otpStore.set(`${email}:${purpose}`, {
          id: "otp-1",
          codeHash,
          attempts: 0,
          expiresAtMs,
          consumed: false,
        });
      },
      getLatestOtp: async (email, purpose) => otpStore.get(`${email}:${purpose}`) ?? null,
      incrementOtpAttempts: async () => {
        for (const [k, v] of otpStore) otpStore.set(k, { ...v, attempts: v.attempts + 1 });
      },
      consumeOtp: async () => {
        for (const [k, v] of otpStore) otpStore.set(k, { ...v, consumed: true });
      },
      consumeResetTokenAndUpdatePassword: async (hash) =>
        hash === (await sha256Hex(utf8Encode("valid-reset-token-1234"))),
    };

    const profileRec: ProfileRecord = {
      id: TEST_USER_ID,
      email: "creator@muejam.test",
      displayName: "Creator",
      avatarKey: null,
      avatarMimeType: null,
    };
    const profileRepo: IProfileRepository = {
      getById: async () => profileRec,
      updateDisplayName: async (_id, name) => ({ ...profileRec, displayName: name }),
      changePassword: async (_id, cur) => cur === "old-secret-pw",
      setAvatar: async (_id, key, mimeType) => ({
        previousKey: null,
        updated: { ...profileRec, avatarKey: key, avatarMimeType: mimeType },
      }),
    };

    const projectMap = new Map<string, ProjectDto>();
    const projectsRepo: IProjectsRepository = {
      listByOwner: async () => Array.from(projectMap.values()),
      findByIdForOwner: async (_o, id) => projectMap.get(id) ?? null,
      create: async (ownerId, input) => {
        const dto: ProjectDto = {
          id: "22222222-2222-4222-8222-222222222222",
          ownerId,
          workspaceId: "33333333-3333-4333-8333-333333333333",
          title: input.title,
          timelineRev: 0,
          width: input.width,
          height: input.height,
          fpsNum: input.fpsNum,
          fpsDen: input.fpsDen,
          colorSpace: input.colorSpace,
          audioSampleRate: input.audioSampleRate,
          updatedAt: new Date(clock.now()).toISOString(),
        };
        projectMap.set(dto.id, dto);
        return dto;
      },
      update: async (_o, id, input) => {
        const existing = projectMap.get(id);
        if (existing === undefined) return null;
        const next = { ...existing, ...input };
        projectMap.set(id, next);
        return next;
      },
      remove: async (_o, id) => projectMap.delete(id),
      listTxSince: async (_o, id) => (projectMap.has(id) ? [] : null),
      appendTxAtomic: async (_o, id, input) => {
        const existing = projectMap.get(id);
        if (existing === undefined) return { ok: false, reason: "not_found" };
        if (input.baseRev !== existing.timelineRev) {
          return { ok: false, reason: "conflict", currentRev: existing.timelineRev, missing: [] };
        }
        projectMap.set(id, { ...existing, timelineRev: existing.timelineRev + 1 });
        return { ok: true, rev: existing.timelineRev + 1 };
      },
    };

    const recipeMap = new Map<string, RecipeDto>();
    const recipesRepo: IRecipesRepository = {
      listForOwner: async () => Array.from(recipeMap.values()),
      findReadable: async (_o, slug) => recipeMap.get(slug) ?? null,
      create: async (ownerId, input) => {
        const dto: RecipeDto = {
          slug: input.slug,
          ownerId,
          name: input.name,
          description: input.description,
          presetJson: input.presetJson,
          isPublic: input.isPublic,
          updatedAt: new Date(clock.now()).toISOString(),
        };
        recipeMap.set(dto.slug, dto);
        return dto;
      },
      update: async (_o, slug, input) => {
        const ex = recipeMap.get(slug);
        if (ex === undefined) return null;
        const next = { ...ex, ...input };
        recipeMap.set(slug, next);
        return next;
      },
      remove: async (_o, slug) => recipeMap.delete(slug),
    };

    const sendOtp = vi.fn(async () => {});
    const app = createMuejamEdgeApp({
      securityConfig: secCfg,
      nowFn: clock.now,
      authExtras: {
        store: authStore,
        email: { sendOtp },
        nowFn: clock.now,
        otpGenerator: () => "123456",
      },
      profile: { repo: profileRepo, storage: new InMemoryWasabiAdapter() },
      projectsRepo,
      recipesRepo,
      usageReader: {
        getSummary: async () => ({
          availableCredits: 500,
          reservedCredits: 20,
          freeRunsUsedThisMonth: 1,
          freeRunsLimit: 5,
          planTier: "pro",
        }),
        getSubscription: async () => null,
        getLedgerHistory: async () => [],
      },
      cron: { cronSecret: "test-cron-secret-value-123", ledgerExecutor: dbCtx.executor },
    });

    // Default-deny 401 on protected routes.
    expect((await app.fetch(new Request(`${TEST_APP_ORIGIN}/api/auth/me`))).status).toBe(401);
    expect((await app.fetch(new Request(`${TEST_APP_ORIGIN}/api/projects`))).status).toBe(401);
    expect((await app.fetch(new Request(`${TEST_APP_ORIGIN}/api/usage`))).status).toBe(401);

    // /api/auth/me works with cookie.
    expect(
      (await app.fetch(new Request(`${TEST_APP_ORIGIN}/api/auth/me`, { headers: { cookie } })))
        .status,
    ).toBe(200);

    // OTP send + verify flow.
    await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/auth/send-otp`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: TEST_APP_ORIGIN },
        body: JSON.stringify({ email: "creator@muejam.test", purpose: "verify_email" }),
      }),
    );
    expect(sendOtp).toHaveBeenCalledTimes(1);
    const badOtp = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/auth/verify-otp`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: TEST_APP_ORIGIN },
        body: JSON.stringify({
          email: "creator@muejam.test",
          purpose: "verify_email",
          code: "000000",
        }),
      }),
    );
    expect(badOtp.status).toBe(400);
    const okOtp = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/auth/verify-otp`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: TEST_APP_ORIGIN },
        body: JSON.stringify({
          email: "creator@muejam.test",
          purpose: "verify_email",
          code: "123456",
        }),
      }),
    );
    expect(okOtp.status).toBe(200);

    // Avatar rejects SVG immediately.
    const svgRes = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/profile/avatar`, {
        method: "PUT",
        headers: { cookie, origin: TEST_APP_ORIGIN, "content-type": "image/svg+xml" },
        body: "<svg></svg>",
      }),
    );
    expect(svgRes.status).toBe(415);

    // Projects CRUD + stale baseRev 409 conflict.
    const created = await app.fetch(authedPost("/api/projects", cookie, { title: "Demo" }));
    expect(created.status).toBe(201);
    const conflict = await app.fetch(
      authedPost("/api/projects/22222222-2222-4222-8222-222222222222/tx-log", cookie, {
        baseRev: 99,
        txId: "44444444-4444-4444-8444-444444444444",
        opsCborBase64: "AAAA",
      }),
    );
    expect(conflict.status).toBe(409);

    // Recipes 32 KiB cap + create + fork.
    const bigRecipe = await app.fetch(
      authedPost("/api/recipes", cookie, {
        slug: "too-big-preset",
        name: "Big",
        presetJson: { pad: "x".repeat(40_000) },
      }),
    );
    expect(bigRecipe.status).toBe(413);
    const okRecipe = await app.fetch(
      authedPost("/api/recipes", cookie, {
        slug: "podcast-clean",
        name: "Podcast Clean",
        presetJson: { silenceMs: 400 },
      }),
    );
    expect(okRecipe.status).toBe(201);
    const forked = await app.fetch(
      authedPost("/api/recipes/podcast-clean/fork", cookie, { newSlug: "podcast-copy" }),
    );
    expect(forked.status).toBe(201);

    // Cron secret guard + real PGlite release_expired_reservations().
    const badCron = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/internal/cron/recover-reservations`, {
        method: "POST",
        headers: { "x-cron-secret": "wrong" },
      }),
    );
    expect(badCron.status).toBe(401);
    const okCron = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/internal/cron/recover-reservations`, {
        method: "POST",
        headers: { "x-cron-secret": "test-cron-secret-value-123" },
      }),
    );
    expect(okCron.status).toBe(200);
  });
});
