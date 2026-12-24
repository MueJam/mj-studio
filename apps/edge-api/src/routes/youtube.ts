import type { Context, Hono } from "hono";
import { z } from "zod";
import { utf8Decode } from "../auth/crypto";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { PublicRouteRule } from "../middleware/public-routes";
import type { EdgeEnv } from "../middleware/types";
import {
  buildYouTubeAuthUrl,
  exchangeYouTubeAuthCode,
  fetchYouTubeChannelInfo,
  signYouTubeOAuthState,
  verifyYouTubeOAuthState,
  type YouTubeFetchFn,
  type YouTubeOAuthConfig,
  YouTubeOAuthError,
} from "../youtube/oauth";
import {
  type IYouTubeApiClient,
  type IYouTubeRepository,
  toPublicChannelDto,
  toPublicJobDto,
} from "../youtube/ports";
import type { YouTubeTokenVault } from "../youtube/token-crypto";
import { handleYouTubeUploadChunk } from "../youtube/upload-handlers";
import {
  initiateYouTubeResumableUpload,
  proxyYouTubeUploadChunk,
  validateYouTubeUploadUrl,
  YouTubeUploadError,
} from "../youtube/upload-session";

export const YOUTUBE_PUBLIC_ROUTES: readonly PublicRouteRule[] = [];

const CHANNEL_ID_PATTERN = /^[A-Za-z0-9_-]{3,128}$/;
const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{6,64}$/;
const SECRET_REDACTION_PATTERN =
  /(?:ya29\.[A-Za-z0-9._-]+|1\/\/[A-Za-z0-9._-]+|Bearer\s+\S+|client_secret=[^&\s]+)/gi;

const disconnectSchema = z
  .object({
    channelId: z.string().regex(CHANNEL_ID_PATTERN),
  })
  .strict();

const uploadInitSchema = z
  .object({
    channelId: z.string().regex(CHANNEL_ID_PATTERN),
    projectId: z.string().uuid().optional(),
    title: z.string().trim().min(1).max(100),
    description: z.string().max(5_000).default(""),
    tags: z.array(z.string().trim().min(1).max(60)).max(50).default([]),
    privacyStatus: z.enum(["private", "unlisted", "public"]).default("private"),
    totalBytes: z
      .number()
      .int()
      .positive()
      .max(256 * 1024 * 1024 * 1024),
    contentType: z.enum(["video/mp4", "video/webm", "video/quicktime"]).default("video/mp4"),
  })
  .strict();

const uploadCompleteSchema = z
  .object({
    jobId: z.string().uuid(),
    youtubeVideoId: z.string().regex(VIDEO_ID_PATTERN),
  })
  .strict();

const uploadFailedSchema = z
  .object({
    jobId: z.string().uuid(),
    errorMessage: z.string().trim().min(1).max(500).default("Upload failed."),
  })
  .strict();

export interface YouTubeRouteDeps {
  readonly oauthConfig: YouTubeOAuthConfig;
  readonly repo: IYouTubeRepository;
  readonly tokenVault: YouTubeTokenVault;
  readonly apiClient?: IYouTubeApiClient;
  readonly fetchFn?: YouTubeFetchFn;
  readonly maxChunkBytes?: number;
  readonly consumeNonce?: (nonce: string, expiresAtMs: number) => Promise<boolean>;
  readonly nowFn?: () => number;
}

function createDefaultApiClient(fetchFn?: YouTubeFetchFn): IYouTubeApiClient {
  return {
    exchangeAuthCode: (config, code) =>
      exchangeYouTubeAuthCode({ config, code, ...(fetchFn !== undefined ? { fetchFn } : {}) }),
    fetchChannelInfo: (accessToken) =>
      fetchYouTubeChannelInfo({ accessToken, ...(fetchFn !== undefined ? { fetchFn } : {}) }),
    initiateResumableUpload: (accessToken, metadata) =>
      initiateYouTubeResumableUpload({
        accessToken,
        metadata,
        ...(fetchFn !== undefined ? { fetchFn } : {}),
      }),
    uploadChunk: (params) =>
      proxyYouTubeUploadChunk({ ...params, ...(fetchFn !== undefined ? { fetchFn } : {}) }),
  };
}

