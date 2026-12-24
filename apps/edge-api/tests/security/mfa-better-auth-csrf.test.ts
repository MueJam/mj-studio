import { describe, expect, it, vi } from "vitest";
import { createMuejamEdgeApp } from "../../src/app";
import type { BetterAuthBridge } from "../../src/auth/better-auth";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { generateTotpCode } from "../../src/auth/totp";
import type { IAuthExtrasStore } from "../../src/routes/auth-extras";
import type { IMfaRepository, MfaUserRecord } from "../../src/routes/mfa";
import type { IProfileRepository, ProfileRecord } from "../../src/routes/profile";
import { buildValidPng } from "../routes/brand-kits/helpers";
import { InMemoryWasabiAdapter } from "../routes/media/helpers";
import * as h from "./helpers";

const BETTER_AUTH_COOKIE = "muejam.session_token=valid-session-token";
const SECURE_BA_COOKIE = "__Secure-muejam.session_token=valid-session-token";

function createBetterAuthMfaHarness(options: { readonly signOutStatus?: number } = {}) {
  const clock = h.createTestClock(Date.UTC(2026, 11, 24, 15, 0, 0));
  const securityConfig = loadEdgeSecurityConfig(h.createTestEnv());
  const betterAuthCalls: string[] = [];

  const betterAuth: BetterAuthBridge = {
    handler: async (request) => {
      const path = new URL(request.url).pathname;
      betterAuthCalls.push(path);
      if (path === "/api/auth/sign-out") {
        const status = options.signOutStatus ?? 200;
        return new Response(JSON.stringify({ ok: status === 200 }), {
          status,
          headers: {
            "content-type": "application/json",
            ...(status === 200
              ? { "set-cookie": "muejam.session_token=; Path=/; Max-Age=0; HttpOnly; Secure" }
              : {}),
          },
        });
      }
      return new Response(JSON.stringify({ handledBy: "better-auth", path }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
    resolveSession: async (headers) => {
      const cookie = headers.get("cookie") ?? "";
      if (cookie.includes("valid-session-token")) {
        return { sub: h.TEST_USER_ID, sid: h.TEST_SESSION_ID };
      }
      return null;
    },
  };

  const mfaMap = new Map<string, MfaUserRecord>([
    [
      h.TEST_USER_ID,
      {
        userId: h.TEST_USER_ID,
        email: "creator@muejam.test",
        mfaSecretEnc: null,
        mfaEnabled: false,
        lastUsedStep: null,
      },
    ],
  ]);
  const mfaRepo: IMfaRepository = {
    getMfaState: async (id) => mfaMap.get(id) ?? null,
    savePendingSecret: async (id, enc) => {
      const ex = mfaMap.get(id);
      if (!ex) return false;
      mfaMap.set(id, { ...ex, mfaSecretEnc: enc, mfaEnabled: false, lastUsedStep: null });
      return true;
    },
    markMfaEnabled: async (id, step) => {
      const ex = mfaMap.get(id);
      if (!ex) return false;
      mfaMap.set(id, { ...ex, mfaEnabled: true, lastUsedStep: step });
      return true;
    },
  };

  let profile: ProfileRecord = {
    id: h.TEST_USER_ID,
    email: "creator@muejam.test",
    displayName: "Creator",
    avatarKey: null,
    avatarMimeType: null,
  };
  const profileRepo: IProfileRepository = {
    getById: async () => profile,
    updateDisplayName: async (_id, displayName) => {
      profile = { ...profile, displayName };
      return profile;
    },
    changePassword: async () => true,
    setAvatar: async (_id, avatarKey, avatarMimeType) => {
      const previousKey = profile.avatarKey;
      profile = { ...profile, avatarKey, avatarMimeType };
      return { previousKey, updated: profile };
    },
  };

  const authStore: IAuthExtrasStore = {
    getMe: async () => null,
    saveOtp: async () => {},
    getLatestOtp: async () => null,
    incrementOtpAttempts: async () => {},
    consumeOtp: async () => {},
    consumeResetTokenAndUpdatePassword: async () => false,
  };
  const onMfaVerified = vi.fn(async () => {});

  const app = createMuejamEdgeApp({
    securityConfig,
    nowFn: clock.now,
    betterAuth,
    authExtras: { store: authStore, email: { sendOtp: vi.fn(async () => {}) }, nowFn: clock.now },
    authCompat: {},
    mfa: {
      repo: mfaRepo,
      encryptionKey: securityConfig.oauthEncKeyV1,
      nowFn: clock.now,
      onMfaVerified,
    },
    profile: { repo: profileRepo, storage: new InMemoryWasabiAdapter() },
  });

  return { app, clock, mfaMap, onMfaVerified, betterAuthCalls };
}

describe("Better Auth + MFA integration, 409 re-enroll guard, and CSRF protection", () => {
  it("enforces 401 unauthenticated, 200 enroll/verify, 415 non-JSON body, and 409 re-enroll when MFA is enabled", async () => {
    const { app, clock, mfaMap, onMfaVerified } = createBetterAuthMfaHarness();

    // Unauthenticated MFA requests must still return 401 under Better Auth publicPrefixes.
    const unauthEnroll = await app.fetch(
      new Request(`${h.TEST_APP_ORIGIN}/api/auth/mfa/enroll`, {
        method: "POST",
        headers: { origin: h.TEST_APP_ORIGIN },
      }),
    );
    expect(unauthEnroll.status).toBe(401);
    const unauthVerify = await app.fetch(
      new Request(`${h.TEST_APP_ORIGIN}/api/auth/mfa/verify`, {
        method: "POST",
        headers: { origin: h.TEST_APP_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ code: "123456" }),
      }),
    );
    expect(unauthVerify.status).toBe(401);

    // Non-empty non-JSON body on enroll must be rejected with 415.
    const badTypeEnroll = await app.fetch(
      new Request(`${h.TEST_APP_ORIGIN}/api/auth/mfa/enroll`, {
        method: "POST",
        headers: {
          origin: h.TEST_APP_ORIGIN,
          cookie: BETTER_AUTH_COOKIE,
          "content-type": "text/plain",
        },
        body: "not-json",
      }),
    );
    expect(badTypeEnroll.status).toBe(415);

    // Empty body with same-origin Better Auth cookie succeeds.
    const enrollRes = await app.fetch(
      new Request(`${h.TEST_APP_ORIGIN}/api/auth/mfa/enroll`, {
        method: "POST",
        headers: { origin: h.TEST_APP_ORIGIN, cookie: BETTER_AUTH_COOKIE },
      }),
    );
    expect(enrollRes.status).toBe(200);
    const enrolled = (await enrollRes.json()) as { secretBase32: string };
    const encryptedBeforeVerify = mfaMap.get(h.TEST_USER_ID)?.mfaSecretEnc;
    expect(encryptedBeforeVerify).toMatch(/^v1:/);

    // Verify with valid TOTP code activates MFA.
    const code = await generateTotpCode({
      secret: enrolled.secretBase32,
      timestampMs: clock.now(),
    });
    const verifyRes = await app.fetch(
      new Request(`${h.TEST_APP_ORIGIN}/api/auth/mfa/verify`, {
        method: "POST",
        headers: {
          origin: h.TEST_APP_ORIGIN,
          cookie: BETTER_AUTH_COOKIE,
          "content-type": "application/json",
        },
        body: JSON.stringify({ code }),
      }),
    );
    expect(verifyRes.status).toBe(200);
    expect(mfaMap.get(h.TEST_USER_ID)?.mfaEnabled).toBe(true);
    expect(onMfaVerified).toHaveBeenCalledWith(h.TEST_USER_ID, h.TEST_SESSION_ID);

    // Re-enrolling when MFA is already enabled must return 409 and preserve existing secret & enabled flag.
    const reEnrollRes = await app.fetch(
      new Request(`${h.TEST_APP_ORIGIN}/api/auth/mfa/enroll`, {
        method: "POST",
        headers: { origin: h.TEST_APP_ORIGIN, cookie: BETTER_AUTH_COOKIE },
      }),
    );
    expect(reEnrollRes.status).toBe(409);
    expect(await reEnrollRes.json()).toMatchObject({ error: { code: "mfa_already_enabled" } });
    expect(mfaMap.get(h.TEST_USER_ID)?.mfaEnabled).toBe(true);
    expect(mfaMap.get(h.TEST_USER_ID)?.mfaSecretEnc).toBe(encryptedBeforeVerify);
  });

  it("blocks cross-origin and missing-origin CSRF on MFA, logout, and profile routes with Better Auth cookies", async () => {
    const { app } = createBetterAuthMfaHarness();
    const evilHeaders = {
      origin: "https://evil.example",
      cookie: BETTER_AUTH_COOKIE,
      "content-type": "application/json",
    };

    const endpoints: ReadonlyArray<readonly [string, BodyInit]> = [
      ["/api/auth/mfa/enroll", "{}"],
      ["/api/auth/mfa/verify", JSON.stringify({ code: "123456" })],
      ["/api/auth/logout", "{}"],
      ["/api/profile/update-data", JSON.stringify({ displayName: "Pwned" })],
      ["/api/profile/upload-avatar", JSON.stringify({ dataUrl: "data:image/png;base64,AAAA" })],
    ];
    for (const [path, body] of endpoints) {
      const res = await app.fetch(
        new Request(`${h.TEST_APP_ORIGIN}${path}`, { method: "POST", headers: evilHeaders, body }),
      );
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "csrf_origin_mismatch" } });
    }

    // Missing Origin/Referer/Sec-Fetch-Site with __Secure-muejam.session_token must also return 403.
    const missingMeta = await app.fetch(
      new Request(`${h.TEST_APP_ORIGIN}/api/profile/upload-avatar`, {
        method: "POST",
        headers: { cookie: SECURE_BA_COOKIE, "content-type": "image/png" },
        body: buildValidPng() as unknown as BodyInit,
      }),
    );
    expect(missingMeta.status).toBe(403);

    // Cross-origin Referer without Origin must also return 403.
    const badReferer = await app.fetch(
      new Request(`${h.TEST_APP_ORIGIN}/api/auth/mfa/enroll`, {
        method: "POST",
        headers: { cookie: BETTER_AUTH_COOKIE, referer: "https://evil.example/csrf" },
      }),
    );
    expect(badReferer.status).toBe(403);
  });

  it("propagates non-2xx upstream Better Auth sign-out errors and does not shadow /api/auth/reset-password", async () => {
    const { app, betterAuthCalls } = createBetterAuthMfaHarness({ signOutStatus: 403 });

    const logoutRes = await app.fetch(
      new Request(`${h.TEST_APP_ORIGIN}/api/auth/logout`, {
        method: "POST",
        headers: { origin: h.TEST_APP_ORIGIN, cookie: BETTER_AUTH_COOKIE },
      }),
    );
    expect(logoutRes.status).toBe(403);
    expect(h.findSetCookie(logoutRes, "muejam.session_token")).toBeUndefined();

    const resetRes = await app.fetch(
      new Request(`${h.TEST_APP_ORIGIN}/api/auth/reset-password`, {
        method: "POST",
        headers: { origin: h.TEST_APP_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ token: "better-auth-token", newPassword: "new-password-123" }),
      }),
    );
    expect(resetRes.status).toBe(200);
    expect(await resetRes.json()).toMatchObject({
      handledBy: "better-auth",
      path: "/api/auth/reset-password",
    });
    expect(betterAuthCalls).toContain("/api/auth/reset-password");
  });
});
