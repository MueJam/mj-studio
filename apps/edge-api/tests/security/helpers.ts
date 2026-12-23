import { issueAccessToken } from "../../src/auth/access-token";
import type { EdgeSecurityConfig } from "../../src/auth/config";
import type {
  ISessionRepository,
  SessionCreateInput,
  SessionRecord,
  SessionRotateInput,
  SessionRotateResult,
} from "../../src/auth/session-service";

export const TEST_APP_ORIGIN = "https://studio.muejam.test";
export const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";
export const TEST_SESSION_ID = "22222222-2222-4222-8222-222222222222";

export interface TestClock {
  now(): number;
  advance(deltaMs: number): void;
}

export function createTestClock(startMs = 1_700_000_000_000): TestClock {
  let nowMs = startMs;
  return {
    now: () => nowMs,
    advance: (deltaMs: number) => {
      nowMs += deltaMs;
    },
  };
}

export class InMemorySessionRepository implements ISessionRepository {
  readonly records = new Map<
    string,
    {
      id: string;
      userId: string;
      refreshTokenHash: string;
      expiresAtMs: number;
      revokedAtMs: number | null;
      userAgent: string | null;
    }
  >();

  async create(input: SessionCreateInput): Promise<void> {
    this.records.set(input.id, {
      id: input.id,
      userId: input.userId,
      refreshTokenHash: input.refreshTokenHash,
      expiresAtMs: input.expiresAtMs,
      revokedAtMs: null,
      userAgent: input.userAgent ?? null,
    });
  }

  async findById(id: string): Promise<SessionRecord | null> {
    const record = this.records.get(id);
    return record === undefined ? null : { ...record };
  }

  async rotate(input: SessionRotateInput): Promise<SessionRotateResult> {
    const record = this.records.get(input.sessionId);
    if (record === undefined || record.revokedAtMs !== null) return { status: "invalid" };
    if (record.refreshTokenHash !== input.expectedRefreshTokenHash) {
      return { status: "reuse_detected" };
    }
    if (record.expiresAtMs <= input.nowMs) return { status: "invalid" };
    record.refreshTokenHash = input.nextRefreshTokenHash;
    record.expiresAtMs = input.nextExpiresAtMs;
    return { status: "rotated", userId: record.userId };
  }

  async revoke(sessionId: string, nowMs: number): Promise<void> {
    const record = this.records.get(sessionId);
    if (record !== undefined && record.revokedAtMs === null) record.revokedAtMs = nowMs;
  }

  async revokeByToken(
    sessionId: string,
    expectedRefreshTokenHash: string,
    nowMs: number,
  ): Promise<boolean> {
    const record = this.records.get(sessionId);
    if (
      record === undefined ||
      record.revokedAtMs !== null ||
      record.refreshTokenHash !== expectedRefreshTokenHash
    ) {
      return false;
    }
    record.revokedAtMs = nowMs;
    return true;
  }
}

export async function createAccessCookieHeader(
  config: EdgeSecurityConfig,
  options: {
    readonly sub?: string;
    readonly sid?: string;
    readonly nowMs: number;
    readonly ttlSec?: number;
  },
): Promise<string> {
  const token = await issueAccessToken({
    sub: options.sub ?? TEST_USER_ID,
    sid: options.sid ?? TEST_SESSION_ID,
    signingKey: config.sessionSigningKey,
    nowMs: options.nowMs,
    ...(options.ttlSec !== undefined ? { ttlSec: options.ttlSec } : {}),
  });
  return `__Host-muejam_access=${token}`;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function deterministicKeyBytes(fillByte: number): Uint8Array {
  return new Uint8Array(32).fill(fillByte);
}

export function createTestEnv(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    APP_ORIGIN: TEST_APP_ORIGIN,
    OAUTH_ENC_KEY_V1: toBase64(deterministicKeyBytes(0x11)),
    SESSION_SIGNING_KEY: toBase64(deterministicKeyBytes(0x22)),
    ...overrides,
  };
}

export function extractSetCookies(response: Response): string[] {
  const headers = response.headers as unknown as { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === "function") return headers.getSetCookie();
  const single = response.headers.get("set-cookie");
  return single === null ? [] : [single];
}

export function findSetCookie(response: Response, name: string): string | undefined {
  return extractSetCookies(response).find((cookie) => cookie.startsWith(`${name}=`));
}

export function cookieValueFromSetCookie(setCookie: string): string {
  const first = setCookie.split(";")[0] ?? "";
  const separator = first.indexOf("=");
  return separator === -1 ? "" : first.slice(separator + 1);
}

export function extractCookieHeader(response: Response): string {
  return extractSetCookies(response)
    .map((cookie) => cookie.split(";")[0] ?? "")
    .filter((pair) => pair.length > 0)
    .join("; ");
}
