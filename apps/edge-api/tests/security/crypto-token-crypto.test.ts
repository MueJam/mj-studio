import { describe, expect, it } from "vitest";
import {
  loadEdgeSecurityConfig,
  parseAppOrigin,
  resolvePostAuthRedirect,
} from "../../src/auth/config";
import {
  createAesGcmVault,
  decodeBase64UrlStrict,
  encodeBase64Url,
  parseAes256KeyBase64,
  timingSafeEqualBytes,
  verifyHmacSha256,
} from "../../src/auth/crypto";
import { createTestEnv, deterministicKeyBytes, toBase64 } from "./helpers";

describe("strict base64url & constant-time helpers", () => {
  it("round-trips URL-safe bytes and rejects non-canonical encodings", () => {
    const bytes = new Uint8Array([0xfb, 0xff, 0x00, 0x01, 0xfe]);
    const encoded = encodeBase64Url(bytes);
    expect(encoded).not.toMatch(/[+/=]/);
    expect(Array.from(decodeBase64UrlStrict(encoded))).toEqual(Array.from(bytes));

    for (const bad of ["abc=", "ab+c", "ab/c", "ab c", "a", "!!!!"]) {
      expect(() => decodeBase64UrlStrict(bad), bad).toThrow();
    }
  });

  it("compares bytes without leaking length mismatches and verifies HMAC-SHA256", async () => {
    const a = new Uint8Array([1, 2, 3]);
    expect(timingSafeEqualBytes(a, new Uint8Array([1, 2, 3]))).toBe(true);
    expect(timingSafeEqualBytes(a, new Uint8Array([1, 2, 4]))).toBe(false);
    expect(timingSafeEqualBytes(a, new Uint8Array([1, 2]))).toBe(false);

    const secret = "top-secret";
    const payload = "stripe-payload";
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = new Uint8Array(
      await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)),
    );
    const hex = Array.from(mac)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    expect(await verifyHmacSha256(secret, payload, hex, "hex")).toBe(true);
    expect(await verifyHmacSha256(secret, `${payload}x`, hex, "hex")).toBe(false);
    expect(await verifyHmacSha256(secret, payload, encodeBase64Url(mac), "base64url")).toBe(true);
    expect(await verifyHmacSha256(secret, payload, "zzzz", "hex")).toBe(false);
  });
});

