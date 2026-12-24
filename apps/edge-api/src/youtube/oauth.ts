import { z } from "zod";
import {
  decodeBase64UrlStrict,
  encodeBase64Url,
  randomBase64Url,
  timingSafeEqualBytes,
  utf8Decode,
  utf8Encode,
} from "../auth/crypto";
import { createHostAllowlist, validateEgressUrl } from "../egress/url-policy";

export const YOUTUBE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const YOUTUBE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const YOUTUBE_CHANNELS_URL =
  "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true";

export const YOUTUBE_API_HOSTS: ReadonlySet<string> = createHostAllowlist([
  "accounts.google.com",
  "oauth2.googleapis.com",
  "www.googleapis.com",
]);

export const DEFAULT_YOUTUBE_SCOPES: readonly string[] = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
];

export const DEFAULT_YOUTUBE_STATE_TTL_MS = 10 * 60 * 1_000;
const MAX_OAUTH_RESPONSE_BYTES = 64 * 1024;
const STATE_NONCE_BYTES = 24;

export type YouTubeOAuthErrorCode =
  | "invalid_state"
  | "state_expired"
  | "state_user_mismatch"
  | "token_exchange_failed"
  | "channel_lookup_failed";

export class YouTubeOAuthError extends Error {
  readonly code: YouTubeOAuthErrorCode;

  constructor(code: YouTubeOAuthErrorCode, message: string) {
    super(message);
    this.name = "YouTubeOAuthError";
    this.code = code;
  }
}

export interface YouTubeOAuthStatePayload {
  readonly userId: string;
  readonly nonce: string;
  readonly expMs: number;
}

export interface YouTubeOAuthConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri: string;
  readonly stateSigningSecret: string;
  readonly scopes?: readonly string[];
  readonly stateTtlMs?: number;
}

export interface YouTubeTokenExchangeResult {
  readonly accessToken: string;
  readonly refreshToken: string | null;
  readonly expiresInSec: number | null;
  readonly scope: string | null;
}

export interface YouTubeChannelInfo {
  readonly channelId: string;
  readonly channelTitle: string;
  readonly thumbnailUrl: string | null;
}

export type YouTubeFetchFn = (input: string, init: RequestInit) => Promise<Response>;

const statePayloadSchema = z
  .object({
    userId: z.string().uuid(),
    nonce: z.string().min(16).max(128),
    expMs: z.number().int().positive(),
  })
  .strict();

const tokenResponseSchema = z.object({
  access_token: z.string().min(1).max(16_384),
  refresh_token: z.string().min(1).max(16_384).optional(),
  expires_in: z.number().int().positive().optional(),
  scope: z.string().max(2_048).optional(),
});

const channelsResponseSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        snippet: z.object({
          title: z.string().min(1).max(200),
          thumbnails: z
            .object({
              default: z.object({ url: z.string().url().max(2_048) }).optional(),
            })
            .optional(),
        }),
      }),
    )
    .optional(),
});

async function computeHmacBytes(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    utf8Encode(secret) as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, utf8Encode(message) as BufferSource);
  return new Uint8Array(sig);
}

/**
 * Signs an OAuth state token bound to `userId`, a CSPRNG `nonce`, and `expMs`
 * using HMAC-SHA256.
 */
export async function signYouTubeOAuthState(params: {
  readonly secret: string;
  readonly userId: string;
  readonly nowMs: number;
  readonly ttlMs?: number;
  readonly nonce?: string;
}): Promise<{ readonly state: string; readonly expiresAtMs: number }> {
  const ttlMs = params.ttlMs ?? DEFAULT_YOUTUBE_STATE_TTL_MS;
  const expiresAtMs = params.nowMs + ttlMs;
  const payload: YouTubeOAuthStatePayload = {
    userId: params.userId,
    nonce: params.nonce ?? randomBase64Url(STATE_NONCE_BYTES),
    expMs: expiresAtMs,
  };
  const payloadEncoded = encodeBase64Url(utf8Encode(JSON.stringify(payload)));
  const macBytes = await computeHmacBytes(params.secret, payloadEncoded);
  return { state: `${payloadEncoded}.${encodeBase64Url(macBytes)}`, expiresAtMs };
}

/**
 * Verifies an HMAC-SHA256 signed OAuth state token fail-closed with
 * constant-time comparison, expiry enforcement, and userId binding.
 */
