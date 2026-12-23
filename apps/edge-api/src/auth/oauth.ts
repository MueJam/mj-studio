import { z } from "zod";
import type { EgressClient } from "../egress/client";
import { validateEgressUrl } from "../egress/url-policy";
import {
  buildOAuthCallbackUrl,
  type EdgeSecurityConfig,
  isSafeRelativePath,
  resolvePostAuthRedirect,
  validateProviderId,
} from "./config";
import {
  type AesGcmVault,
  encodeBase64Url,
  randomBytes,
  sha256Base64Url,
  timingSafeEqualBytes,
  utf8Decode,
  utf8Encode,
} from "./crypto";

export const OAUTH_STATE_AAD = "oauth-state:v1";
export const OAUTH_TOKEN_AAD = "oauth-token:v1";
export const DEFAULT_OAUTH_STATE_TTL_MS = 10 * 60 * 1_000;
const PKCE_VERIFIER_BYTES = 32;
const OAUTH_STATE_BYTES = 32;
const MAX_CODE_LENGTH = 4_096;
const TOKEN_EXCHANGE_MAX_BYTES = 64 * 1024;
const TOKEN_EXCHANGE_TIMEOUT_MS = 10_000;
const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;

export type OAuthErrorCode =
  | "unknown_provider"
  | "invalid_config"
  | "invalid_state"
  | "state_expired"
  | "provider_mismatch"
  | "state_mismatch"
  | "invalid_code"
  | "token_exchange_failed"
  | "invalid_token_response";

export class OAuthError extends Error {
  readonly code: OAuthErrorCode;

  constructor(code: OAuthErrorCode, message: string) {
    super(message);
    this.name = "OAuthError";
    this.code = code;
  }
}

export interface PkcePair {
  readonly codeVerifier: string;
  readonly codeChallenge: string;
  readonly codeChallengeMethod: "S256";
}

export interface OAuthProviderConfig {
  readonly id: string;
  readonly authorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly clientId: string;
  readonly clientSecret?: string;
  readonly scopes: readonly string[];
}

export interface OAuthServiceOptions {
  readonly config: EdgeSecurityConfig;
  readonly vault: AesGcmVault;
  readonly egress: EgressClient;
  readonly allowedHosts: ReadonlySet<string>;
  readonly providers: readonly OAuthProviderConfig[];
  readonly nowFn?: () => number;
  readonly stateTtlMs?: number;
  readonly randomBytesFn?: (length: number) => Uint8Array;
}

export interface OAuthStartResult {
  readonly authorizationUrl: string;
  readonly stateCookieValue: string;
  readonly stateMaxAgeSec: number;
  readonly expiresAtMs: number;
}

export interface OAuthTokens {
  readonly accessTokenEncrypted: string;
  readonly refreshTokenEncrypted: string | null;
  readonly tokenType: string | null;
  readonly expiresInSec: number | null;
  readonly scope: string | null;
}

export interface OAuthCallbackParams {
  readonly providerId: string;
  readonly stateCookieValue: string | null | undefined;
  readonly stateParam: string | null | undefined;
  readonly code: string | null | undefined;
}

export interface OAuthCallbackResult {
  readonly providerId: string;
  readonly redirectTo: string;
  readonly tokens: OAuthTokens;
}

const oauthStateSchema = z.object({
  state: z.string().min(1).max(256),
  codeVerifier: z.string().regex(PKCE_VERIFIER_PATTERN),
  providerId: z.string().min(1).max(64),
  expMs: z.number().int().nonnegative(),
  returnPath: z.string().max(512).optional(),
});

const tokenResponseSchema = z.object({
  access_token: z.string().min(1).max(16_384),
  refresh_token: z.string().min(1).max(16_384).optional(),
  token_type: z.string().min(1).max(128).optional(),
  expires_in: z.number().int().positive().optional(),
  scope: z.string().max(2_048).optional(),
});

type TokenResponsePayload = z.infer<typeof tokenResponseSchema>;

function buildTokenExchangeBody(
  provider: OAuthProviderConfig,
  code: string,
  codeVerifier: string,
  appOrigin: string,
): string {
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: buildOAuthCallbackUrl(appOrigin, provider.id),
    code_verifier: codeVerifier,
    client_id: provider.clientId,
  });
  if (provider.clientSecret !== undefined && provider.clientSecret.length > 0) {
    form.set("client_secret", provider.clientSecret);
  }
  return form.toString();
}

