import { describe, expect, it } from "vitest";
import {
  requestPasswordReset,
  resetPasswordWithOtp,
  resetPasswordWithToken,
  sendVerificationOtp,
  signInWithEmail,
  signUpWithEmail,
  verifyEmailOtp,
  verifyMfaCode,
} from "../../src/modules/auth/auth-api";

interface RecordedCall {
  readonly url: string;
  readonly init: RequestInit;
}

function makeFetch(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): { readonly fetchImpl: typeof fetch; readonly calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json", ...headers },
    });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

describe("T-062 auth API client envelope normalization and security headers", () => {
  it("posts same-origin Better Auth credentials with no-store cache", async () => {
    const { fetchImpl, calls } = makeFetch(200, { user: { id: "u1", email: "a@b.co" } });
    const res = await signInWithEmail("Creator@Example.com", "LongPass123", { fetchImpl });
    expect(res).toEqual({ ok: true });
    expect(calls[0]?.url).toBe("/api/auth/sign-in/email");
    expect(calls[0]?.init.credentials).toBe("same-origin");
    expect(calls[0]?.init.cache).toBe("no-store");
    const reqHeaders = new Headers(calls[0]?.init.headers);
    expect(reqHeaders.get("content-type")).toBe("application/json");
    expect(reqHeaders.get("accept")).toBe("application/json");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      email: "creator@example.com",
      password: "LongPass123",
      rememberMe: true,
    });
  });

  it("uses Better Auth sign-up endpoint with locale callbackURL", async () => {
    const { fetchImpl, calls } = makeFetch(200, { user: { id: "u1" } });
    const res = await signUpWithEmail("Youssef", "y@example.com", "LongPass123", "ar", {
      fetchImpl,
    });
    expect(res).toEqual({ ok: true });
    expect(calls[0]?.url).toBe("/api/auth/sign-up/email");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      name: "Youssef",
      email: "y@example.com",
      password: "LongPass123",
      callbackURL: "/ar/auth/verify-email",
    });
  });

  it("normalizes flat Better Auth error envelopes", async () => {
    expect(
      await signInWithEmail("a@b.co", "wrong", {
        fetchImpl: makeFetch(401, {
          code: "INVALID_EMAIL_OR_PASSWORD",
          message: "Invalid email or password",
        }).fetchImpl,
      }),
    ).toEqual({ ok: false, kind: "invalid_credentials" });

    expect(
      await signInWithEmail("a@b.co", "LongPass123", {
        fetchImpl: makeFetch(403, {
          code: "EMAIL_NOT_VERIFIED",
          message: "Email not verified",
        }).fetchImpl,
      }),
    ).toEqual({ ok: false, kind: "email_not_verified" });

    expect(
      await signUpWithEmail("A", "a@b.co", "LongPass123", "en", {
        fetchImpl: makeFetch(422, {
          code: "USER_ALREADY_EXISTS",
          message: "User already exists",
        }).fetchImpl,
      }),
    ).toEqual({ ok: false, kind: "email_exists" });

    expect(
      await resetPasswordWithToken("bad-token-12345678", "NewPassword1", {
        fetchImpl: makeFetch(400, { code: "INVALID_TOKEN", message: "Invalid token" }).fetchImpl,
      }),
    ).toEqual({ ok: false, kind: "invalid_or_expired_token" });
  });

  it("normalizes nested edge-api error envelopes for OTP, reset, and MFA", async () => {
    expect(
      await sendVerificationOtp("a@b.co", "verify_email", {
        fetchImpl: makeFetch(
          429,
          { error: { code: "otp_rate_limited", message: "Too many" } },
          { "retry-after": "60" },
        ).fetchImpl,
      }),
    ).toEqual({ ok: false, kind: "rate_limited", retryAfterSec: 60 });

    expect(
      await verifyEmailOtp("a@b.co", "123456", "verify_email", {
        fetchImpl: makeFetch(429, {
          error: { code: "otp_locked", message: "Locked" },
        }).fetchImpl,
      }),
    ).toEqual({ ok: false, kind: "otp_locked", retryAfterSec: null });

    expect(
      await verifyEmailOtp("a@b.co", "000000", "verify_email", {
        fetchImpl: makeFetch(400, {
          error: { code: "invalid_otp", message: "Invalid OTP" },
        }).fetchImpl,
      }),
    ).toEqual({ ok: false, kind: "invalid_otp" });

    expect(
      await resetPasswordWithOtp("a@b.co", "123456", "StrongPass9", {
        fetchImpl: makeFetch(400, {
          error: { code: "invalid_otp", message: "Expired" },
        }).fetchImpl,
      }),
    ).toEqual({ ok: false, kind: "invalid_otp" });

    expect(
      await verifyMfaCode("123456", {
        fetchImpl: makeFetch(401, {
          error: { code: "mfa_code_replayed", message: "Replayed" },
        }).fetchImpl,
      }),
    ).toEqual({ ok: false, kind: "mfa_replayed" });

    expect(
      await requestPasswordReset("a@b.co", "en", {
        fetchImpl: makeFetch(404, { error: { code: "not_found", message: "Unavailable" } })
          .fetchImpl,
      }),
    ).toEqual({ ok: false, kind: "unavailable" });
  });

  it("handles MFA challenge signal from sign-in and treats network throws safely", async () => {
    expect(
      await signInWithEmail("a@b.co", "LongPass123", {
        fetchImpl: makeFetch(200, { twoFactorRedirect: true }).fetchImpl,
      }),
    ).toEqual({ ok: false, kind: "mfa_required" });

    const brokenFetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
    expect(await signInWithEmail("a@b.co", "LongPass123", { fetchImpl: brokenFetch })).toEqual({
      ok: false,
      kind: "network_error",
    });
  });

  it("never falls back to returning secret tokens inside success results", async () => {
    const { fetchImpl, calls } = makeFetch(200, { status: true, token: "should-not-leak" });
    const res = await requestPasswordReset("a@b.co", "en", { fetchImpl });
    expect(res).toEqual({ ok: true });
    expect(calls[0]?.url).toBe("/api/auth/request-password-reset");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      email: "a@b.co",
      redirectTo: "/en/auth/reset-password",
    });
  });
});
