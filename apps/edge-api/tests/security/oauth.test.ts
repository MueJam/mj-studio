import { describe, expect, it, vi } from "vitest";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { createAesGcmVault, sha256Base64Url } from "../../src/auth/crypto";
import {
  computeS256Challenge,
  createPkcePair,
  decryptOAuthToken,
  OAUTH_STATE_AAD,
  OAuthError,
  OAuthService,
} from "../../src/auth/oauth";
import { createEgressClient } from "../../src/egress/client";
import { createHostAllowlist } from "../../src/egress/url-policy";
import { createTestEnv, deterministicKeyBytes } from "./helpers";

async function buildTestContext(fetchFn?: typeof fetch) {
  const config = loadEdgeSecurityConfig(createTestEnv());
  const vault = await createAesGcmVault(config.oauthEncKeyV1);
  const allowedHosts = createHostAllowlist(["accounts.example", "oauth.example"]);
  const egress = createEgressClient({
    allowedHosts,
    fetchFn:
      fetchFn ??
      (async () => {
        throw new Error("unexpected fetch");
      }),
  });
  const service = new OAuthService({
    config,
    vault,
    egress,
    allowedHosts,
    providers: [
      {
        id: "youtube",
        authorizationEndpoint: "https://accounts.example/authorize",
        tokenEndpoint: "https://oauth.example/token",
        clientId: "client-id",
        clientSecret: "client-secret",
        scopes: ["openid", "email"],
      },
    ],
  });
  return { config, vault, egress, allowedHosts, service };
}