function parseJsonBody<T>(
  c: Context<EdgeEnv>,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
): T | Response {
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

function sanitizeErrorMessage(message: string): string {
  return message.replace(SECRET_REDACTION_PATTERN, "[redacted]").slice(0, 500);
}

async function handleGetAuth(c: Context<EdgeEnv>, deps: YouTubeRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const nowMs = (deps.nowFn ?? Date.now)();
  const { state, expiresAtMs } = await signYouTubeOAuthState({
    secret: deps.oauthConfig.stateSigningSecret,
    userId: ownerId,
    nowMs,
    ...(deps.oauthConfig.stateTtlMs !== undefined ? { ttlMs: deps.oauthConfig.stateTtlMs } : {}),
  });
  const authUrl = buildYouTubeAuthUrl(deps.oauthConfig, state);
  return jsonResponse(200, { authUrl, state, expiresAtMs });
}

async function verifyCallbackState(
  deps: YouTubeRouteDeps,
  stateParam: string | undefined,
  ownerId: string,
  nowMs: number,
): Promise<Response | null> {
  try {
    const payload = await verifyYouTubeOAuthState({
      secret: deps.oauthConfig.stateSigningSecret,
      state: stateParam,
      expectedUserId: ownerId,
      nowMs,
    });
    if (deps.consumeNonce !== undefined) {
      const fresh = await deps.consumeNonce(payload.nonce, payload.expMs);
      if (!fresh) {
        return jsonError(409, "oauth_state_replayed", "OAuth state has already been used.");
      }
    }
    return null;
  } catch (err) {
    if (err instanceof YouTubeOAuthError) {
      return jsonError(err.code === "state_user_mismatch" ? 403 : 400, err.code, err.message);
    }
    return jsonError(400, "invalid_state", "OAuth state verification failed.");
  }
}

async function resolveEncryptedRefreshToken(
  deps: YouTubeRouteDeps,
  ownerId: string,
  channelId: string,
  refreshToken: string | null,
): Promise<string | Response> {
  if (refreshToken !== null) {
    return deps.tokenVault.encrypt(refreshToken, {
      userId: ownerId,
      scopeId: channelId,
      purpose: "refresh_token",
    });
  }
  const existing = await deps.repo.findChannelByOwner(ownerId, channelId);
  if (existing !== null) return existing.encryptedRefreshToken;
  return jsonError(
    400,
    "missing_refresh_token",
    "Google did not return a refresh token; please re-authorize with consent.",
  );
}

async function handleGetCallback(
  c: Context<EdgeEnv>,
  deps: YouTubeRouteDeps,
  apiClient: IYouTubeApiClient,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const nowMs = (deps.nowFn ?? Date.now)();
  const stateErr = await verifyCallbackState(deps, c.req.query("state"), ownerId, nowMs);
  if (stateErr !== null) return stateErr;
  const codeParam = c.req.query("code");
  if (codeParam === undefined || codeParam.length === 0 || codeParam.length > 4_096) {
    return jsonError(400, "invalid_code", "Authorization code is missing or invalid.");
  }
  let tokens: Awaited<ReturnType<IYouTubeApiClient["exchangeAuthCode"]>>;
  let channelInfo: Awaited<ReturnType<IYouTubeApiClient["fetchChannelInfo"]>>;
  try {
    tokens = await apiClient.exchangeAuthCode(deps.oauthConfig, codeParam);
    channelInfo = await apiClient.fetchChannelInfo(tokens.accessToken);
  } catch (err) {
    return jsonError(
      502,
      err instanceof YouTubeOAuthError ? err.code : "oauth_failed",
      "Failed to complete YouTube OAuth exchange.",
    );
  }
  const encryptedRefreshToken = await resolveEncryptedRefreshToken(
    deps,
    ownerId,
    channelInfo.channelId,
    tokens.refreshToken,
  );
  if (encryptedRefreshToken instanceof Response) return encryptedRefreshToken;
  const encryptedAccessToken = await deps.tokenVault.encrypt(tokens.accessToken, {
    userId: ownerId,
    scopeId: channelInfo.channelId,
    purpose: "access_token",
  });
  const saved = await deps.repo.upsertChannel({
    ownerId,
    channelId: channelInfo.channelId,
    channelTitle: channelInfo.channelTitle,
    thumbnailUrl: channelInfo.thumbnailUrl,
    encryptedRefreshToken,
    encryptedAccessToken,
    tokenExpiresAtMs: tokens.expiresInSec !== null ? nowMs + tokens.expiresInSec * 1_000 : null,
    scope: tokens.scope,
  });
  return jsonResponse(200, { channel: toPublicChannelDto(saved) });
}

async function handleDisconnect(
  ownerId: string,
  channelId: string,
  deps: YouTubeRouteDeps,
): Promise<Response> {
  if (!CHANNEL_ID_PATTERN.test(channelId)) {
    return jsonError(404, "not_found", "Channel not found.");
  }
  const removed = await deps.repo.disconnectChannel(ownerId, channelId);
  return removed
    ? jsonResponse(200, { disconnected: true, channelId })
    : jsonError(404, "not_found", "Channel not found.");
}

async function handleUploadInit(
  c: Context<EdgeEnv>,
  deps: YouTubeRouteDeps,
  apiClient: IYouTubeApiClient,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, uploadInitSchema);
  if (body instanceof Response) return body;
  const channel = await deps.repo.findChannelByOwner(ownerId, body.channelId);
  if (channel === null || !channel.isActive) {
    return jsonError(404, "channel_not_found", "Connected YouTube channel not found.");
  }
  let accessToken: string;
  try {
    accessToken =
      channel.encryptedAccessToken !== null
        ? await deps.tokenVault.decrypt(channel.encryptedAccessToken, {
            userId: ownerId,
            scopeId: channel.channelId,
            purpose: "access_token",
          })
        : await deps.tokenVault.decrypt(channel.encryptedRefreshToken, {
            userId: ownerId,
            scopeId: channel.channelId,
            purpose: "refresh_token",
          });
  } catch {
    return jsonError(500, "token_decrypt_failed", "Failed to read channel credentials.");
  }
  let uploadUrl: string;
  try {
    uploadUrl = await apiClient.initiateResumableUpload(accessToken, {
      title: body.title,
      description: body.description,
      tags: body.tags,
      privacyStatus: body.privacyStatus,
      totalBytes: body.totalBytes,
      contentType: body.contentType,
    });
    validateYouTubeUploadUrl(uploadUrl);
  } catch (err) {
    const code = err instanceof YouTubeUploadError ? err.code : "upload_init_failed";
    return jsonError(502, code, "Failed to initiate YouTube resumable upload.");
  }
  const uploadSessionUrlEnc = await deps.tokenVault.encrypt(uploadUrl, {
    userId: ownerId,
    scopeId: channel.channelId,
    purpose: "upload_session",
  });
  const job = await deps.repo.createJob({
    ownerId,
    projectId: body.projectId ?? null,
    channelId: channel.channelId,
    title: body.title,
    description: body.description,
    tags: body.tags,
    privacyStatus: body.privacyStatus,
    uploadSessionUrlEnc,
  });
  return jsonResponse(201, { job: toPublicJobDto(job) });
}

