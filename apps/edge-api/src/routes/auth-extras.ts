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

const sendOtpSchema = z
  .object({
    email: z.string().trim().email().max(254),
    purpose: z.enum(["verify_email", "reset_password", "login"]),
  })
  .strict();

const verifyOtpSchema = z
  .object({
    email: z.string().trim().email().max(254),
    purpose: z.enum(["verify_email", "reset_password", "login"]),
    code: z.string().regex(/^\d{6}$/),
  })
  .strict();

const resetPasswordSchema = z
  .object({
    token: z.string().min(16).max(256),
    newPassword: z.string().min(10).max(256),
  })
  .strict();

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
  consumeResetTokenAndUpdatePassword(
    tokenHash: string,
    newPassword: string,
    nowMs: number,
  ): Promise<boolean>;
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

async function handleSendOtp(c: Context<EdgeEnv>, deps: AuthExtrasDeps): Promise<Response> {
  const body = readJsonStrict(c, sendOtpSchema);
  if (body instanceof Response) return body;
  const emailLower = body.email.toLowerCase();
  const code = (deps.otpGenerator ?? generateSixDigitOtp)();
  const codeHash = await sha256Hex(utf8Encode(code));
  const nowMs = (deps.nowFn ?? Date.now)();
  await deps.store.saveOtp(emailLower, body.purpose, codeHash, nowMs + 10 * 60_000);
  await deps.email.sendOtp(emailLower, code, body.purpose);
  return jsonResponse(200, { sent: true });
}

async function handleVerifyOtp(c: Context<EdgeEnv>, deps: AuthExtrasDeps): Promise<Response> {
  const body = readJsonStrict(c, verifyOtpSchema);
  if (body instanceof Response) return body;
  const emailLower = body.email.toLowerCase();
  const record = await deps.store.getLatestOtp(emailLower, body.purpose);
  const nowMs = (deps.nowFn ?? Date.now)();
  if (record === null || record.consumed || record.expiresAtMs <= nowMs) {
    return jsonError(400, "invalid_otp", "OTP code is invalid or expired.");
  }
  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    return jsonError(429, "otp_locked", "Too many failed OTP attempts.");
  }
  const actualHash = await sha256Hex(utf8Encode(body.code));
  const matches = timingSafeEqualBytes(utf8Encode(actualHash), utf8Encode(record.codeHash));
  if (!matches) {
    await deps.store.incrementOtpAttempts(record.id);
    return jsonError(400, "invalid_otp", "OTP code is invalid or expired.");
  }
  await deps.store.consumeOtp(record.id);
  return jsonResponse(200, { verified: true });
}

async function handleResetPassword(c: Context<EdgeEnv>, deps: AuthExtrasDeps): Promise<Response> {
  const body = readJsonStrict(c, resetPasswordSchema);
  if (body instanceof Response) return body;
  const tokenHash = await sha256Hex(utf8Encode(body.token));
  const nowMs = (deps.nowFn ?? Date.now)();
  const ok = await deps.store.consumeResetTokenAndUpdatePassword(
    tokenHash,
    body.newPassword,
    nowMs,
  );
  if (!ok) return jsonError(400, "invalid_token", "Reset token is invalid or expired.");
  return jsonResponse(200, { reset: true });
}

export function registerAuthExtrasRoutes(app: Hono<EdgeEnv>, deps: AuthExtrasDeps): void {
  app.get("/api/auth/me", async (c) => {
    const userId = getOwnerId(c);
    const me = await deps.store.getMe(userId);
    return me === null
      ? jsonError(404, "not_found", "User not found.")
      : jsonResponse(200, { user: me });
  });
  app.post("/api/auth/send-otp", (c) => handleSendOtp(c, deps));
  app.post("/api/auth/verify-otp", (c) => handleVerifyOtp(c, deps));
  app.post("/api/auth/reset-password", (c) => handleResetPassword(c, deps));
}
