import { describe, expect, it, vi } from "vitest";
import { createMuejamEdgeApp } from "../../src/app";
import type { BetterAuthBridge } from "../../src/auth/better-auth";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME } from "../../src/auth/cookies";
import { sha256Hex, utf8Encode } from "../../src/auth/crypto";
import type { CredentialAuthService } from "../../src/auth/handlers";
import { SessionService } from "../../src/auth/session-service";
import * as totp from "../../src/auth/totp";
import type { IAuthExtrasStore, OtpRecord } from "../../src/routes/auth-extras";
import type { IMfaRepository, MfaUserRecord } from "../../src/routes/mfa";
import type { IProfileRepository, ProfileRecord } from "../../src/routes/profile";
import { buildValidPng, buildValidVp8Webp } from "../routes/brand-kits/helpers";
import { InMemoryWasabiAdapter } from "../routes/media/helpers";
import * as h from "./helpers";

const jsonReq = (path: string, body: unknown, headers: Record<string, string> = {}): Request =>
  new Request(`${h.TEST_APP_ORIGIN}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: h.TEST_APP_ORIGIN, ...headers },
    body: JSON.stringify(body),
  });

const rawPost = (path: string, type: string, body: BodyInit | Uint8Array, cookie?: string) =>
  new Request(`${h.TEST_APP_ORIGIN}${path}`, {
    method: "POST",
    headers: { origin: h.TEST_APP_ORIGIN, "content-type": type, ...(cookie ? { cookie } : {}) },
    body: body as unknown as BodyInit,
  });

describe("WebCrypto RFC 6238 TOTP and RFC 4648 Base32", () => {
  const rfcSecret = utf8Encode("12345678901234567890");

  it("matches exact RFC 6238 Appendix B SHA-1 test vectors", async () => {
    const vectors: ReadonlyArray<readonly [number, string, string]> = [
      [59, "94287082", "287082"],
      [1_111_111_109, "07081804", "081804"],
      [1_111_111_111, "14050471", "050471"],
      [1_234_567_890, "89005924", "005924"],
      [2_000_000_000, "69279037", "279037"],
      [20_000_000_000, "65353130", "353130"],
    ];
    for (const [sec, exp8, exp6] of vectors) {
      const timestampMs = sec * 1_000;
      expect(await totp.generateTotpCode({ secret: rfcSecret, timestampMs, digits: 8 })).toBe(exp8);
      expect(await totp.generateTotpCode({ secret: rfcSecret, timestampMs })).toBe(exp6);
    }
  });

  it("round-trips RFC 4648 Base32 and enforces ±1 skew window and otpauth URI", async () => {
    const encoded = totp.encodeBase32(rfcSecret);
    expect(encoded).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(totp.decodeBase32(encoded)).toEqual(rfcSecret);
    expect(totp.decodeBase32(`${encoded.toLowerCase()}====`)).toEqual(rfcSecret);
    for (const len of [0, 1, 2, 3, 4, 5, 19, 20, 32]) {
      const sample = Uint8Array.from({ length: len }, (_, i) => (i * 37 + 11) & 0xff);
      expect(totp.decodeBase32(totp.encodeBase32(sample))).toEqual(sample);
    }
    expect(() => totp.decodeBase32("INVALID!189")).toThrow();

    const baseMs = 1_234_567_890 * 1_000;
    const prev = await totp.generateTotpCode({ secret: encoded, timestampMs: baseMs - 30_000 });
    const next = await totp.generateTotpCode({ secret: encoded, timestampMs: baseMs + 30_000 });
    const stale = await totp.generateTotpCode({ secret: encoded, timestampMs: baseMs - 60_000 });
    const verify = (code: string) =>
      totp.verifyTotpCode({ secret: encoded, code, timestampMs: baseMs });
    expect(await verify(prev)).toMatchObject({ valid: true, delta: -1 });
    expect(await verify(next)).toMatchObject({ valid: true, delta: 1 });
    expect(await verify(stale)).toEqual({ valid: false, reason: "mismatch" });
    const uri = totp.buildOtpAuthUri({
      issuer: "Muejam Studio",
      accountName: "creator@muejam.test",
      secretBase32: encoded,
    });
    expect(uri).toBe(
      `otpauth://totp/Muejam%20Studio:creator%40muejam.test?secret=${encoded}&issuer=Muejam%20Studio&algorithm=SHA1&digits=6&period=30`,
    );
  });
});

