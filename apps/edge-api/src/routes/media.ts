import type { Context, Hono } from "hono";
import { isUuid } from "../auth/access-token";
import { timingSafeEqualBytes, utf8Decode } from "../auth/crypto";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";
import type { IMediaRepository, ProjectAssetRecord } from "./media/repository";
import {
  base64Sha256ToBytesStrict,
  buildAssetR2Key,
  hexSha256ToBase64,
  hexSha256ToBytes,
  normalizeMimeEssence,
  PRESIGN_GET_TTL_SEC,
  PRESIGN_PUT_TTL_SEC,
  type PresignPutRequest,
  PresignPutRequestSchema,
  type VerifyAssetRequest,
  VerifyAssetRequestSchema,
} from "./media/schemas";
import type { IObjectStorageAdapter } from "./media/wasabi-adapter";

export * from "./media/repository";
export * from "./media/schemas";
export * from "./media/sigv4";
export * from "./media/wasabi-adapter";

export interface MediaHandlerDeps {
  readonly repo: IMediaRepository;
  readonly storage: IObjectStorageAdapter;
  readonly nowFn?: () => number;
}

export interface MediaHandlers {
  presignPut(c: Context<EdgeEnv>): Promise<Response>;
  verifyAsset(c: Context<EdgeEnv>): Promise<Response>;
  presignGet(c: Context<EdgeEnv>): Promise<Response>;
  deleteAsset(c: Context<EdgeEnv>): Promise<Response>;
}

const CORP_HEADERS = {
  "Cache-Control": "no-store",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "X-Content-Type-Options": "nosniff",
} as const;

function mediaJson(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORP_HEADERS },
  });
}

function mediaError(
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>,
): Response {
  return mediaJson(status, { error: { code, message }, ...(extra ?? {}) });
}

function parseJsonRequest<T>(
  c: Context<EdgeEnv>,
  schema: { safeParse(input: unknown): { success: true; data: T } | { success: false } },
): { readonly ok: true; readonly data: T } | { readonly ok: false; readonly response: Response } {
  if (!isJsonContentType(c.req.header("content-type"))) {
    return {
      ok: false,
      response: mediaError(415, "unsupported_media_type", "Expected application/json body."),
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(utf8Decode(getValidatedBodyBytes(c)));
  } catch {
    return {
      ok: false,
      response: mediaError(400, "invalid_json", "Request body is not valid JSON."),
    };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, response: mediaError(400, "invalid_request", "Request body is invalid.") };
  }
  return { ok: true, data: parsed.data };
}

function assetMetadataMatches(existing: ProjectAssetRecord, req: VerifyAssetRequest): boolean {
  return (
    existing.mediaType === req.mediaType &&
    existing.sizeBytes === req.sizeBytes &&
    existing.durationFlicks === (req.durationFlicks ?? null) &&
    existing.masterW === (req.masterW ?? null) &&
    existing.masterH === (req.masterH ?? null)
  );
}

async function bestEffortDelete(storage: IObjectStorageAdapter, key: string): Promise<void> {
  try {
    await storage.deleteObject(key);
  } catch {
    // Cleanup failures on unverified orphans must not mask the primary 409 response.
  }
}

async function handlePresignPut(c: Context<EdgeEnv>, deps: MediaHandlerDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const projectId = c.req.param("projectId") ?? "";
  if (!isUuid(projectId)) return mediaError(404, "not_found", "Project not found.");
  const parsed = parseJsonRequest<PresignPutRequest>(c, PresignPutRequestSchema);
  if (!parsed.ok) return parsed.response;
  const exists = await deps.repo.projectExistsForOwner(projectId, ownerId);
  if (!exists) return mediaError(404, "not_found", "Project not found.");

  // Strictly tenant+project-scoped lookup: zero cross-tenant hash-oracle disclosure.
  const existing = await deps.repo.findAssetBySha256(ownerId, projectId, parsed.data.assetSha256);
  if (existing !== null) {
    return mediaJson(200, {
      alreadyUploaded: true,
      promotionState: "CloudBacked",
      asset: existing,
    });
  }

  const r2Key = buildAssetR2Key(ownerId, projectId, parsed.data.assetSha256);
  const nowMs = deps.nowFn !== undefined ? deps.nowFn() : Date.now();
  const presigned = await deps.storage.presignPut({
    key: r2Key,
    contentType: normalizeMimeEssence(parsed.data.contentType),
    contentLength: parsed.data.sizeBytes,
    checksumSha256Base64: hexSha256ToBase64(parsed.data.assetSha256),
    ttlSec: PRESIGN_PUT_TTL_SEC,
    nowMs,
  });
  return mediaJson(200, {
    alreadyUploaded: false,
    promotionState: "Uploading",
    uploadUrl: presigned.url,
    method: presigned.method,
    requiredHeaders: presigned.requiredHeaders,
    expiresAtMs: presigned.expiresAtMs,
    r2Key,
  });
}

