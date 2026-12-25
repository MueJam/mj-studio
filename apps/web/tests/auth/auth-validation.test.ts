import { describe, expect, it } from "vitest";
import {
  buildLocaleCallbackUrl,
  PASSWORD_MIN_LENGTH,
  parseRetryAfterSeconds,
  resolveSafeAuthNext,
  validateForgotPassword,
  validateResetPassword,
  validateSignIn,
  validateSignUp,
  validateSixDigitCode,
} from "../../src/modules/auth/auth-validation";

describe("T-062 auth validation and safe redirect guards", () => {
  it("allows valid same-origin non-auth next paths and rejects open redirects and auth loops", () => {
    expect(resolveSafeAuthNext("/en/projects", "en")).toBe("/en/projects");
    expect(resolveSafeAuthNext("/ar/projects?tab=recent", "ar")).toBe("/ar/projects?tab=recent");
    expect(resolveSafeAuthNext("/en/studio/project-123", "en")).toBe("/en/studio/project-123");

    const blocked = [
      undefined,
      "",
      "https://evil.example/steal",
      "//evil.example",
      "/\\evil.example",
      "/%2f%2fevil.example",
      "/%5cevil",
      "/en/projects%00",
      "javascript:alert(1)",
      "/en/sign-in",
      "/en/sign-in?next=/en/projects",
      "/ar/sign-in",
      "/en/login",
      "/ar/login?next=/ar/projects",
      "/en/sign-up",
      "/ar/sign-up",
      "/en/forgot-password",
      "/en/auth",
      "/en/auth/verify-email",
      "/en//sign-in",
      "/ar//login",
      "/ar/auth/reset-password?token=abc",
      "/sign-in",
      "/login",
      "/auth/verify-email",
    ];
    for (const raw of blocked) {
      expect(resolveSafeAuthNext(raw, "en"), String(raw)).toBe("/en/projects");
      expect(resolveSafeAuthNext(raw, "ar"), String(raw)).toBe("/ar/projects");
    }
  });

  it("builds locale-scoped relative callback URLs only", () => {
    expect(buildLocaleCallbackUrl("en", "/auth/verify-email")).toBe("/en/auth/verify-email");
    expect(buildLocaleCallbackUrl("ar", "/auth/reset-password")).toBe("/ar/auth/reset-password");
    expect(buildLocaleCallbackUrl("en", "https://evil.example/x")).toBe("/en/projects");
    expect(buildLocaleCallbackUrl("ar", "//evil.example/x")).toBe("/ar/projects");
  });

  it("validates sign-in fields cleanly", () => {
    expect(validateSignIn({ email: "bad", password: "" })).toEqual({
      email: "email_invalid",
      password: "password_required",
    });
    expect(validateSignIn({ email: "user@example.com", password: "x" })).toEqual({});
  });

  it("enforces the shared 10-character minimum, 128 max, and confirmation match on sign-up", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(10);
    expect(
      validateSignUp({
        name: "Youssef",
        email: "user@example.com",
        password: "short",
        confirmPassword: "short",
      }),
    ).toEqual({ password: "password_too_short" });
    expect(
      validateSignUp({
        name: "Youssef",
        email: "user@example.com",
        password: "a".repeat(129),
        confirmPassword: "a".repeat(129),
      }),
    ).toEqual({ password: "password_too_long" });
    expect(
      validateSignUp({
        name: "Youssef",
        email: "user@example.com",
        password: "long-enough-password",
        confirmPassword: "different-password",
      }),
    ).toEqual({ confirmPassword: "password_mismatch" });
    expect(
      validateSignUp({
        name: "",
        email: "user@example.com",
        password: "long-enough-password",
        confirmPassword: "long-enough-password",
      }),
    ).toEqual({});
  });

  it("validates forgot-password and reset-password for both Better Auth token and OTP complexity rules", () => {
    expect(validateForgotPassword({ email: "not-an-email" })).toEqual({ email: "email_invalid" });
    expect(validateForgotPassword({ email: "creator@example.com" })).toEqual({});

    expect(
      validateResetPassword({
        mode: "token",
        password: "all-lowercase-password",
        confirmPassword: "all-lowercase-password",
      }),
    ).toEqual({});
    expect(
      validateResetPassword({
        mode: "otp",
        password: "all-lowercase-password",
        confirmPassword: "all-lowercase-password",
      }),
    ).toEqual({ password: "password_complexity" });
    expect(
      validateResetPassword({
        mode: "otp",
        password: "ValidPassword9",
        confirmPassword: "ValidPassword9",
      }),
    ).toEqual({});
  });

  it("validates 6-digit OTP and MFA codes", () => {
    expect(validateSixDigitCode("12345")).toBe("code_invalid");
    expect(validateSixDigitCode("12a456")).toBe("code_invalid");
    expect(validateSixDigitCode("004219")).toBeNull();
  });

  it("parses Retry-After as integer seconds or HTTP-date", () => {
    const nowMs = Date.UTC(2026, 11, 25, 18, 0, 0);
    expect(parseRetryAfterSeconds("45", nowMs)).toBe(45);
    expect(parseRetryAfterSeconds("0", nowMs)).toBe(1);
    const future = new Date(nowMs + 90_000).toUTCString();
    expect(parseRetryAfterSeconds(future, nowMs)).toBe(90);
    const past = new Date(nowMs - 5_000).toUTCString();
    expect(parseRetryAfterSeconds(past, nowMs)).toBeNull();
    expect(parseRetryAfterSeconds("invalid", nowMs)).toBeNull();
    expect(parseRetryAfterSeconds(null, nowMs)).toBeNull();
  });
});