function parseTokenResponse(responseBytes: Uint8Array): TokenResponsePayload {
  let payload: unknown;
  try {
    payload = JSON.parse(utf8Decode(responseBytes));
  } catch {
    throw new OAuthError("invalid_token_response", "OAuth token response is not valid JSON.");
  }
  const parsed = tokenResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new OAuthError("invalid_token_response", "OAuth token response is invalid.");
  }
  return parsed.data;
}

export async function computeS256Challenge(codeVerifier: string): Promise<string> {
  if (!PKCE_VERIFIER_PATTERN.test(codeVerifier)) {
    throw new OAuthError("invalid_config", "PKCE code verifier is invalid.");
  }
  return sha256Base64Url(codeVerifier);
}

export async function createPkcePair(
  randomBytesFn: (length: number) => Uint8Array = randomBytes,
): Promise<PkcePair> {
  const codeVerifier = encodeBase64Url(randomBytesFn(PKCE_VERIFIER_BYTES));
  if (!PKCE_VERIFIER_PATTERN.test(codeVerifier)) {
    throw new OAuthError("invalid_config", "Generated PKCE verifier is invalid.");
  }
  return {
    codeVerifier,
    codeChallenge: await sha256Base64Url(codeVerifier),
    codeChallengeMethod: "S256",
  };
}

export async function decryptOAuthToken(vault: AesGcmVault, envelope: string): Promise<string> {
  return vault.decrypt(envelope, OAUTH_TOKEN_AAD);
}

export class OAuthService {
  private readonly config: EdgeSecurityConfig;
  private readonly vault: AesGcmVault;
  private readonly egress: EgressClient;
  private readonly providers = new Map<string, OAuthProviderConfig>();
  private readonly nowFn: () => number;
  private readonly stateTtlMs: number;
  private readonly randomBytesFn: (length: number) => Uint8Array;

  constructor(options: OAuthServiceOptions) {
    this.config = options.config;
    this.vault = options.vault;
    this.egress = options.egress;
    this.nowFn = options.nowFn ?? Date.now;
    this.stateTtlMs = options.stateTtlMs ?? DEFAULT_OAUTH_STATE_TTL_MS;
    this.randomBytesFn = options.randomBytesFn ?? randomBytes;
    if (!Number.isInteger(this.stateTtlMs) || this.stateTtlMs <= 0) {
      throw new OAuthError("invalid_config", "OAuth state TTL must be positive.");
    }
    for (const provider of options.providers) {
      this.registerProvider(provider, options.allowedHosts);
    }
  }

  private registerProvider(provider: OAuthProviderConfig, allowedHosts: ReadonlySet<string>): void {
    let providerId: string;
    try {
      providerId = validateProviderId(provider.id);
    } catch {
      throw new OAuthError("invalid_config", "OAuth provider id is invalid.");
    }
    if (this.providers.has(providerId)) {
      throw new OAuthError("invalid_config", "Duplicate OAuth provider id.");
    }
    if (provider.clientId.length === 0 || provider.clientId.length > 512) {
      throw new OAuthError("invalid_config", "OAuth client id is invalid.");
    }
    if (provider.scopes.some((scope) => scope.length === 0 || /\s/.test(scope))) {
      throw new OAuthError("invalid_config", "OAuth scopes are invalid.");
    }
    try {
      validateEgressUrl(provider.authorizationEndpoint, allowedHosts);
      validateEgressUrl(provider.tokenEndpoint, allowedHosts);
    } catch {
      throw new OAuthError(
        "invalid_config",
        "OAuth provider endpoints must be allowlisted HTTPS URLs.",
      );
    }
    this.providers.set(providerId, { ...provider, id: providerId });
  }

  async start(
    providerId: string,
    options: { returnPath?: string } = {},
  ): Promise<OAuthStartResult> {
    const provider = this.getProvider(providerId);
    const pkce = await createPkcePair(this.randomBytesFn);
    const state = encodeBase64Url(this.randomBytesFn(OAUTH_STATE_BYTES));
    const nowMs = this.nowFn();
    const expMs = nowMs + this.stateTtlMs;
    const returnPath =
      options.returnPath !== undefined && isSafeRelativePath(options.returnPath)
        ? options.returnPath
        : undefined;
    const payload = {
      state,
      codeVerifier: pkce.codeVerifier,
      providerId: provider.id,
      expMs,
      ...(returnPath !== undefined ? { returnPath } : {}),
    };
    const stateCookieValue = await this.vault.encrypt(JSON.stringify(payload), OAUTH_STATE_AAD);
    const url = new URL(provider.authorizationEndpoint);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", provider.clientId);
    url.searchParams.set("redirect_uri", buildOAuthCallbackUrl(this.config.appOrigin, provider.id));
    if (provider.scopes.length > 0) url.searchParams.set("scope", provider.scopes.join(" "));
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", pkce.codeChallenge);
    url.searchParams.set("code_challenge_method", pkce.codeChallengeMethod);
    return {
      authorizationUrl: url.toString(),
      stateCookieValue,
      stateMaxAgeSec: Math.ceil(this.stateTtlMs / 1_000),
      expiresAtMs: expMs,
    };
  }

