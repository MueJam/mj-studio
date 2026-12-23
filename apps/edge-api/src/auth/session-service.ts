import { issueAccessToken, isUuid } from "./access-token";
import type { EdgeSecurityConfig } from "./config";
import {
  decodeBase64UrlStrict,
  encodeBase64Url,
  randomBytes,
  randomUuid,
  sha256Hex,
} from "./crypto";

const REFRESH_SECRET_BYTES = 32;
const REFRESH_TOKEN_PATTERN =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/i;

export interface SessionCreateInput {
  readonly id: string;
  readonly userId: string;
  readonly refreshTokenHash: string;
  readonly expiresAtMs: number;
  readonly userAgent?: string | null;
}

export interface SessionRecord {
  readonly id: string;
  readonly userId: string;
  readonly refreshTokenHash: string;
  readonly expiresAtMs: number;
  readonly revokedAtMs: number | null;
  readonly userAgent: string | null;
}

export interface SessionRotateInput {
  readonly sessionId: string;
  readonly expectedRefreshTokenHash: string;
  readonly nextRefreshTokenHash: string;
  readonly nowMs: number;
  readonly nextExpiresAtMs: number;
}

export type SessionRotateResult =
  | { readonly status: "rotated"; readonly userId: string }
  | { readonly status: "reuse_detected" }
  | { readonly status: "invalid" };

export interface ISessionRepository {
  create(input: SessionCreateInput): Promise<void>;
  findById(sessionId: string): Promise<SessionRecord | null>;
  rotate(input: SessionRotateInput): Promise<SessionRotateResult>;
  revoke(sessionId: string, nowMs: number): Promise<void>;
  revokeByToken(
    sessionId: string,
    expectedRefreshTokenHash: string,
    nowMs: number,
  ): Promise<boolean>;
}

export interface SessionTokens {
  readonly sessionId: string;
  readonly userId: string;
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly accessExpiresAtMs: number;
  readonly refreshExpiresAtMs: number;
}

export type RotateRefreshResult =
  | { readonly ok: true; readonly tokens: SessionTokens }
  | { readonly ok: false; readonly reason: "invalid" | "reuse_detected" };

export interface SessionServiceOptions {
  readonly repository: ISessionRepository;
  readonly config: EdgeSecurityConfig;
  readonly nowFn?: () => number;
  readonly secretBytesFn?: () => Uint8Array;
  readonly uuidFn?: () => string;
}

export interface ParsedRefreshToken {
  readonly sessionId: string;
  readonly secret: string;
}

export class SessionService {
  private readonly repository: ISessionRepository;
  private readonly config: EdgeSecurityConfig;
  private readonly nowFn: () => number;
  private readonly secretBytesFn: () => Uint8Array;
  private readonly uuidFn: () => string;

  constructor(options: SessionServiceOptions) {
    this.repository = options.repository;
    this.config = options.config;
    this.nowFn = options.nowFn ?? Date.now;
    this.secretBytesFn = options.secretBytesFn ?? (() => randomBytes(REFRESH_SECRET_BYTES));
    this.uuidFn = options.uuidFn ?? randomUuid;
  }

  async issueSession(input: { userId: string; userAgent?: string | null }): Promise<SessionTokens> {
    if (!isUuid(input.userId)) throw new Error("Session user id must be a UUID.");
    const nowMs = this.nowFn();
    const sessionId = this.uuidFn().toLowerCase();
    if (!isUuid(sessionId)) throw new Error("Generated session id is not a UUID.");
    const refreshToken = this.buildRefreshToken(sessionId, this.secretBytesFn());
    const refreshExpiresAtMs = nowMs + this.config.refreshTtlMs;
    await this.repository.create({
      id: sessionId,
      userId: input.userId,
      refreshTokenHash: await sha256Hex(refreshToken),
      expiresAtMs: refreshExpiresAtMs,
      userAgent: input.userAgent ?? null,
    });
    return this.buildTokens(input.userId, sessionId, refreshToken, nowMs, refreshExpiresAtMs);
  }

  async rotateRefreshToken(refreshToken: string | null | undefined): Promise<RotateRefreshResult> {
    const parsed = parseRefreshToken(refreshToken);
    if (parsed === null) return { ok: false, reason: "invalid" };
    const canonicalToken = formatCanonicalRefreshToken(parsed.sessionId, parsed.secret);
    const nowMs = this.nowFn();
    const nextRefreshToken = this.buildRefreshToken(parsed.sessionId, this.secretBytesFn());
    const nextRefreshExpiresAtMs = nowMs + this.config.refreshTtlMs;
    const result = await this.repository.rotate({
      sessionId: parsed.sessionId,
      expectedRefreshTokenHash: await sha256Hex(canonicalToken),
      nextRefreshTokenHash: await sha256Hex(nextRefreshToken),
      nowMs,
      nextExpiresAtMs: nextRefreshExpiresAtMs,
    });
    if (result.status === "reuse_detected") {
      await this.repository.revoke(parsed.sessionId, nowMs);
      return { ok: false, reason: "reuse_detected" };
    }
    if (result.status !== "rotated") return { ok: false, reason: "invalid" };
    const tokens = await this.buildTokens(
      result.userId,
      parsed.sessionId,
      nextRefreshToken,
      nowMs,
      nextRefreshExpiresAtMs,
    );
    return { ok: true, tokens };
  }

  async revokeByRefreshToken(refreshToken: string | null | undefined): Promise<void> {
    const parsed = parseRefreshToken(refreshToken);
    if (parsed === null) return;
    const canonicalToken = formatCanonicalRefreshToken(parsed.sessionId, parsed.secret);
    await this.repository.revokeByToken(
      parsed.sessionId,
      await sha256Hex(canonicalToken),
      this.nowFn(),
    );
  }

  private buildRefreshToken(sessionId: string, secretBytes: Uint8Array): string {
    if (secretBytes.length !== REFRESH_SECRET_BYTES) {
      throw new Error("Refresh token secret must be exactly 32 bytes.");
    }
    return formatCanonicalRefreshToken(sessionId.toLowerCase(), encodeBase64Url(secretBytes));
  }

  private async buildTokens(
    userId: string,
    sessionId: string,
    refreshToken: string,
    nowMs: number,
    refreshExpiresAtMs: number,
  ): Promise<SessionTokens> {
    const accessToken = await issueAccessToken({
      sub: userId,
      sid: sessionId,
      signingKey: this.config.sessionSigningKey,
      nowMs,
      ttlSec: this.config.accessTtlSec,
    });
    const accessExpiresAtMs = (Math.floor(nowMs / 1_000) + this.config.accessTtlSec) * 1_000;
    return {
      sessionId,
      userId,
      accessToken,
      refreshToken,
      accessExpiresAtMs,
      refreshExpiresAtMs,
    };
  }
}

function formatCanonicalRefreshToken(sessionId: string, secret: string): string {
  return `${sessionId.toLowerCase()}.${secret}`;
}

export function parseRefreshToken(token: string | null | undefined): ParsedRefreshToken | null {
  if (token === null || token === undefined || token.length > 256) return null;
  const match = REFRESH_TOKEN_PATTERN.exec(token);
  if (match === null) return null;
  const sessionId = (match[1] ?? "").toLowerCase();
  const secret = match[2] ?? "";
  if (!isUuid(sessionId)) return null;
  try {
    if (decodeBase64UrlStrict(secret).length !== REFRESH_SECRET_BYTES) return null;
  } catch {
    return null;
  }
  return { sessionId, secret };
}
