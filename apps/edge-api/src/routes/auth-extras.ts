import type { Context, Hono } from "hono";
import { z } from "zod";
import { sha256Hex, timingSafeEqualBytes, utf8Decode, utf8Encode } from "../auth/crypto";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";

export const AUTH_EXTRAS_PUBLIC_ROUTES = [
  { method: "POST", path: "/api/auth/send-otp", kind: "auth" },
  { method: "POST", path: "/api/auth/verify-otp", kind: "auth" },
  { method: "POST", path: "/api/auth/reset-password", kind: "auth" },
] as const;

export const MAX_OTP_ATTEMPTS = 5;
export const MAX_OTP_SENDS_PER_WINDOW = 3;
export const OTP_RATE_WINDOW_MS = 5 * 60_000;
export const OTP_TTL_MS = 15 * 60_000;

/** Shared Muejam Studio password rule: min 10 chars, upper + lower + digit. */
export const PASSWORD_COMPLEXITY_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{10,128}$/;

const otpPurposeSchema = z.enum(["verify_email", "reset_password", "login"]);

const sendOtpSchema = z
  .object({
    email: z.string().trim().email().max(254),
    purpose: otpPurposeSchema.default("verify_email"),
  })
  .strict();

const verifyOtpFlatSchema = z
  .object({
    email: z.string().trim().email().max(254),
    purpose: otpPurposeSchema.default("verify_email"),
    code: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
    otp: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
  })
  .strict();

const verifyOtpSchema = z.union([
  verifyOtpFlatSchema,
  z.object({ input: verifyOtpFlatSchema }).strict(),
]);

const resetByTokenSchema = z
  .object({
    token: z.string().min(16).max(256),
    newPassword: z.string().regex(PASSWORD_COMPLEXITY_RE),
  })
  .strict();

const resetByOtpSchema = z
  .object({
    email: z.string().trim().email().max(254),
    otp: z.string().regex(/^\d{6}$/),
    newPassword: z.string().regex(PASSWORD_COMPLEXITY_RE),
  })
  .strict();

const resetPasswordSchema = z.union([resetByTokenSchema, resetByOtpSchema]);

export interface UserMeDto {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  readonly mfaEnabled: boolean;
}

export interface OtpRecord {
  readonly id: string;
  readonly codeHash: string;
  readonly attempts: number;
  readonly expiresAtMs: number;
  readonly consumed: boolean;
}

export interface IEmailAdapter {
  sendOtp(to: string, code: string, purpose: string): Promise<void>;
}

export interface IAuthExtrasStore {
  getMe(userId: string): Promise<UserMeDto | null>;
  saveOtp(
    emailLower: string,
    purpose: string,
    codeHash: string,
    expiresAtMs: number,
  ): Promise<void>;
  getLatestOtp(emailLower: string, purpose: string): Promise<OtpRecord | null>;
  incrementOtpAttempts(id: string): Promise<void>;
  consumeOtp(id: string): Promise<void>;
  consumeOtpAtomic?(id: string): Promise<boolean>;
  consumeResetTokenAndUpdatePassword(
    tokenHash: string,
    newPassword: string,
    nowMs: number,
  ): Promise<boolean>;
  countRecentOtpSends?(emailLower: string, sinceMs: number): Promise<number>;
  userExistsByEmail?(emailLower: string): Promise<boolean>;
  markEmailVerified?(emailLower: string): Promise<void>;
  resetPasswordByEmail?(emailLower: string, newPassword: string): Promise<boolean>;
}

export interface AuthExtrasDeps {
  readonly store: IAuthExtrasStore;
  readonly email: IEmailAdapter;
  readonly nowFn?: () => number;
  readonly otpGenerator?: () => string;
}

function generateSixDigitOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String((arr[0] ?? 0) % 1_000_000).padStart(6, "0");
}

function readJsonStrict<T>(c: Context<EdgeEnv>, schema: z.ZodType<T>): T | Response {
  if (!isJsonContentType(c.req.header("content-type"))) {
    return jsonError(415, "unsupported_media_type", "Expected application/json body.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(utf8Decode(getValidatedBodyBytes(c)));
  } catch {
    return jsonError(400, "invalid_json", "Request body is not valid JSON.");
  }
  const parsed = schema.safeParse(raw);
  return parsed.success
    ? parsed.data
    : jsonError(400, "invalid_request", "Request body is invalid.");
}

async function verifyAndConsumeOtp(
  deps: AuthExtrasDeps,
  emailLower: string,
  purpose: string,
  submittedCode: string,
): Promise<Response | null> {
  const record = await deps.store.getLatestOtp(emailLower, purpose);
  const nowMs = (deps.nowFn ?? Date.now)();
  if (record === null || record.consumed || record.expiresAtMs <= nowMs) {
    return jsonError(400, "invalid_otp", "OTP code is invalid or expired.");
  }
  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    return jsonError(429, "otp_locked", "Too many failed OTP attempts.");
  }
  const actualHash = await sha256Hex(utf8Encode(submittedCode));
  const matches = timingSafeEqualBytes(utf8Encode(actualHash), utf8Encode(record.codeHash));
  if (!matches) {
    await deps.store.incrementOtpAttempts(record.id);
    return jsonError(400, "invalid_otp", "OTP code is invalid or expired.");
  }
  if (deps.store.consumeOtpAtomic !== undefined) {
    const ok = await deps.store.consumeOtpAtomic(record.id);
    if (!ok) return jsonError(400, "invalid_otp", "OTP code is invalid or expired.");
    return null;
  }
  await deps.store.consumeOtp(record.id);
  return null;
}