export async function verifyYouTubeOAuthState(params: {
  readonly secret: string;
  readonly state: string | null | undefined;
  readonly expectedUserId: string;
  readonly nowMs: number;
}): Promise<YouTubeOAuthStatePayload> {
  if (typeof params.state !== "string" || params.state.length === 0) {
    throw new YouTubeOAuthError("invalid_state", "OAuth state parameter is missing.");
  }
  const dotIdx = params.state.indexOf(".");
  if (dotIdx <= 0 || dotIdx !== params.state.lastIndexOf(".")) {
    throw new YouTubeOAuthError("invalid_state", "OAuth state format is invalid.");
  }
  const payloadEncoded = params.state.slice(0, dotIdx);
  const providedSigEncoded = params.state.slice(dotIdx + 1);
  let providedSigBytes: Uint8Array;
  let payloadBytes: Uint8Array;
  try {
    providedSigBytes = decodeBase64UrlStrict(providedSigEncoded);
    payloadBytes = decodeBase64UrlStrict(payloadEncoded);
  } catch {
    throw new YouTubeOAuthError("invalid_state", "OAuth state encoding is invalid.");
  }
  const expectedSigBytes = await computeHmacBytes(params.secret, payloadEncoded);
  if (!timingSafeEqualBytes(providedSigBytes, expectedSigBytes)) {
    throw new YouTubeOAuthError("invalid_state", "OAuth state signature mismatch.");
  }
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(utf8Decode(payloadBytes));
  } catch {
    throw new YouTubeOAuthError("invalid_state", "OAuth state payload is invalid JSON.");
  }
  const parsed = statePayloadSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new YouTubeOAuthError("invalid_state", "OAuth state payload schema is invalid.");
  }
  if (parsed.data.expMs <= params.nowMs) {
    throw new YouTubeOAuthError("state_expired", "OAuth state has expired.");
  }
  if (parsed.data.userId.toLowerCase() !== params.expectedUserId.toLowerCase()) {
    throw new YouTubeOAuthError("state_user_mismatch", "OAuth state does not belong to user.");
  }
  return parsed.data;
}

export function buildYouTubeAuthUrl(config: YouTubeOAuthConfig, state: string): string {
  const url = validateEgressUrl(YOUTUBE_AUTH_URL, YOUTUBE_API_HOSTS);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", (config.scopes ?? DEFAULT_YOUTUBE_SCOPES).join(" "));
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", state);
  return url.toString();
}

async function readBoundedJson(response: Response): Promise<unknown> {
  const rawLength = response.headers.get("content-length");
  if (
    rawLength !== null &&
    /^\d+$/.test(rawLength) &&
    Number(rawLength) > MAX_OAUTH_RESPONSE_BYTES
  ) {
    throw new Error("response_too_large");
  }
  const text = await response.text();
  if (utf8Encode(text).byteLength > MAX_OAUTH_RESPONSE_BYTES) {
    throw new Error("response_too_large");
  }
  return JSON.parse(text) as unknown;
}

export async function exchangeYouTubeAuthCode(params: {
  readonly config: YouTubeOAuthConfig;
  readonly code: string;
  readonly fetchFn?: YouTubeFetchFn;
}): Promise<YouTubeTokenExchangeResult> {
  const url = validateEgressUrl(YOUTUBE_TOKEN_URL, YOUTUBE_API_HOSTS);
  const fetchFn: YouTubeFetchFn = params.fetchFn ?? ((input, init) => fetch(input, init));
  const form = new URLSearchParams({
    code: params.code,
    client_id: params.config.clientId,
    client_secret: params.config.clientSecret,
    redirect_uri: params.config.redirectUri,
    grant_type: "authorization_code",
  });
  let response: Response;
  try {
    response = await fetchFn(url.href, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: form.toString(),
      redirect: "error",
      credentials: "omit",
    });
  } catch {
    throw new YouTubeOAuthError("token_exchange_failed", "YouTube token exchange request failed.");
  }
  if (!response.ok) {
    throw new YouTubeOAuthError("token_exchange_failed", "YouTube token exchange rejected.");
  }
  let rawJson: unknown;
  try {
    rawJson = await readBoundedJson(response);
  } catch {
    throw new YouTubeOAuthError("token_exchange_failed", "YouTube token response is invalid.");
  }
  const parsed = tokenResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new YouTubeOAuthError("token_exchange_failed", "YouTube token response schema invalid.");
  }
  return {
    accessToken: parsed.data.access_token,
    refreshToken: parsed.data.refresh_token ?? null,
    expiresInSec: parsed.data.expires_in ?? null,
    scope: parsed.data.scope ?? null,
  };
}

export async function fetchYouTubeChannelInfo(params: {
  readonly accessToken: string;
  readonly fetchFn?: YouTubeFetchFn;
}): Promise<YouTubeChannelInfo> {
  const url = validateEgressUrl(YOUTUBE_CHANNELS_URL, YOUTUBE_API_HOSTS);
  const fetchFn: YouTubeFetchFn = params.fetchFn ?? ((input, init) => fetch(input, init));
  let response: Response;
  try {
    response = await fetchFn(url.href, {
      method: "GET",
      headers: {
        authorization: `Bearer ${params.accessToken}`,
        accept: "application/json",
      },
      redirect: "error",
      credentials: "omit",
    });
  } catch {
    throw new YouTubeOAuthError("channel_lookup_failed", "YouTube channel lookup failed.");
  }
  if (!response.ok) {
    throw new YouTubeOAuthError("channel_lookup_failed", "YouTube channel lookup rejected.");
  }
  let rawJson: unknown;
  try {
    rawJson = await readBoundedJson(response);
  } catch {
    throw new YouTubeOAuthError("channel_lookup_failed", "YouTube channel response is invalid.");
  }
  const parsed = channelsResponseSchema.safeParse(rawJson);
  const first = parsed.success ? parsed.data.items?.[0] : undefined;
  if (first === undefined) {
    throw new YouTubeOAuthError("channel_lookup_failed", "No YouTube channel found for account.");
  }
  return {
    channelId: first.id,
    channelTitle: first.snippet.title,
    thumbnailUrl: first.snippet.thumbnails?.default?.url ?? null,
  };
}
