import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { utf8Encode } from "../../src/auth/crypto";
import { createUnifiedEmailSender } from "../../src/auth/email-sender";
import type { EdgeEnv } from "../../src/middleware/types";
import {
  type IAuthExtrasStore,
  MAX_OTP_ATTEMPTS,
  MAX_OTP_SENDS_PER_WINDOW,
  OTP_TTL_MS,
  registerAuthExtrasRoutes,
} from "../../src/routes/auth-extras";

interface StoredOtpRow {
  id: string;
  codeHash: string;
  attempts: number;
  expiresAtMs: number;
  consumed: boolean;
  emailLower: string;
  purpose: string;
  createdAtMs: number;
}

function createMemoryAuthStore(nowRef: { ms: number }) {
  const otps: StoredOtpRow[] = [];
  const verifiedEmails = new Set<string>();
  const existingEmails = new Set<string>(["creator@muejam.com"]);
  const updatedPasswords = new Map<string, string>();

  const store: IAuthExtrasStore = {
    async getMe() {
      return null;
    },
    async countRecentOtpSends(emailLower, sinceMs) {
      return otps.filter((r) => r.emailLower === emailLower && r.createdAtMs > sinceMs).length;
    },
    async userExistsByEmail(emailLower) {
      return existingEmails.has(emailLower);
    },
    async saveOtp(emailLower, purpose, codeHash, expiresAtMs) {
      otps.push({
        id: `otp-${otps.length + 1}`,
        emailLower,
        purpose,
        codeHash,
        attempts: 0,
        expiresAtMs,
        consumed: false,
        createdAtMs: nowRef.ms,
      });
    },
    async getLatestOtp(emailLower, purpose) {
      const match = [...otps]
        .reverse()
        .find((r) => r.emailLower === emailLower && r.purpose === purpose);
      return match ?? null;
    },
    async incrementOtpAttempts(id) {
      const row = otps.find((r) => r.id === id);
      if (row !== undefined) row.attempts += 1;
    },
    async consumeOtp(id) {
      const row = otps.find((r) => r.id === id && !r.consumed);
      if (row !== undefined) row.consumed = true;
    },
    async consumeOtpAtomic(id) {
      const row = otps.find((r) => r.id === id && !r.consumed);
      if (row === undefined) return false;
      row.consumed = true;
      return true;
    },
    async markEmailVerified(emailLower) {
      verifiedEmails.add(emailLower);
    },
    async resetPasswordByEmail(emailLower, newPassword) {
      if (!existingEmails.has(emailLower)) return false;
      updatedPasswords.set(emailLower, newPassword);
      return true;
    },
    async consumeResetTokenAndUpdatePassword() {
      return false;
    },
  };

  return { store, otps, verifiedEmails, updatedPasswords };
}

function makeTestApp(store: IAuthExtrasStore, nowRef: { ms: number }, code = "482913") {
  const sendOtp = vi.fn(async () => undefined);
  const app = new Hono<EdgeEnv>();
  app.use("*", async (c, next) => {
    const raw = await c.req.raw.arrayBuffer();
    c.set("validatedJsonBytes", new Uint8Array(raw));
    await next();
  });
  registerAuthExtrasRoutes(app, {
    store,
    email: { sendOtp },
    nowFn: () => nowRef.ms,
    otpGenerator: () => code,
  });
  return { app, sendOtp };
}