async function handleSendOtp(c: Context<EdgeEnv>, deps: AuthExtrasDeps): Promise<Response> {
  const body = readJsonStrict(c, sendOtpSchema);
  if (body instanceof Response) return body;
  const emailLower = body.email.toLowerCase();
  const purpose = body.purpose ?? "verify_email";
  const nowMs = (deps.nowFn ?? Date.now)();
  if (deps.store.countRecentOtpSends !== undefined) {
    const recent = await deps.store.countRecentOtpSends(emailLower, nowMs - OTP_RATE_WINDOW_MS);
    if (recent >= MAX_OTP_SENDS_PER_WINDOW) {
      return jsonError(429, "otp_rate_limited", "Too many verification codes requested.");
    }
  }
  if (deps.store.userExistsByEmail !== undefined) {
    const exists = await deps.store.userExistsByEmail(emailLower);
    // Anti-enumeration: return identical 200 payload whether account exists or not.
    if (!exists) return jsonResponse(200, { sent: true });
  }
  const code = (deps.otpGenerator ?? generateSixDigitOtp)();
  const codeHash = await sha256Hex(utf8Encode(code));
  await deps.store.saveOtp(emailLower, purpose, codeHash, nowMs + OTP_TTL_MS);
  await deps.email.sendOtp(emailLower, code, purpose);
  return jsonResponse(200, { sent: true });
}

async function handleVerifyOtp(c: Context<EdgeEnv>, deps: AuthExtrasDeps): Promise<Response> {
  const parsed = readJsonStrict(c, verifyOtpSchema);
  if (parsed instanceof Response) return parsed;
  const body = "input" in parsed ? parsed.input : parsed;
  const purpose = body.purpose ?? "verify_email";
  const submittedCode = body.code ?? body.otp;
  if (submittedCode === undefined) {
    return jsonError(400, "invalid_request", "A 6-digit OTP code is required.");
  }
  const emailLower = body.email.toLowerCase();
  const err = await verifyAndConsumeOtp(deps, emailLower, purpose, submittedCode);
  if (err !== null) return err;
  if (purpose === "verify_email") {
    await deps.store.markEmailVerified?.(emailLower);
  }
  return jsonResponse(200, { verified: true, success: true });
}

async function handleResetPassword(c: Context<EdgeEnv>, deps: AuthExtrasDeps): Promise<Response> {
  const body = readJsonStrict(c, resetPasswordSchema);
  if (body instanceof Response) return body;
  if ("otp" in body) {
    const emailLower = body.email.toLowerCase();
    const err = await verifyAndConsumeOtp(deps, emailLower, "reset_password", body.otp);
    if (err !== null) return err;
    const ok = (await deps.store.resetPasswordByEmail?.(emailLower, body.newPassword)) ?? false;
    if (!ok) return jsonError(400, "invalid_otp", "OTP code is invalid or expired.");
    await deps.store.markEmailVerified?.(emailLower);
    return jsonResponse(200, { reset: true, success: true });
  }
  const tokenHash = await sha256Hex(utf8Encode(body.token));
  const nowMs = (deps.nowFn ?? Date.now)();
  const ok = await deps.store.consumeResetTokenAndUpdatePassword(
    tokenHash,
    body.newPassword,
    nowMs,
  );
  if (!ok) return jsonError(400, "invalid_token", "Reset token is invalid or expired.");
  return jsonResponse(200, { reset: true, success: true });
}

/**
 * Registers OTP + `/api/auth/me` routes WITHOUT shadowing Better Auth's
 * link-based `POST /api/auth/reset-password` endpoint.
 */
export function registerAuthOtpRoutes(app: Hono<EdgeEnv>, deps: AuthExtrasDeps): void {
  app.get("/api/auth/me", async (c) => {
    const userId = getOwnerId(c);
    const me = await deps.store.getMe(userId);
    return me === null
      ? jsonError(404, "not_found", "User not found.")
      : jsonResponse(200, { user: me });
  });
  app.post("/api/auth/send-otp", (c) => handleSendOtp(c, deps));
  app.post("/api/auth/verify-otp", (c) => handleVerifyOtp(c, deps));
}

export function registerAuthExtrasRoutes(app: Hono<EdgeEnv>, deps: AuthExtrasDeps): void {
  registerAuthOtpRoutes(app, deps);
  app.post("/api/auth/reset-password", (c) => handleResetPassword(c, deps));
}