  async completeCallback(params: OAuthCallbackParams): Promise<OAuthCallbackResult> {
    const provider = this.getProvider(params.providerId);
    if (params.stateCookieValue === null || params.stateCookieValue === undefined) {
      throw new OAuthError("invalid_state", "OAuth state cookie is missing.");
    }
    const statePayload = await this.openStateCookie(params.stateCookieValue);
    const nowMs = this.nowFn();
    if (statePayload.expMs <= nowMs) {
      throw new OAuthError("state_expired", "OAuth state has expired.");
    }
    if (statePayload.providerId !== provider.id) {
      throw new OAuthError("provider_mismatch", "OAuth state provider mismatch.");
    }
    const providedState = params.stateParam ?? "";
    if (!timingSafeEqualBytes(utf8Encode(statePayload.state), utf8Encode(providedState))) {
      throw new OAuthError("state_mismatch", "OAuth state does not match.");
    }
    const code = params.code ?? "";
    if (code.length === 0 || code.length > MAX_CODE_LENGTH) {
      throw new OAuthError("invalid_code", "OAuth authorization code is invalid.");
    }
    const tokens = await this.exchangeCode(provider, code, statePayload.codeVerifier);
    return {
      providerId: provider.id,
      redirectTo: resolvePostAuthRedirect(this.config.appOrigin, statePayload.returnPath),
      tokens,
    };
  }

  private async openStateCookie(envelope: string): Promise<z.infer<typeof oauthStateSchema>> {
    let decrypted: string;
    try {
      decrypted = await this.vault.decrypt(envelope, OAUTH_STATE_AAD);
    } catch {
      throw new OAuthError("invalid_state", "OAuth state cookie is invalid.");
    }
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(decrypted);
    } catch {
      throw new OAuthError("invalid_state", "OAuth state payload is invalid.");
    }
    const parsed = oauthStateSchema.safeParse(parsedJson);
    if (!parsed.success) throw new OAuthError("invalid_state", "OAuth state payload is invalid.");
    return parsed.data;
  }

  private async exchangeCode(
    provider: OAuthProviderConfig,
    code: string,
    codeVerifier: string,
  ): Promise<OAuthTokens> {
    const formBody = buildTokenExchangeBody(provider, code, codeVerifier, this.config.appOrigin);
    const responseBytes = await this.requestTokenBytes(provider, formBody);
    return this.encryptTokenResponse(parseTokenResponse(responseBytes));
  }

  private async requestTokenBytes(
    provider: OAuthProviderConfig,
    formBody: string,
  ): Promise<Uint8Array> {
    try {
      const response = await this.egress.fetch(
        provider.tokenEndpoint,
        {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            accept: "application/json",
          },
          body: formBody,
        },
        {
          allowedMimeTypes: new Set(["application/json"]),
          maxResponseBytes: TOKEN_EXCHANGE_MAX_BYTES,
          timeoutMs: TOKEN_EXCHANGE_TIMEOUT_MS,
        },
      );
      return response.bytes;
    } catch {
      throw new OAuthError("token_exchange_failed", "OAuth token exchange failed.");
    }
  }

  private async encryptTokenResponse(parsed: TokenResponsePayload): Promise<OAuthTokens> {
    const accessTokenEncrypted = await this.vault.encrypt(parsed.access_token, OAUTH_TOKEN_AAD);
    const refreshTokenEncrypted =
      parsed.refresh_token === undefined
        ? null
        : await this.vault.encrypt(parsed.refresh_token, OAUTH_TOKEN_AAD);
    return {
      accessTokenEncrypted,
      refreshTokenEncrypted,
      tokenType: parsed.token_type ?? null,
      expiresInSec: parsed.expires_in ?? null,
      scope: parsed.scope ?? null,
    };
  }

  private getProvider(providerId: string): OAuthProviderConfig {
    let normalized: string;
    try {
      normalized = validateProviderId(providerId);
    } catch {
      throw new OAuthError("unknown_provider", "OAuth provider is not configured.");
    }
    const provider = this.providers.get(normalized);
    if (provider === undefined) {
      throw new OAuthError("unknown_provider", "OAuth provider is not configured.");
    }
    return provider;
  }
}