describe("versioned AES-256-GCM token vault", () => {
  it("requires a valid 32-byte base64 key", () => {
    expect(() => parseAes256KeyBase64(toBase64(deterministicKeyBytes(7)))).not.toThrow();
    expect(() => parseAes256KeyBase64(toBase64(new Uint8Array(16)))).toThrow();
    expect(() => parseAes256KeyBase64("not base64!")).toThrow();
    expect(() => parseAes256KeyBase64("")).toThrow();
  });

  it("round-trips tokens with v1:iv:tag:ct envelopes and unique IVs", async () => {
    const vault = await createAesGcmVault(deterministicKeyBytes(0x33));
    const plaintext = "oauth-access-token-äöü";
    const first = await vault.encrypt(plaintext, "oauth-token:v1");
    const second = await vault.encrypt(plaintext, "oauth-token:v1");

    expect(first).toMatch(/^v1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/);
    expect(first).not.toBe(second);
    expect(first).not.toContain(plaintext);
    const parts = first.split(":");
    expect(parts).toHaveLength(4);
    expect(decodeBase64UrlStrict(parts[1] ?? "").length).toBe(12);
    expect(decodeBase64UrlStrict(parts[2] ?? "").length).toBe(16);
    expect(decodeBase64UrlStrict(parts[3] ?? "").length).toBeGreaterThan(0);
    await expect(vault.decrypt(first, "oauth-token:v1")).resolves.toBe(plaintext);
  });

  it("rejects tampered envelopes, wrong keys, wrong AAD, and unknown versions", async () => {
    const vault = await createAesGcmVault(deterministicKeyBytes(0x33));
    const otherVault = await createAesGcmVault(deterministicKeyBytes(0x44));
    const envelope = await vault.encrypt("secret-token", "oauth-token:v1");
    const [, iv, tag, ct] = envelope.split(":");

    await expect(otherVault.decrypt(envelope, "oauth-token:v1")).rejects.toThrow();
    await expect(vault.decrypt(envelope, "oauth-state:v1")).rejects.toThrow();
    await expect(vault.decrypt(`v2:${iv}:${tag}:${ct}`, "oauth-token:v1")).rejects.toThrow();

    const flippedCt = `${ct?.slice(0, -1)}${ct?.endsWith("A") ? "B" : "A"}`;
    await expect(vault.decrypt(`v1:${iv}:${tag}:${flippedCt}`, "oauth-token:v1")).rejects.toThrow();
    await expect(vault.decrypt(`v1:${iv}:${tag}`, "oauth-token:v1")).rejects.toThrow();
    await expect(vault.decrypt(`v1:${iv}:${tag}:${ct}:extra`, "oauth-token:v1")).rejects.toThrow();
    await expect(vault.decrypt("v1:bad:tag:ct", "oauth-token:v1")).rejects.toThrow();

    const shortIv = encodeBase64Url(new Uint8Array(11));
    const shortTag = encodeBase64Url(new Uint8Array(15));
    await expect(
      vault.decrypt(`v1:${shortIv}:${tag}:${ct}`, "oauth-token:v1"),
    ).rejects.toMatchObject({
      code: "invalid_iv",
    });
    await expect(
      vault.decrypt(`v1:${iv}:${shortTag}:${ct}`, "oauth-token:v1"),
    ).rejects.toMatchObject({
      code: "invalid_tag",
    });
  });
});

describe("server-pinned origin config", () => {
  it("loads validated keys and pins APP_ORIGIN", () => {
    const config = loadEdgeSecurityConfig(createTestEnv());
    expect(config.appOrigin).toBe("https://studio.muejam.test");
    expect(config.accessTtlSec).toBe(900);
    expect(config.oauthEncKeyV1).toHaveLength(32);
    expect(config.sessionSigningKey).toHaveLength(32);

    expect(() => loadEdgeSecurityConfig(createTestEnv({ APP_ORIGIN: "" }))).toThrow();
    expect(() => loadEdgeSecurityConfig(createTestEnv({ SESSION_SIGNING_KEY: "" }))).toThrow();
    expect(() =>
      loadEdgeSecurityConfig(createTestEnv({ APP_ORIGIN: "http://evil.example" })),
    ).toThrow();
    expect(() =>
      loadEdgeSecurityConfig(createTestEnv({ APP_ORIGIN: "https://app.example/path" })),
    ).toThrow();
    expect(() =>
      loadEdgeSecurityConfig(createTestEnv({ APP_ORIGIN: "https://user@app.example" })),
    ).toThrow();
    expect(parseAppOrigin("http://localhost:5173")).toBe("http://localhost:5173");
    expect(() =>
      loadEdgeSecurityConfig(
        createTestEnv({
          SESSION_SIGNING_KEY: toBase64(deterministicKeyBytes(0x11)),
        }),
      ),
    ).toThrow();
  });

  it("rejects external and protocol-relative post-auth redirects", () => {
    expect(resolvePostAuthRedirect("https://studio.muejam.test", "/studio")).toBe(
      "https://studio.muejam.test/studio",
    );
    expect(resolvePostAuthRedirect("https://studio.muejam.test")).toBe(
      "https://studio.muejam.test/studio",
    );
    for (const candidate of [
      "https://evil.example/studio",
      "//evil.example/studio",
      "/\\evil.example",
      "/%5cevil.example",
      "javascript:alert(1)",
    ]) {
      expect(resolvePostAuthRedirect("https://studio.muejam.test", candidate)).toBe(
        "https://studio.muejam.test/studio",
      );
    }
  });
});
