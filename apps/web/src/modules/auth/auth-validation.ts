import { safeNextPath } from "../../lib/http";
import { type Locale, localizePath } from "../../lib/locale";

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
export const SIX_DIGIT_CODE_RE = /^\d{6}$/;
export const OTP_PASSWORD_COMPLEXITY_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{10,128}$/;

const EMAIL_BASIC_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const AUTH_FIRST_SEGMENTS = new Set(["sign-in", "sign-up", "login", "forgot-password", "auth"]);

export type AuthValidationErrorKey =
  | "email_invalid"
  | "password_required"
  | "password_too_short"
  | "password_too_long"
  | "password_complexity"
  | "password_mismatch"
  | "code_invalid";

export interface SignInErrors {
  readonly email?: "email_invalid";
  readonly password?: "password_required";
}

export interface SignUpErrors {
  readonly email?: "email_invalid";
  readonly password?: "password_too_short" | "password_too_long";
  readonly confirmPassword?: "password_mismatch";
}

export interface ResetPasswordErrors {
  readonly password?: "password_too_short" | "password_too_long" | "password_complexity";
  readonly confirmPassword?: "password_mismatch";
}

function isAuthGroupPath(path: string): boolean {
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return true;
  }
  const base = decoded.split(/[?#]/, 1)[0] ?? "";
  const normalized = base.replace(/\/+$/, "") || "/";
  const parts = normalized.split("/").filter(Boolean);
  const first = (parts[0] ?? "").toLowerCase();
  const candidate = first === "ar" || first === "en" ? (parts[1] ?? "").toLowerCase() : first;
  return AUTH_FIRST_SEGMENTS.has(candidate);
}

/**
 * Validates same-origin post-auth redirect targets and rejects auth-group routes
 * so signed-in users can never enter an infinite sign-in redirect loop.
 */
export function resolveSafeAuthNext(rawNext: string | null | undefined, locale: Locale): string {
  const fallback = `/${locale}/projects`;
  const safe = safeNextPath(rawNext, fallback);
  if (isAuthGroupPath(safe)) return fallback;
  return safe;
}

/** Builds a safe relative, locale-prefixed callback/redirect path for Better Auth flows. */
export function buildLocaleCallbackUrl(locale: Locale, relativePath: string): string {
  const fallback = `/${locale}/projects`;
  if (
    !relativePath.startsWith("/") ||
    relativePath.startsWith("//") ||
    relativePath.includes("\\")
  ) {
    return fallback;
  }
  return safeNextPath(localizePath(locale, relativePath), fallback);
}

/** Builds the query string preserving a validated `next` path for links inside `(auth)`. */
export function buildAuthQuery(nextPath: string | undefined, locale: Locale): string {
  const safe = resolveSafeAuthNext(nextPath, locale);
  if (safe === `/${locale}/projects` && (nextPath === undefined || nextPath.trim() === "")) {
    return "";
  }
  return `?next=${encodeURIComponent(safe)}`;
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  return trimmed.length > 0 && trimmed.length <= 254 && EMAIL_BASIC_RE.test(trimmed);
}

export function validateSignIn(input: {
  readonly email: string;
  readonly password: string;
}): SignInErrors {
  const errors: { email?: "email_invalid"; password?: "password_required" } = {};
  if (!isValidEmail(input.email)) errors.email = "email_invalid";
  if (input.password.length === 0) errors.password = "password_required";
  return errors;
}

function validateNewPassword(
  password: string,
  requireComplexity: boolean,
): "password_too_short" | "password_too_long" | "password_complexity" | null {
  if (password.length < PASSWORD_MIN_LENGTH) return "password_too_short";
  if (password.length > PASSWORD_MAX_LENGTH) return "password_too_long";
  if (requireComplexity && !OTP_PASSWORD_COMPLEXITY_RE.test(password)) {
    return "password_complexity";
  }
  return null;
}

export function validateSignUp(input: {
  readonly name: string;
  readonly email: string;
  readonly password: string;
  readonly confirmPassword: string;
}): SignUpErrors {
  const errors: {
    email?: "email_invalid";
    password?: "password_too_short" | "password_too_long";
    confirmPassword?: "password_mismatch";
  } = {};
  if (!isValidEmail(input.email)) errors.email = "email_invalid";
  const passwordErr = validateNewPassword(input.password, false);
  if (passwordErr === "password_too_short" || passwordErr === "password_too_long") {
    errors.password = passwordErr;
  }
  if (input.confirmPassword !== input.password) {
    errors.confirmPassword = "password_mismatch";
  }
  return errors;
}

export function validateForgotPassword(input: { readonly email: string }): {
  readonly email?: "email_invalid";
} {
  return isValidEmail(input.email) ? {} : { email: "email_invalid" };
}

export function validateResetPassword(input: {
  readonly mode: "token" | "otp";
  readonly password: string;
  readonly confirmPassword: string;
}): ResetPasswordErrors {
  const errors: {
    password?: "password_too_short" | "password_too_long" | "password_complexity";
    confirmPassword?: "password_mismatch";
  } = {};
  const passwordErr = validateNewPassword(input.password, input.mode === "otp");
  if (passwordErr !== null) errors.password = passwordErr;
  if (input.confirmPassword !== input.password) errors.confirmPassword = "password_mismatch";
  return errors;
}

export function validateSixDigitCode(code: string): "code_invalid" | null {
  return SIX_DIGIT_CODE_RE.test(code.trim()) ? null : "code_invalid";
}

/** Parses an HTTP `Retry-After` header as integer seconds or HTTP-date. */
export function parseRetryAfterSeconds(
  rawHeader: string | null | undefined,
  nowMs = Date.now(),
): number | null {
  if (typeof rawHeader !== "string") return null;
  const trimmed = rawHeader.trim();
  if (trimmed.length === 0) return null;
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) ? Math.max(1, seconds) : null;
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isFinite(dateMs)) return null;
  const diffSec = Math.ceil((dateMs - nowMs) / 1_000);
  return diffSec > 0 ? diffSec : null;
}

export function hasErrors(errors: Record<string, string | undefined>): boolean {
  return Object.values(errors).some((value) => value !== undefined);
}
