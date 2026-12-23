import { describe, expect, it } from "vitest";
import { issueAccessToken, verifyAccessToken } from "../../src/auth/access-token";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import {
  ACCESS_COOKIE_NAME,
  buildAccessCookie,
  buildClearCookie,
  buildRefreshCookie,
  REFRESH_COOKIE_NAME,
  readCookieStrict,
  serializeCookie,
} from "../../src/auth/cookies";
import { encodeBase64Url, sha256Hex } from "../../src/auth/crypto";
import { SessionService } from "../../src/auth/session-service";
import { createTestEnv, deterministicKeyBytes, InMemorySessionRepository } from "./helpers";

describe("strict cookie handling", () => {
  it("rejects duplicate target cookies instead of choosing first or last", () => {
    const header = `${ACCESS_COOKIE_NAME}=one; theme=dark; ${ACCESS_COOKIE_NAME}=two`;
    expect(readCookieStrict(header, ACCESS_COOKIE_NAME)).toEqual({ status: "duplicate" });
    expect(readCookieStrict(`${ACCESS_COOKIE_NAME}=one`, ACCESS_COOKIE_NAME)).toEqual({
      status: "ok",
      value: "one",
    });
    expect(readCookieStrict("theme=dark", ACCESS_COOKIE_NAME)).toEqual({ status: "missing" });
    expect(readCookieStrict(`${ACCESS_COOKIE_NAME}=`, ACCESS_COOKIE_NAME)).toEqual({
      status: "malformed",
    });
    expect(readCookieStrict("broken; foo", ACCESS_COOKIE_NAME)).toEqual({ status: "missing" });
  });

  it("serializes secure httpOnly SameSite=Lax cookies and clears with matching path", () => {
    const cookie = serializeCookie(ACCESS_COOKIE_NAME, "abc", {
      path: "/",
      maxAgeSec: 900,
    });
    expect(cookie).toContain(`${ACCESS_COOKIE_NAME}=abc`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("Max-Age=900");
    expect(cookie).not.toContain("Domain=");

    const clear = buildClearCookie(REFRESH_COOKIE_NAME, "/api/auth");
    expect(clear).toContain("Max-Age=0");
    expect(clear).toContain("Path=/api/auth");
    expect(() => serializeCookie("bad;name", "abc", { path: "/" })).toThrow();
    expect(() => serializeCookie("ok", "bad\r\nvalue", { path: "/" })).toThrow();
  });

  it("caps access cookie TTL at 900 seconds and computes refresh max-age", () => {
    const nowMs = 1_700_000_000_000;
    const access = buildAccessCookie("token", 9_999, nowMs);
    expect(access).toContain("Max-Age=900");
    const refresh = buildRefreshCookie("refresh", nowMs + 60_000, nowMs);
    expect(refresh).toContain("Max-Age=60");
    expect(refresh).toContain("Path=/api/auth");
    expect(buildAccessCookie("token", 900, nowMs)).toContain("Path=/");
  });
});

describe("signed access tokens", () => {
  it("issues and verifies tokens with a strict 900 second maximum TTL", async () => {
    const key = deterministicKeyBytes(0x22);
    const nowMs = 1_700_000_000_000;
    const token = await issueAccessToken({
      sub: "11111111-1111-4111-8111-111111111111",
      sid: "22222222-2222-4222-8222-222222222222",
      signingKey: key,
      nowMs,
      ttlSec: 900,
    });
    const claims = await verifyAccessToken(token, key, nowMs + 899_000);
    expect(claims).toMatchObject({
      sub: "11111111-1111-4111-8111-111111111111",
      sid: "22222222-2222-4222-8222-222222222222",
    });
    expect(claims?.expSec).toBe(Math.floor(nowMs / 1000) + 900);

    expect(await verifyAccessToken(token, key, nowMs + 900_000)).toBeNull();
    expect(await verifyAccessToken(`${token}x`, key, nowMs)).toBeNull();
    expect(await verifyAccessToken(token, deterministicKeyBytes(0x23), nowMs)).toBeNull();

    await expect(
      issueAccessToken({
        sub: "11111111-1111-4111-8111-111111111111",
        sid: "22222222-2222-4222-8222-222222222222",
        signingKey: key,
        nowMs,
        ttlSec: 901,
      }),
    ).rejects.toThrow();
    await expect(
      issueAccessToken({
        sub: "not-a-uuid",
        sid: "22222222-2222-4222-8222-222222222222",
        signingKey: key,
        nowMs,
      }),
    ).rejects.toThrow();
  });
});

describe("session service rotation and revocation", () => {
  it("stores only hashes, rotates refresh tokens, and revokes on replay", async () => {
    let nowMs = 1_700_000_000_000;
    const config = loadEdgeSecurityConfig(createTestEnv());
    const repository = new InMemorySessionRepository();
    const service = new SessionService({
      repository,
      config,
      nowFn: () => nowMs,
    });
    const userId = "11111111-1111-4111-8111-111111111111";

    const issued = await service.issueSession({ userId, userAgent: "vitest" });
    expect(issued.refreshToken).toMatch(/^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/);
    expect(issued.accessToken).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    const stored = await repository.findById(issued.sessionId);
    expect(stored?.refreshTokenHash).toBe(await sha256Hex(issued.refreshToken));
    expect(stored?.refreshTokenHash).not.toBe(issued.refreshToken);

    nowMs += 1_000;
    const rotated = await service.rotateRefreshToken(issued.refreshToken);
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;
    expect(rotated.tokens.refreshToken).not.toBe(issued.refreshToken);
    expect(rotated.tokens.sessionId).toBe(issued.sessionId);
    expect(rotated.tokens.accessToken).not.toBe(issued.accessToken);
    expect(
      await verifyAccessToken(rotated.tokens.accessToken, config.sessionSigningKey, nowMs),
    ).not.toBeNull();

    const replay = await service.rotateRefreshToken(issued.refreshToken);
    expect(replay).toEqual({ ok: false, reason: "reuse_detected" });
    expect((await repository.findById(issued.sessionId))?.revokedAtMs).toBe(nowMs);
    const afterRevoke = await service.rotateRefreshToken(rotated.tokens.refreshToken);
    expect(afterRevoke).toEqual({ ok: false, reason: "invalid" });
  });

  it("rejects expired refresh sessions and revokes explicitly", async () => {
    let nowMs = 1_700_000_000_000;
    const config = loadEdgeSecurityConfig(createTestEnv());
    const repository = new InMemorySessionRepository();
    const service = new SessionService({ repository, config, nowFn: () => nowMs });
    const userId = "11111111-1111-4111-8111-111111111111";

    const first = await service.issueSession({ userId });
    nowMs += config.refreshTtlMs + 1;
    expect(await service.rotateRefreshToken(first.refreshToken)).toEqual({
      ok: false,
      reason: "invalid",
    });

    nowMs = 1_700_000_000_000;
    const second = await service.issueSession({ userId });
    await service.revokeByRefreshToken(second.refreshToken);
    expect((await repository.findById(second.sessionId))?.revokedAtMs).toBe(nowMs);
    expect(await service.rotateRefreshToken("not-a-refresh-token")).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("canonicalizes uppercase UUID refresh tokens and ignores forged-secret revocation", async () => {
    const nowMs = 1_700_000_000_000;
    const config = loadEdgeSecurityConfig(createTestEnv());
    const repository = new InMemorySessionRepository();
    const service = new SessionService({ repository, config, nowFn: () => nowMs });
    const userId = "11111111-1111-4111-8111-111111111111";

    const issued = await service.issueSession({ userId });
    const [uuidPart, secretPart] = issued.refreshToken.split(".");
    const forged = `${uuidPart}.${encodeBase64Url(deterministicKeyBytes(0x7a))}`;
    await service.revokeByRefreshToken(forged);
    expect((await repository.findById(issued.sessionId))?.revokedAtMs).toBeNull();

    const uppercaseToken = `${(uuidPart ?? "").toUpperCase()}.${secretPart ?? ""}`;
    const rotated = await service.rotateRefreshToken(uppercaseToken);
    expect(rotated.ok).toBe(true);
    if (rotated.ok) expect(rotated.tokens.sessionId).toBe(issued.sessionId);
    expect((await repository.findById(issued.sessionId))?.revokedAtMs).toBeNull();

    await service.revokeByRefreshToken(rotated.ok ? rotated.tokens.refreshToken : "");
    expect((await repository.findById(issued.sessionId))?.revokedAtMs).toBe(nowMs);
  });

  it("produces refresh secrets of the expected canonical base64url size", () => {
    const secret = encodeBase64Url(deterministicKeyBytes(1));
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});