/**
 * Registers all 9 `/api/youtube/*` endpoints behind default-deny auth and
 * strict per-tenant ownership enforcement.
 */
export function registerYouTubeRoutes(app: Hono<EdgeEnv>, deps: YouTubeRouteDeps): void {
  const apiClient = deps.apiClient ?? createDefaultApiClient(deps.fetchFn);

  app.get("/api/youtube/auth", (c) => handleGetAuth(c, deps));
  app.get("/api/youtube/callback", (c) => handleGetCallback(c, deps, apiClient));
  app.get("/api/youtube/channels", async (c) => {
    const channels = await deps.repo.listChannelsByOwner(getOwnerId(c));
    return jsonResponse(200, { channels: channels.map(toPublicChannelDto) });
  });
  app.delete("/api/youtube/channels/:channelId", (c) =>
    handleDisconnect(getOwnerId(c), c.req.param("channelId") ?? "", deps),
  );
  app.post("/api/youtube/disconnect", async (c) => {
    const body = parseJsonBody(c, disconnectSchema);
    if (body instanceof Response) return body;
    return handleDisconnect(getOwnerId(c), body.channelId, deps);
  });
  app.get("/api/youtube/jobs", async (c) => {
    const ownerId = getOwnerId(c);
    const channelIdFilter = c.req.query("channelId");
    const jobs = await deps.repo.listJobsByOwner(ownerId);
    const filtered =
      channelIdFilter === undefined
        ? jobs
        : jobs.filter((job) => job.channelId === channelIdFilter);
    return jsonResponse(200, { jobs: filtered.map(toPublicJobDto) });
  });
  app.post("/api/youtube/upload-init", (c) => handleUploadInit(c, deps, apiClient));
  app.put("/api/youtube/upload-chunk", (c) => handleYouTubeUploadChunk(c, deps, apiClient));
  app.post("/api/youtube/upload-chunk", (c) => handleYouTubeUploadChunk(c, deps, apiClient));
  app.post("/api/youtube/upload-complete", async (c) => {
    const ownerId = getOwnerId(c);
    const body = parseJsonBody(c, uploadCompleteSchema);
    if (body instanceof Response) return body;
    const completedAt = new Date((deps.nowFn ?? Date.now)()).toISOString();
    const updated = await deps.repo.markJobCompleted(
      ownerId,
      body.jobId,
      body.youtubeVideoId,
      completedAt,
    );
    if (updated === null) return jsonError(404, "not_found", "Upload job not found.");
    return jsonResponse(200, {
      job: toPublicJobDto(updated),
      videoUrl: `https://www.youtube.com/watch?v=${body.youtubeVideoId}`,
    });
  });
  app.post("/api/youtube/upload-failed", async (c) => {
    const ownerId = getOwnerId(c);
    const body = parseJsonBody(c, uploadFailedSchema);
    if (body instanceof Response) return body;
    const sanitized = sanitizeErrorMessage(body.errorMessage);
    const updated = await deps.repo.markJobFailed(ownerId, body.jobId, sanitized);
    if (updated === null) return jsonError(404, "not_found", "Upload job not found.");
    return jsonResponse(200, { job: toPublicJobDto(updated) });
  });
}