function createHarness() {
  const clock = h.createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
  const securityConfig = loadEdgeSecurityConfig(h.createTestEnv());
  const sessionRepo = new h.InMemorySessionRepository();
  const sessionService = new SessionService({
    repository: sessionRepo,
    config: securityConfig,
    nowFn: clock.now,
  });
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
    savePendingSecret: async (id, mfaSecretEnc) => {
      const ex = mfaMap.get(id);
      if (!ex) return false;
      mfaMap.set(id, { ...ex, mfaSecretEnc, mfaEnabled: false, lastUsedStep: null });
      return true;
    },
    markMfaEnabled: async (id, lastUsedStep) => {
      const ex = mfaMap.get(id);
      if (!ex) return false;
      mfaMap.set(id, { ...ex, mfaEnabled: true, lastUsedStep });
      return true;
    },
  };
  const otpStore = new Map<string, OtpRecord>();
  const sendOtp = vi.fn(async () => {});
  const authStore: IAuthExtrasStore = {
    getMe: async (id) => ({
      id,
      email: "creator@muejam.test",
      displayName: "Creator",
      avatarUrl: null,
      mfaEnabled: mfaMap.get(id)?.mfaEnabled ?? false,
    }),
    saveOtp: async (email, purpose, codeHash, expiresAtMs) => {
      otpStore.set(`${email}:${purpose}`, {
        id: "o1",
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
      hash === (await sha256Hex(utf8Encode("studio-reset-token-9999"))),
  };
  const credentials: CredentialAuthService = {
    authenticate: vi.fn(async (email, pw) =>
      email === "creator@muejam.test" && pw === "correct-horse-battery"
        ? ({ ok: true, userId: h.TEST_USER_ID } as const)
        : ({ ok: false, code: "invalid_credentials", message: "Invalid credentials." } as const),
    ),
    register: vi.fn(async (_email, pw) =>
      pw.length < 10
        ? ({ ok: false, code: "weak_password", message: "Too short." } as const)
        : ({ ok: true, userId: h.TEST_USER_ID } as const),
    ),
    requestPasswordReset: vi.fn(async () => undefined),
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
  const onMfaVerified = vi.fn(async () => {});
  const app = createMuejamEdgeApp({
    securityConfig,
    nowFn: clock.now,
    auth: { sessionService, credentials, nowFn: clock.now },
    authExtras: {
      store: authStore,
      email: { sendOtp },
      nowFn: clock.now,
      otpGenerator: () => "654321",
    },
    mfa: {
      repo: mfaRepo,
      encryptionKey: securityConfig.oauthEncKeyV1,
      nowFn: clock.now,
      onMfaVerified,
    },
    authCompat: {},
    profile: { repo: profileRepo, storage: new InMemoryWasabiAdapter() },
  });
  const postStatus = async (p: string, body: unknown, hdrs?: Record<string, string>) =>
    (await app.fetch(jsonReq(p, body, hdrs))).status;
  const rawStatus = async (p: string, t: string, b: BodyInit | Uint8Array, c?: string) =>
    (await app.fetch(rawPost(p, t, b, c))).status;
  return {
    app,
    postStatus,
    rawStatus,
    clock,
    securityConfig,
    mfaMap,
    onMfaVerified,
    sendOtp,
    sessionRepo,
  };
}

describe("MFA routes, Studio OTP/Auth compat, and Profile POST aliases", () => {
  it("returns 401 on unauthenticated MFA and profile alias requests", async () => {
    const { postStatus, rawStatus } = createHarness();
    expect(await postStatus("/api/auth/mfa/enroll", {})).toBe(401);
    expect(await postStatus("/api/auth/mfa/verify", { code: "123456" })).toBe(401);
    expect(await postStatus("/api/profile/update-data", { displayName: "Host" })).toBe(401);
    expect(await rawStatus("/api/profile/upload-avatar", "image/png", buildValidPng())).toBe(401);
  });

  it("enrolls with encrypted AES-256-GCM secret, verifies TOTP, and blocks bad/replayed codes", async () => {
    const { app, postStatus, clock, securityConfig, mfaMap, onMfaVerified } = createHarness();
    const cookie = await h.createAccessCookieHeader(securityConfig, {
      sub: h.TEST_USER_ID,
      sid: h.TEST_SESSION_ID,
      nowMs: clock.now(),
    });
    const enrollRes = await app.fetch(jsonReq("/api/auth/mfa/enroll", {}, { cookie }));
    expect(enrollRes.status).toBe(200);
    const enrolled = (await enrollRes.json()) as {
      secretBase32: string;
      otpauthUri: string;
      issuer: string;
    };
    expect(enrolled.issuer).toBe("Muejam Studio");
    expect(enrolled.secretBase32).toMatch(/^[A-Z2-7]{32}$/);
    expect(enrolled.otpauthUri).toContain(`secret=${enrolled.secretBase32}`);

    const stored = mfaMap.get(h.TEST_USER_ID);
    expect(stored?.mfaEnabled).toBe(false);
    expect(stored?.mfaSecretEnc).toMatch(/^v1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/);
    expect(stored?.mfaSecretEnc).not.toContain(enrolled.secretBase32);

    expect(await postStatus("/api/auth/mfa/verify", { code: "000000" }, { cookie })).toBe(401);
    expect(mfaMap.get(h.TEST_USER_ID)?.mfaEnabled).toBe(false);

    const code = await totp.generateTotpCode({
      secret: enrolled.secretBase32,
      timestampMs: clock.now(),
    });
    const okRes = await app.fetch(jsonReq("/api/auth/mfa/verify", { code }, { cookie }));
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ verified: true, mfaEnabled: true });
    expect(mfaMap.get(h.TEST_USER_ID)?.mfaEnabled).toBe(true);
    expect(onMfaVerified).toHaveBeenCalledWith(h.TEST_USER_ID, h.TEST_SESSION_ID);
    expect(await postStatus("/api/auth/mfa/verify", { code }, { cookie })).toBe(401);
  });

  it("supports top-level Studio OTP and password reset aliases without auth", async () => {
    const { postStatus, sendOtp } = createHarness();
    const otpBase = { email: "creator@muejam.test", purpose: "verify_email" };
    expect(await postStatus("/api/send-otp", otpBase)).toBe(200);
    expect(sendOtp).toHaveBeenCalledWith("creator@muejam.test", "654321", "verify_email");
    expect(await postStatus("/api/verify-otp", { ...otpBase, code: "111111" })).toBe(400);
    expect(await postStatus("/api/verify-otp", { ...otpBase, code: "654321" })).toBe(200);
    const newPassword = "New-Strong-Password-123";
    expect(
      await postStatus("/api/reset-password", { token: "wrong-reset-token-1234", newPassword }),
    ).toBe(400);
    expect(
      await postStatus("/api/reset-password", { token: "studio-reset-token-9999", newPassword }),
    ).toBe(200);
  });

  it("supports /api/register, /api/auth/token, and /api/auth/logout with httpOnly cookies, CSRF, and size guards", async () => {
    const { app, postStatus, sessionRepo } = createHarness();
    const creds = { email: "creator@muejam.test", password: "correct-horse-battery" };
    const reg = await app.fetch(jsonReq("/api/register", { ...creds, displayName: "New Creator" }));
    expect(reg.status).toBe(204);
    expect(h.findSetCookie(reg, ACCESS_COOKIE_NAME)).toContain("HttpOnly");
    expect(h.findSetCookie(reg, REFRESH_COOKIE_NAME)).toContain("HttpOnly");

    expect(await postStatus("/api/auth/token", { email: creds.email, password: "bad" })).toBe(401);
    const tokenRes = await app.fetch(jsonReq("/api/auth/token", creds));
    expect(tokenRes.status).toBe(204);
    expect(h.findSetCookie(tokenRes, ACCESS_COOKIE_NAME)).toContain("HttpOnly");
    expect(h.findSetCookie(tokenRes, REFRESH_COOKIE_NAME)).toContain("HttpOnly");
    const cookie = h.extractCookieHeader(tokenRes);

    const csrfRes = await app.fetch(
      new Request(`${h.TEST_APP_ORIGIN}/api/auth/logout`, {
        method: "POST",
        headers: { origin: "https://evil.example", cookie },
      }),
    );
    expect(csrfRes.status).toBe(403);

    const logout = await app.fetch(
      new Request(`${h.TEST_APP_ORIGIN}/api/auth/logout`, {
        method: "POST",
        headers: { origin: h.TEST_APP_ORIGIN, cookie },
      }),
    );
    expect(logout.status).toBe(204);
    expect(h.findSetCookie(logout, ACCESS_COOKIE_NAME)).toContain("Max-Age=0");
    expect(h.findSetCookie(logout, REFRESH_COOKIE_NAME)).toContain("Max-Age=0");
    expect(
      Array.from(sessionRepo.records.values()).filter((r) => r.revokedAtMs !== null),
    ).toHaveLength(1);
    expect(
      await postStatus("/api/auth/token", { email: creds.email, password: "a".repeat(270_000) }),
    ).toBe(413);
  });

  it("sanitizes Better Auth /api/auth/token, /api/register, and /api/auth/logout responses", async () => {
    const securityConfig = loadEdgeSecurityConfig(h.createTestEnv());
    const betterAuth: BetterAuthBridge = {
      handler: async (request) => {
        const isAuth = /sign-(in|up)\/email$/.test(new URL(request.url).pathname);
        const body = isAuth
          ? {
              token: "raw-secret-token",
              user: {
                id: h.TEST_USER_ID,
                email: "c@muejam.test",
                name: "C",
                passwordHash: "$argon2id$",
                mfaSecretEnc: "v1:x",
              },
            }
          : {};
        const setCookie = isAuth
          ? "muejam.session_token=abc; Path=/; HttpOnly; Secure; SameSite=Lax"
          : "muejam.session_token=; Path=/; Max-Age=0; HttpOnly; Secure";
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { "content-type": "application/json", "set-cookie": setCookie },
        });
      },
      resolveSession: async () => null,
    };
    const app = createMuejamEdgeApp({ securityConfig, betterAuth, authCompat: {} });
    const res = await app.fetch(
      jsonReq("/api/auth/token", { email: "c@muejam.test", password: "correct-horse-battery" }),
    );
    expect(res.status).toBe(200);
    expect(h.findSetCookie(res, "muejam.session_token")).toContain("HttpOnly");
    const text = await res.text();
    expect(text).not.toContain("raw-secret-token");
    expect(text).not.toContain("passwordHash");
    expect(text).not.toContain("mfaSecretEnc");

    const logout = await app.fetch(
      new Request(`${h.TEST_APP_ORIGIN}/api/auth/logout`, {
        method: "POST",
        headers: { origin: h.TEST_APP_ORIGIN },
      }),
    );
    expect(logout.status).toBe(204);
    expect(h.findSetCookie(logout, "muejam.session_token")).toContain("Max-Age=0");
  });

  it("supports /api/profile/update-data and /api/profile/upload-avatar (PNG/WebP ok, SVG blocked)", async () => {
    const { app, postStatus, rawStatus, clock, securityConfig } = createHarness();
    const cookie = await h.createAccessCookieHeader(securityConfig, {
      sub: h.TEST_USER_ID,
      nowMs: clock.now(),
    });
    const updated = await app.fetch(
      jsonReq("/api/profile/update-data", { displayName: "Studio Host" }, { cookie }),
    );
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({
      profile: { id: h.TEST_USER_ID, displayName: "Studio Host" },
    });

    const png = buildValidPng(8, 8);
    const webp = buildValidVp8Webp(16, 16);
    const svgB64 = h.toBase64(utf8Encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"));
    const uploadUrl = (dataUrl: string) =>
      postStatus("/api/profile/upload-avatar", { dataUrl }, { cookie });

    expect(await rawStatus("/api/profile/upload-avatar", "image/png", png, cookie)).toBe(200);
    expect(await rawStatus("/api/profile/upload-avatar", "image/webp", webp, cookie)).toBe(200);
    expect(await uploadUrl(`data:image/png;base64,${h.toBase64(png)}`)).toBe(200);
    expect(await uploadUrl(`data:image/webp;base64,${h.toBase64(webp)}`)).toBe(200);
    expect(
      await rawStatus("/api/profile/upload-avatar", "image/svg+xml", "<svg></svg>", cookie),
    ).toBe(415);
    expect(await uploadUrl(`data:image/svg+xml;base64,${svgB64}`)).toBe(415);
    expect(await uploadUrl(`data:image/png;base64,${svgB64}`)).toBe(400);
  });
});