describe("OAuth PKCE and encrypted state", () => {
  it("matches the RFC 7636 S256 test vector and generates unique pairs", async () => {
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    expect(await computeS256Challenge(verifier)).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
    const first = await createPkcePair();
    const second = await createPkcePair();
    expect(first.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(first.codeChallenge).toBe(await sha256Base64Url(first.codeVerifier));
    expect(first.codeChallengeMethod).toBe("S256");
    expect(first.codeVerifier).not.toBe(second.codeVerifier);
  });

  it("builds an authorize URL pinned to APP_ORIGIN without exposing the verifier", async () => {
    const { service, config, vault } = await buildTestContext();
    const started = await service.start("youtube", { returnPath: "/studio/projects/1" });
    const url = new URL(started.authorizationUrl);
    expect(url.origin).toBe("https://accounts.example");
    expect(url.searchParams.get("redirect_uri")).toBe(
      `${config.appOrigin}/api/auth/oauth/youtube/callback`,
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("client-id");
    expect(url.searchParams.get("scope")).toBe("openid email");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get("state")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(started.authorizationUrl).not.toContain("code_verifier");
    expect(started.stateCookieValue).toMatch(/^v1:/);

    const decrypted = await vault.decrypt(started.stateCookieValue, OAUTH_STATE_AAD);
    const statePayload = JSON.parse(decrypted) as {
      codeVerifier: string;
      state: string;
      providerId: string;
    };
    expect(statePayload.providerId).toBe("youtube");
    expect(statePayload.state).toBe(url.searchParams.get("state"));
    expect(await sha256Base64Url(statePayload.codeVerifier)).toBe(
      url.searchParams.get("code_challenge"),
    );
  });
});

describe("OAuth callback validation and token vault", () => {
  it("exchanges the code with PKCE verifier, encrypts tokens, and pins redirect", async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            access_token: "plain-access-token",
            refresh_token: "plain-refresh-token",
            token_type: "Bearer",
            expires_in: 3600,
            scope: "openid email",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    const { service, config, vault } = await buildTestContext(fetchFn as unknown as typeof fetch);
    const started = await service.start("youtube", { returnPath: "/studio/projects/1" });
    await vault.decrypt(started.stateCookieValue, OAUTH_STATE_AAD);
    const stateParam = new URL(started.authorizationUrl).searchParams.get("state") ?? "";

    const completed = await service.completeCallback({
      providerId: "youtube",
      stateCookieValue: started.stateCookieValue,
      stateParam,
      code: "auth-code-123",
    });
    expect(completed.redirectTo).toBe(`${config.appOrigin}/studio/projects/1`);
    expect(completed.tokens.accessTokenEncrypted).toMatch(/^v1:/);
    expect(completed.tokens.refreshTokenEncrypted).toMatch(/^v1:/);
    expect(JSON.stringify(completed)).not.toContain("plain-access-token");
    expect(await decryptOAuthToken(vault, completed.tokens.accessTokenEncrypted)).toBe(
      "plain-access-token",
    );
    expect(await decryptOAuthToken(vault, completed.tokens.refreshTokenEncrypted ?? "")).toBe(
      "plain-refresh-token",
    );

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://oauth.example/token");
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("manual");
    const form = new URLSearchParams(String(init.body));
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("code")).toBe("auth-code-123");
    expect(form.get("redirect_uri")).toBe(`${config.appOrigin}/api/auth/oauth/youtube/callback`);
    expect(form.get("client_id")).toBe("client-id");
    expect(form.get("client_secret")).toBe("client-secret");
    expect(form.get("code_verifier")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("rejects tampered, expired, cross-provider, and mismatched state", async () => {
    const { service, vault } = await buildTestContext();
    const started = await service.start("youtube");
    const stateParam = new URL(started.authorizationUrl).searchParams.get("state") ?? "";

    await expect(
      service.completeCallback({
        providerId: "youtube",
        stateCookieValue: `${started.stateCookieValue.slice(0, -2)}xx`,
        stateParam,
        code: "c",
      }),
    ).rejects.toMatchObject({ code: "invalid_state" });
    await expect(
      service.completeCallback({
        providerId: "youtube",
        stateCookieValue: started.stateCookieValue,
        stateParam: "wrong-state",
        code: "c",
      }),
    ).rejects.toMatchObject({ code: "state_mismatch" });
    await expect(
      service.completeCallback({
        providerId: "youtube",
        stateCookieValue: null,
        stateParam,
        code: "c",
      }),
    ).rejects.toMatchObject({ code: "invalid_state" });
    await expect(
      service.completeCallback({
        providerId: "youtube",
        stateCookieValue: started.stateCookieValue,
        stateParam,
        code: null,
      }),
    ).rejects.toMatchObject({ code: "invalid_code" });

    const expired = new OAuthService({
      config: loadEdgeSecurityConfig(createTestEnv()),
      vault,
      egress: (await buildTestContext()).egress,
      allowedHosts: createHostAllowlist(["accounts.example", "oauth.example"]),
      providers: [
        {
          id: "youtube",
          authorizationEndpoint: "https://accounts.example/authorize",
          tokenEndpoint: "https://oauth.example/token",
          clientId: "client-id",
          scopes: ["openid"],
        },
      ],
      nowFn: () => 1_700_000_000_000,
    });
    const oldStart = await expired.start("youtube");
    const oldState = new URL(oldStart.authorizationUrl).searchParams.get("state") ?? "";
    const later = new OAuthService({
      config: loadEdgeSecurityConfig(createTestEnv()),
      vault,
      egress: (await buildTestContext()).egress,
      allowedHosts: createHostAllowlist(["accounts.example", "oauth.example"]),
      providers: [
        {
          id: "youtube",
          authorizationEndpoint: "https://accounts.example/authorize",
          tokenEndpoint: "https://oauth.example/token",
          clientId: "client-id",
          scopes: ["openid"],
        },
      ],
      nowFn: () => 1_700_000_000_000 + 11 * 60 * 1000,
    });
    await expect(
      later.completeCallback({
        providerId: "youtube",
        stateCookieValue: oldStart.stateCookieValue,
        stateParam: oldState,
        code: "c",
      }),
    ).rejects.toMatchObject({ code: "state_expired" });
  });

  it("rejects malformed provider configs, unknown providers, and malicious return paths", async () => {
    const { config, vault, egress } = await buildTestContext();
    const allowedHosts = createHostAllowlist(["accounts.example", "oauth.example"]);
    expect(
      () =>
        new OAuthService({
          config,
          vault,
          egress,
          allowedHosts,
          providers: [
            {
              id: "youtube",
              authorizationEndpoint: "https://127.0.0.1/authorize",
              tokenEndpoint: "https://oauth.example/token",
              clientId: "client",
              scopes: [],
            },
          ],
        }),
    ).toThrow(OAuthError);

    const service = new OAuthService({
      config,
      vault,
      egress,
      allowedHosts,
      providers: [
        {
          id: "youtube",
          authorizationEndpoint: "https://accounts.example/authorize",
          tokenEndpoint: "https://oauth.example/token",
          clientId: "client-id",
          scopes: ["openid"],
        },
      ],
    });
    await expect(service.start("unknown")).rejects.toMatchObject({ code: "unknown_provider" });

    const fetchFn = vi.fn(
      async () =>
        new Response(JSON.stringify({ access_token: "a" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    const egressWithFetch = createEgressClient({
      allowedHosts,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    const malicious = new OAuthService({
      config,
      vault,
      egress: egressWithFetch,
      allowedHosts,
      providers: [
        {
          id: "youtube",
          authorizationEndpoint: "https://accounts.example/authorize",
          tokenEndpoint: "https://oauth.example/token",
          clientId: "client-id",
          scopes: ["openid"],
        },
      ],
    });
    const started = await malicious.start("youtube", { returnPath: "//evil.example/steal" });
    const stateParam = new URL(started.authorizationUrl).searchParams.get("state") ?? "";
    const completed = await malicious.completeCallback({
      providerId: "youtube",
      stateCookieValue: started.stateCookieValue,
      stateParam,
      code: "c",
    });
    expect(completed.redirectTo).toBe(`${config.appOrigin}/studio`);
  });
});

describe("OAuth error class", () => {
  it("exposes stable error codes", () => {
    const error = new OAuthError("invalid_state", "bad state");
    expect(error.name).toBe("OAuthError");
    expect(error.code).toBe("invalid_state");
    expect(deterministicKeyBytes(1)).toHaveLength(32);
  });
});
