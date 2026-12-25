import type { Locale } from "../../lib/locale";
import { buildLocaleCallbackUrl, parseRetryAfterSeconds } from "./auth-validation";

export type OtpPurpose = "verify_email" | "reset_password" | "login";

export type AuthApiFailureKind =
  | "invalid_credentials"
  | "email_not_verified"
  | "email_exists"
  | "invalid_or_expired_token"
  | "invalid_otp"
  | "otp_locked"
  | "mfa_required"
  | "mfa_invalid"
  | "mfa_replayed"
  | "rate_limited"
  | "unavailable"
  | "invalid_request"
  | "network_error";

export type AuthApiResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly kind: AuthApiFailureKind;
      readonly retryAfterSec?: number | null;
    };

export interface AuthRequestOptions {
  readonly fetchImpl?: typeof fetch;
  readonly nowMs?: number;
}

interface ParsedErrorEnvelope {
  readonly code: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Parses both Better Auth flat `{ code, message }` and edge-api nested
 * `{ error: { code, message } }` error shapes without trusting arbitrary server text.
 */
async function readErrorEnvelope(response: Response): Promise<ParsedErrorEnvelope> {
  try {
    const raw: unknown = await response.json();
    if (!isRecord(raw)) return { code: "" };
    if (isRecord(raw.error) && typeof raw.error.code === "string") {
      return { code: raw.error.code.trim().toLowerCase() };
    }
    if (typeof raw.code === "string") {
      return { code: raw.code.trim().toLowerCase() };
    }
    return { code: "" };
  } catch {
    return { code: "" };
  }
}

const CODE_FAILURE_MAP: Readonly<Record<string, AuthApiFailureKind>> = {
  mfa_code_replayed: "mfa_replayed",
  invalid_mfa_code: "mfa_invalid",
  mfa_not_enrolled: "mfa_invalid",
  email_not_verified: "email_not_verified",
  user_already_exists: "email_exists",
  invalid_otp: "invalid_otp",
  invalid_token: "invalid_or_expired_token",
  token_expired: "invalid_or_expired_token",
  invalid_email_or_password: "invalid_credentials",
};

const STATUS_FAILURE_MAP: Readonly<Record<number, AuthApiFailureKind>> = {
  401: "invalid_credentials",
  403: "email_not_verified",
  409: "email_exists",
  422: "invalid_request",
  400: "invalid_request",
};

function mapCodeToFailure(
  status: number,
  code: string,
  retryAfterSec: number | null,
): AuthApiResult {
  if (status === 429) {
    return {
      ok: false,
      kind: code === "otp_locked" ? "otp_locked" : "rate_limited",
      retryAfterSec,
    };
  }
  if (status === 404 || status === 503 || code === "auth_not_configured") {
    return { ok: false, kind: "unavailable" };
  }
  const kind = CODE_FAILURE_MAP[code] ?? STATUS_FAILURE_MAP[status] ?? "network_error";
  return { ok: false, kind };
}

async function postAuthJson(
  url: string,
  body: Record<string, unknown>,
  options: AuthRequestOptions,
  inspectSuccess?: (payload: unknown) => AuthApiResult | null,
): Promise<AuthApiResult> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(body),
    });
    if (response.ok) {
      if (inspectSuccess !== undefined) {
        const payload: unknown = await response.json().catch(() => null);
        const mapped = inspectSuccess(payload);
        if (mapped !== null) return mapped;
      }
      return { ok: true };
    }
    const { code } = await readErrorEnvelope(response);
    const retryAfterSec = parseRetryAfterSeconds(
      response.headers.get("retry-after"),
      options.nowMs ?? Date.now(),
    );
    return mapCodeToFailure(response.status, code, retryAfterSec);
  } catch {
    return { ok: false, kind: "network_error" };
  }
}

export function signInWithEmail(
  email: string,
  password: string,
  options: AuthRequestOptions = {},
): Promise<AuthApiResult> {
  return postAuthJson(
    "/api/auth/sign-in/email",
    { email: email.trim().toLowerCase(), password, rememberMe: true },
    options,
    (payload) =>
      isRecord(payload) && payload.twoFactorRedirect === true
        ? { ok: false, kind: "mfa_required" }
        : null,
  );
}

export function signUpWithEmail(
  name: string,
  email: string,
  password: string,
  locale: Locale,
  options: AuthRequestOptions = {},
): Promise<AuthApiResult> {
  const trimmedName = name.trim();
  const payload: Record<string, unknown> = {
    email: email.trim().toLowerCase(),
    password,
    callbackURL: buildLocaleCallbackUrl(locale, "/auth/verify-email"),
  };
  if (trimmedName.length > 0) payload.name = trimmedName;
  return postAuthJson("/api/auth/sign-up/email", payload, options);
}

export function requestPasswordReset(
  email: string,
  locale: Locale,
  options: AuthRequestOptions = {},
): Promise<AuthApiResult> {
  return postAuthJson(
    "/api/auth/request-password-reset",
    {
      email: email.trim().toLowerCase(),
      redirectTo: buildLocaleCallbackUrl(locale, "/auth/reset-password"),
    },
    options,
  );
}

export function resetPasswordWithToken(
  token: string,
  newPassword: string,
  options: AuthRequestOptions = {},
): Promise<AuthApiResult> {
  return postAuthJson(
    "/api/auth/reset-password",
    { token: token.trim(), newPassword },
    options,
  ).then((res) =>
    !res.ok && res.kind === "invalid_request"
      ? { ok: false, kind: "invalid_or_expired_token" }
      : res,
  );
}

export function sendVerificationOtp(
  email: string,
  purpose: OtpPurpose,
  options: AuthRequestOptions = {},
): Promise<AuthApiResult> {
  return postAuthJson(
    "/api/auth/send-otp",
    { email: email.trim().toLowerCase(), purpose },
    options,
  );
}

export function verifyEmailOtp(
  email: string,
  code: string,
  purpose: OtpPurpose = "verify_email",
  options: AuthRequestOptions = {},
): Promise<AuthApiResult> {
  return postAuthJson(
    "/api/auth/verify-otp",
    { email: email.trim().toLowerCase(), code: code.trim(), purpose },
    options,
  );
}

export function resetPasswordWithOtp(
  email: string,
  otp: string,
  newPassword: string,
  options: AuthRequestOptions = {},
): Promise<AuthApiResult> {
  return postAuthJson(
    "/api/reset-password",
    { email: email.trim().toLowerCase(), otp: otp.trim(), newPassword },
    options,
  );
}

export function verifyMfaCode(
  code: string,
  options: AuthRequestOptions = {},
): Promise<AuthApiResult> {
  return postAuthJson("/api/auth/mfa/verify", { code: code.trim() }, options);
}