async function verifyHeadAndCleanOrphan(
  storage: IObjectStorageAdapter,
  r2Key: string,
  req: VerifyAssetRequest,
): Promise<Response | null> {
  const head = await storage.headObject(r2Key);
  if (head === null) {
    return mediaError(409, "object_not_found", "Uploaded object was not found in storage.", {
      promotionState: "LocalOnly",
    });
  }
  if (head.contentLength !== req.sizeBytes) {
    await bestEffortDelete(storage, r2Key);
    return mediaError(409, "size_mismatch", "Uploaded object size does not match declaration.", {
      promotionState: "LocalOnly",
    });
  }
  const expectedMime = normalizeMimeEssence(req.contentType);
  if (head.contentType !== null && normalizeMimeEssence(head.contentType) !== expectedMime) {
    await bestEffortDelete(storage, r2Key);
    return mediaError(409, "content_type_mismatch", "Uploaded object content type mismatch.", {
      promotionState: "LocalOnly",
    });
  }
  // Fail closed when checksum header is missing or does not match declared SHA-256.
  const actualSha =
    head.checksumSha256Base64 !== null
      ? base64Sha256ToBytesStrict(head.checksumSha256Base64)
      : null;
  const expectedSha = hexSha256ToBytes(req.assetSha256);
  if (actualSha === null || !timingSafeEqualBytes(actualSha, expectedSha)) {
    await bestEffortDelete(storage, r2Key);
    return mediaError(409, "hash_mismatch", "Uploaded object SHA-256 checksum mismatch.", {
      promotionState: "LocalOnly",
    });
  }
  return null;
}

function respondExistingAsset(existing: ProjectAssetRecord, req: VerifyAssetRequest): Response {
  if (assetMetadataMatches(existing, req)) {
    return mediaJson(200, { promotionState: "CloudBacked", asset: existing });
  }
  return mediaError(
    409,
    "asset_metadata_conflict",
    "Verified asset already exists with different metadata.",
    { promotionState: "CloudBacked" },
  );
}

async function handleVerifyAsset(c: Context<EdgeEnv>, deps: MediaHandlerDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const projectId = c.req.param("projectId") ?? "";
  if (!isUuid(projectId)) return mediaError(404, "not_found", "Project not found.");
  const parsed = parseJsonRequest<VerifyAssetRequest>(c, VerifyAssetRequestSchema);
  if (!parsed.ok) return parsed.response;
  if (!(await deps.repo.projectExistsForOwner(projectId, ownerId))) {
    return mediaError(404, "not_found", "Project not found.");
  }
  // Check DB FIRST so a stale mismatched retry NEVER deletes a live CloudBacked R2 object.
  const existing = await deps.repo.findAssetBySha256(ownerId, projectId, parsed.data.assetSha256);
  if (existing !== null) return respondExistingAsset(existing, parsed.data);

  const r2Key = buildAssetR2Key(ownerId, projectId, parsed.data.assetSha256);
  const verifyError = await verifyHeadAndCleanOrphan(deps.storage, r2Key, parsed.data);
  if (verifyError !== null) return verifyError;
  const saved = await deps.repo.insertVerifiedAsset({
    projectId,
    ownerId,
    sha256: parsed.data.assetSha256,
    r2Key,
    mediaType: parsed.data.mediaType,
    durationFlicks: parsed.data.durationFlicks ?? null,
    masterW: parsed.data.masterW ?? null,
    masterH: parsed.data.masterH ?? null,
    sizeBytes: parsed.data.sizeBytes,
  });
  return mediaJson(200, { promotionState: "CloudBacked", asset: saved });
}

async function handlePresignGet(c: Context<EdgeEnv>, deps: MediaHandlerDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const assetId = c.req.param("assetId") ?? "";
  if (!isUuid(assetId)) return mediaError(404, "not_found", "Asset not found.");
  const asset = await deps.repo.findAssetById(ownerId, assetId);
  if (asset === null) return mediaError(404, "not_found", "Asset not found.");
  const nowMs = deps.nowFn !== undefined ? deps.nowFn() : Date.now();
  const presigned = await deps.storage.presignGet({
    key: asset.r2Key,
    ttlSec: PRESIGN_GET_TTL_SEC,
    nowMs,
  });
  return mediaJson(200, {
    downloadUrl: presigned.url,
    expiresAtMs: presigned.expiresAtMs,
    asset,
  });
}

async function handleDeleteAsset(c: Context<EdgeEnv>, deps: MediaHandlerDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const assetId = c.req.param("assetId") ?? "";
  if (!isUuid(assetId)) return mediaError(404, "not_found", "Asset not found.");
  const deleted = await deps.repo.deleteAsset(ownerId, assetId);
  if (deleted === null) return mediaError(404, "not_found", "Asset not found.");
  await bestEffortDelete(deps.storage, deleted.r2Key);
  return mediaJson(200, { deleted: true, assetId: deleted.id });
}

export function createMediaHandlers(deps: MediaHandlerDeps): MediaHandlers {
  return {
    presignPut: (c) => handlePresignPut(c, deps),
    verifyAsset: (c) => handleVerifyAsset(c, deps),
    presignGet: (c) => handlePresignGet(c, deps),
    deleteAsset: (c) => handleDeleteAsset(c, deps),
  };
}

export function registerMediaRoutes(app: Hono<EdgeEnv>, deps: MediaHandlerDeps): void {
  const handlers = createMediaHandlers(deps);
  app.post("/api/media/projects/:projectId/assets/presign-put", handlers.presignPut);
  app.post("/api/media/projects/:projectId/assets/verify", handlers.verifyAsset);
  app.get("/api/media/assets/:assetId/presign-get", handlers.presignGet);
  app.delete("/api/media/assets/:assetId", handlers.deleteAsset);
}