async function postJson(app: Hono<EdgeEnv>, path: string, payload: unknown): Promise<Response> {
  return app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

describe("auth OTP parity (hash, rate-limit, anti-enum, reset)", () => {
  it("stores SHA-256 hash instead of plaintext, enforces anti-enumeration and send rate limit", async () => {
    const nowRef = { ms: 1_700_000_000_000 };
    const { store, otps } = createMemoryAuthStore(nowRef);
    const { app, sendOtp } = makeTestApp(store, nowRef, "123456");

    // Non-existent email returns identical 200 without sending email.
    const ghostRes = await postJson(app, "/api/auth/send-otp", {
      email: "missing@muejam.com",
      purpose: "verify_email",
    });
    expect(ghostRes.status).toBe(200);
    expect(await ghostRes.json()).toEqual({ sent: true });
    expect(sendOtp).not.toHaveBeenCalled();

    // Existing email gets hashed OTP saved with 15-min TTL.
    for (let i = 0; i < MAX_OTP_SENDS_PER_WINDOW; i += 1) {
      const res = await postJson(app, "/api/auth/send-otp", {
        email: "CREATOR@Muejam.com",
        purpose: "verify_email",
      });
      expect(res.status).toBe(200);
    }
    expect(sendOtp).toHaveBeenCalledTimes(MAX_OTP_SENDS_PER_WINDOW);
    expect(otps[0]?.codeHash).not.toBe("123456");
    expect(otps[0]?.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(otps[0]?.expiresAtMs).toBe(nowRef.ms + OTP_TTL_MS);

    // Next send within 5 min window returns 429.
    const limited = await postJson(app, "/api/auth/send-otp", {
      email: "creator@muejam.com",
      purpose: "verify_email",
    });
    expect(limited.status).toBe(429);
  });

  it("supports legacy { input: { email, otp } }, marks email verified, prevents replay, locks after 5 tries", async () => {
    const nowRef = { ms: 1_700_000_000_000 };
    const { store, verifiedEmails } = createMemoryAuthStore(nowRef);
    const { app } = makeTestApp(store, nowRef, "654321");

    await postJson(app, "/api/auth/send-otp", { email: "creator@muejam.com" });

    for (let i = 0; i < MAX_OTP_ATTEMPTS; i += 1) {
      const bad = await postJson(app, "/api/auth/verify-otp", {
        email: "creator@muejam.com",
        otp: "000000",
      });
      expect(bad.status).toBe(400);
    }
    const locked = await postJson(app, "/api/auth/verify-otp", {
      email: "creator@muejam.com",
      otp: "654321",
    });
    expect(locked.status).toBe(429);

    // Advance past rate-limit window, issue fresh OTP, verify with legacy nested payload.
    nowRef.ms += 6 * 60_000;
    await postJson(app, "/api/auth/send-otp", { email: "creator@muejam.com" });
    const ok = await postJson(app, "/api/auth/verify-otp", {
      input: { email: "creator@muejam.com", otp: "654321" },
    });
    expect(ok.status).toBe(200);
    expect(verifiedEmails.has("creator@muejam.com")).toBe(true);

    // Replay must fail closed.
    const replay = await postJson(app, "/api/auth/verify-otp", {
      email: "creator@muejam.com",
      code: "654321",
    });
    expect(replay.status).toBe(400);
  });

  it("resets password via 6-digit OTP and enforces 10+ upper/lower/digit password rule", async () => {
    const nowRef = { ms: 1_700_000_000_000 };
    const { store, updatedPasswords, verifiedEmails } = createMemoryAuthStore(nowRef);
    const { app } = makeTestApp(store, nowRef, "901234");

    await postJson(app, "/api/auth/send-otp", {
      email: "creator@muejam.com",
      purpose: "reset_password",
    });

    const weak = await postJson(app, "/api/auth/reset-password", {
      email: "creator@muejam.com",
      otp: "901234",
      newPassword: "weakpassword",
    });
    expect(weak.status).toBe(400);
    expect(updatedPasswords.size).toBe(0);

    const strong = await postJson(app, "/api/auth/reset-password", {
      email: "creator@muejam.com",
      otp: "901234",
      newPassword: "StrongPassword123",
    });
    expect(strong.status).toBe(200);
    expect(updatedPasswords.get("creator@muejam.com")).toBe("StrongPassword123");
    expect(verifiedEmails.has("creator@muejam.com")).toBe(true);
  });

  it("unified email sender falls back in dev and fails closed in production when unconfigured", () => {
    expect(() => createUnifiedEmailSender({ NODE_ENV: "production" })).toThrow();
    const dev = createUnifiedEmailSender({ NODE_ENV: "development" });
    expect(typeof dev.send).toBe("function");
    expect(utf8Encode("ok").byteLength).toBe(2);
  });
});
