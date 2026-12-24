import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../auth/access-token";
import { sha256Hex, timingSafeEqualBytes, utf8Decode } from "../auth/crypto";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";
import { validateLogoImageBytes } from "./brand-kits/image-magic";
import * as S from "./media";
import { secondsToFlicks } from "./project-compat";

export const MAX_DIRECT_UPLOAD_BYTES = 50 * 1024 * 1024;
const MAX_READ_ITERS = 1_024;
const CORP = {
  "Cache-Control": "no-store",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "X-Content-Type-Options": "nosniff",
} as const;
export interface UploadCompatDeps extends S.MediaHandlerDeps {
  readonly maxDirectUploadBytes?: number;
}
const posInt = (max: number) => z.number().int().min(1).max(max).nullable().optional();
const DirectJsonSchema = z
  .object({
    projectId: z.string().uuid(),
    mediaType: z.enum(S.ASSET_MEDIA_TYPES).optional(),
    contentType: z.string().min(3).max(128),
    dataBase64: z.string().min(1),
    durationFlicks: posInt(S.MAX_SAFE_INT53),
    durationSec: z.number().positive().optional(),
    masterW: posInt(65_536),
    masterH: posInt(65_536),
  })
  .strict();
type Dims = { readonly widthPx?: number; readonly heightPx?: number };
type DirectPayload = Exclude<ReturnType<typeof extractJsonUpload>, Response>;

const uJson = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORP },
  });
const uErr = (status: number, code: string, message: string, extra?: Record<string, unknown>) =>
  uJson(status, { error: { code, message }, ...(extra ?? {}) });
const tooLarge = () => uErr(413, "payload_too_large", "Upload exceeds limit.");

function parseRawJson(c: Context<EdgeEnv>): Record<string, unknown> | Response {
  if (!isJsonContentType(c.req.header("content-type")))
    return uErr(415, "unsupported_media_type", "Expected JSON.");
  try {
    const raw = JSON.parse(utf8Decode(getValidatedBodyBytes(c))) as unknown;
    return raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : uErr(400, "invalid_request", "Expected JSON object.");
  } catch {
    return uErr(400, "invalid_json", "Invalid JSON.");
  }
}

async function resolveAssetOp<T extends { readonly assetSha256: string }>(
  c: Context<EdgeEnv>,
  deps: UploadCompatDeps,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
) {
  const ownerId = getOwnerId(c);
  const raw = parseRawJson(c);
  if (raw instanceof Response) return raw;
  const { projectId, ...rest } = raw;
  if (typeof projectId !== "string" || !isUuid(projectId))
    return uErr(400, "invalid_request", "Bad projectId.");
  const parsed = schema.safeParse(rest);
  if (!parsed.success) return uErr(400, "invalid_request", "Invalid body.");
  if (!(await deps.repo.projectExistsForOwner(projectId, ownerId)))
    return uErr(404, "not_found", "Not found.");
  const existing = await deps.repo.findAssetBySha256(ownerId, projectId, parsed.data.assetSha256);
  const r2Key = S.buildAssetR2Key(ownerId, projectId, parsed.data.assetSha256);
  return { ownerId, projectId, req: parsed.data, existing, r2Key };
}

const safeDelete = (s: S.IObjectStorageAdapter, key: string) =>
  s.deleteObject(key).catch(() => undefined);
const failOrphan = async (s: S.IObjectStorageAdapter, key: string, code: string, msg: string) => {
  await safeDelete(s, key);
  return uErr(409, code, msg, { promotionState: "LocalOnly" });
};

async function handleUploadPresign(c: Context<EdgeEnv>, deps: UploadCompatDeps): Promise<Response> {
  const ctx = await resolveAssetOp<S.PresignPutRequest>(c, deps, S.PresignPutRequestSchema);
  if (ctx instanceof Response) return ctx;
  const { existing: asset, r2Key, req } = ctx;
  if (asset) return uJson(200, { alreadyUploaded: true, promotionState: "CloudBacked", asset });
  const { url: uploadUrl, ...rest } = await deps.storage.presignPut({
    key: r2Key,
    contentType: S.normalizeMimeEssence(req.contentType),
    contentLength: req.sizeBytes,
    checksumSha256Base64: S.hexSha256ToBase64(req.assetSha256),
    ttlSec: S.PRESIGN_PUT_TTL_SEC,
    nowMs: (deps.nowFn ?? Date.now)(),
  });
  return uJson(200, {
    alreadyUploaded: false,
    promotionState: "Uploading",
    uploadUrl,
    ...rest,
    r2Key,
  });
}

async function verifyHeadMatches(
  s: S.IObjectStorageAdapter,
  key: string,
  req: S.VerifyAssetRequest,
) {
  const head = await s.headObject(key);
  if (head === null)
    return uErr(409, "object_not_found", "Object not found.", { promotionState: "LocalOnly" });
  if (head.contentLength !== req.sizeBytes)
    return failOrphan(s, key, "size_mismatch", "Size mismatch.");
  const mime = S.normalizeMimeEssence(req.contentType);
  if (head.contentType !== null && S.normalizeMimeEssence(head.contentType) !== mime) {
    return failOrphan(s, key, "content_type_mismatch", "MIME mismatch.");
  }
  const sha = head.checksumSha256Base64
    ? S.base64Sha256ToBytesStrict(head.checksumSha256Base64)
    : null;
  return sha && timingSafeEqualBytes(sha, S.hexSha256ToBytes(req.assetSha256))
    ? null
    : failOrphan(s, key, "hash_mismatch", "SHA-256 mismatch.");
}

function respondExistingVerified(ex: S.ProjectAssetRecord, req: S.VerifyAssetRequest): Response {
  const same =
    ex.mediaType === req.mediaType &&
    ex.sizeBytes === req.sizeBytes &&
    ex.durationFlicks === (req.durationFlicks ?? null) &&
    ex.masterW === (req.masterW ?? null) &&
    ex.masterH === (req.masterH ?? null);
  return same
    ? uJson(200, { promotionState: "CloudBacked", asset: ex })
    : uErr(409, "asset_metadata_conflict", "Metadata conflict.", { promotionState: "CloudBacked" });
}

async function handleUploadComplete(c: Context<EdgeEnv>, deps: UploadCompatDeps) {
  const ctx = await resolveAssetOp<S.VerifyAssetRequest>(c, deps, S.VerifyAssetRequestSchema);
  if (ctx instanceof Response) return ctx;
  if (ctx.existing) return respondExistingVerified(ctx.existing, ctx.req);
  const err = await verifyHeadMatches(deps.storage, ctx.r2Key, ctx.req);
  if (err) return err;
  const { projectId, ownerId, r2Key, req: r } = ctx;
  const saved = await deps.repo.insertVerifiedAsset({
    projectId,
    ownerId,
    sha256: r.assetSha256,
    r2Key,
    mediaType: r.mediaType,
    durationFlicks: r.durationFlicks ?? null,
    masterW: r.masterW ?? null,
    masterH: r.masterH ?? null,
    sizeBytes: r.sizeBytes,
  });
  return uJson(200, { promotionState: "CloudBacked", asset: saved });
}

const ascii = (b: Uint8Array, s: number, n: number) => String.fromCharCode(...b.subarray(s, s + n));
const isEbml = (b: Uint8Array) =>
  b.byteLength >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;

function startsWithMarkup(b: Uint8Array): boolean {
  let i = b.byteLength >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 3 : 0;
  while (
    i < Math.min(b.byteLength, 64) &&
    (b[i] === 0x20 || b[i] === 0x09 || b[i] === 0x0a || b[i] === 0x0d)
  )
    i += 1;
  return i < b.byteLength && b[i] === 0x3c;
}

function isIsoBmff(b: Uint8Array, boxes: readonly string[]): boolean {
  if (b.byteLength < 8 || startsWithMarkup(b)) return false;
  const size = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0, false);
  return size >= 8 && size <= b.byteLength && boxes.includes(ascii(b, 4, 4));
}
const isMp4OrAdts = (b: Uint8Array) =>
  isIsoBmff(b, ["ftyp"]) || (b.byteLength >= 2 && b[0] === 0xff && ((b[1] ?? 0) & 0xf6) === 0xf0);
const AUDIO_MAGIC: Readonly<Record<string, (b: Uint8Array) => boolean>> = {
  "audio/wav": (b) => b.byteLength >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WAVE",
  "audio/mpeg": (b) =>
    b.byteLength >= 3 &&
    (ascii(b, 0, 3) === "ID3" || (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0)),
  "audio/ogg": (b) => b.byteLength >= 4 && ascii(b, 0, 4) === "OggS",
  "audio/flac": (b) => b.byteLength >= 4 && ascii(b, 0, 4) === "fLaC",
  "audio/mp4": isMp4OrAdts,
  "audio/aac": isMp4OrAdts,
  "audio/webm": isEbml,
};

function checkImageMagic(mime: string, b: Uint8Array, maxBytes: number): Dims | Response {
  if (mime !== "image/png" && mime !== "image/webp") {
    return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
      ? {}
      : uErr(400, "invalid_media_bytes", "Image magic mismatch.");
  }
  const r = validateLogoImageBytes(b, mime, maxBytes);
  return r.ok
    ? { widthPx: r.widthPx, heightPx: r.heightPx }
    : uErr(r.code === "image_too_large" ? 413 : 400, r.code, r.message);
}

function validateDirectMagic(
  kind: S.AssetMediaType,
  mime: string,
  b: Uint8Array,
  maxBytes: number,
): Dims | Response {
  if (startsWithMarkup(b)) return uErr(400, "svg_or_markup_rejected", "Markup rejected.");
  if (kind === "image") return checkImageMagic(mime, b, maxBytes);
  if (kind === "audio")
    return AUDIO_MAGIC[mime]?.(b) ? {} : uErr(400, "invalid_media_bytes", "Bad audio.");
  if (kind === "video") {
    const ok =
      mime === "video/webm" ? isEbml(b) : isIsoBmff(b, ["ftyp", "moov", "mdat", "wide", "free"]);
    return ok ? {} : uErr(400, "invalid_media_bytes", "Bad video.");
  }
  return {};
}

function decodeBoundedBase64(raw: string, maxBytes: number): Uint8Array | Response {
  const s = raw.trim();
  if (!s || s.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s))
    return uErr(400, "invalid_body", "Bad base64.");
  try {
    const bin = atob(s);
    if (!bin) return uErr(400, "invalid_body", "Empty upload.");
    return bin.length > maxBytes ? tooLarge() : Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  } catch {
    return uErr(400, "invalid_body", "Bad base64.");
  }
}

function resolveMediaType(mime: string, req: S.AssetMediaType | undefined, audioOnly: boolean) {
  const k = req ?? S.ASSET_MEDIA_TYPES.find((t) => S.ALLOWED_MEDIA_CONTENT_TYPES[t].includes(mime));
  const ok = k && (!audioOnly || k === "audio") && S.ALLOWED_MEDIA_CONTENT_TYPES[k].includes(mime);
  return ok ? k : uErr(415, "unsupported_media_type", "Unsupported media type.");
}

async function drainStreamBounded(body: ReadableStream<Uint8Array>, maxBytes: number) {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (let i = 0; i < MAX_READ_ITERS; i++) {
      const { done, value } = await reader.read();
      if (done) {
        const out = new Uint8Array(total);
        let off = 0;
        for (const ch of chunks) {
          out.set(ch, off);
          off += ch.byteLength;
        }
        return out;
      }
      total += value.byteLength;
      if (total > maxBytes) break;
      chunks.push(value);
    }
    await reader.cancel();
    return tooLarge();
  } finally {
    reader.releaseLock();
  }
}

async function readRawBytesBounded(c: Context<EdgeEnv>, maxBytes: number) {
  const cached = c.get("validatedJsonBytes") as Uint8Array | undefined;
  if (cached) return cached.byteLength > maxBytes ? tooLarge() : cached;
  if (Number(c.req.header("content-length") ?? "0") > maxBytes) return tooLarge();
  return c.req.raw.body ? drainStreamBounded(c.req.raw.body, maxBytes) : new Uint8Array(0);
}

function resolveDuration(
  df: number | null | undefined,
  ds: number | undefined,
  kind: S.AssetMediaType,
) {
  if (df != null) return df;
  if (ds === undefined) return kind === "audio" || kind === "video" ? 1 : null;
  try {
    const f = secondsToFlicks(ds);
    return f >= 1 ? f : uErr(400, "invalid_duration", "durationSec must be > 0.");
  } catch {
    return uErr(400, "invalid_duration", "Invalid durationSec.");
  }
}

function extractJsonUpload(c: Context<EdgeEnv>, maxBytes: number, audioOnly: boolean) {
  const raw = parseRawJson(c);
  if (raw instanceof Response) return raw;
  const parsed = DirectJsonSchema.safeParse(raw);
  if (!parsed.success) return uErr(400, "invalid_request", "Invalid request body.");
  const d = parsed.data;
  const mime = S.normalizeMimeEssence(d.contentType);
  const mediaType = resolveMediaType(mime, d.mediaType, audioOnly);
  if (mediaType instanceof Response) return mediaType;
  const bytes = decodeBoundedBase64(d.dataBase64, maxBytes);
  if (bytes instanceof Response) return bytes;
  const durationFlicks = resolveDuration(d.durationFlicks, d.durationSec, mediaType);
  if (durationFlicks instanceof Response) return durationFlicks;
  return {
    projectId: d.projectId,
    mediaType,
    mime,
    bytes,
    durationFlicks,
    masterW: d.masterW,
    masterH: d.masterH,
  };
}

async function extractBinaryUpload(c: Context<EdgeEnv>, maxBytes: number, audioOnly: boolean) {
  const projectId = c.req.query("projectId") ?? "";
  if (!isUuid(projectId)) return uErr(400, "invalid_request", "projectId query param required.");
  const mime = S.normalizeMimeEssence(c.req.header("content-type"));
  const mediaType = resolveMediaType(mime, undefined, audioOnly);
  if (mediaType instanceof Response) return mediaType;
  const bytes = await readRawBytesBounded(c, maxBytes);
  if (bytes instanceof Response) return bytes;
  if (bytes.byteLength === 0) return uErr(400, "empty_upload", "Upload body is empty.");
  const durationFlicks = mediaType === "audio" || mediaType === "video" ? 1 : null;
  return { projectId, mediaType, mime, bytes, durationFlicks, masterW: null, masterH: null };
}

const respondUploaded = (status: number, asset: S.ProjectAssetRecord) =>
  uJson(status, {
    promotionState: "CloudBacked",
    asset,
    assetUrl: `/api/asset-proxy?assetId=${asset.id}`,
    ...(asset.mediaType === "audio" ? { audioUrl: `/api/audio?assetId=${asset.id}` } : {}),
  });

async function storeDirectAsset(
  deps: UploadCompatDeps,
  ownerId: string,
  p: DirectPayload,
  dims: Dims,
) {
  const { projectId, mediaType, mime, bytes, durationFlicks } = p;
  const sha256 = await sha256Hex(bytes);
  const existing = await deps.repo.findAssetBySha256(ownerId, projectId, sha256);
  if (existing !== null) return respondUploaded(200, existing);
  const r2Key = S.buildAssetR2Key(ownerId, projectId, sha256);
  await deps.storage.putObject({
    key: r2Key,
    bytes,
    contentType: mime,
    cacheControl: "private, max-age=300",
  });
  try {
    const isAudio = mediaType === "audio";
    const asset = await deps.repo.insertVerifiedAsset({
      projectId,
      ownerId,
      sha256,
      r2Key,
      mediaType,
      durationFlicks,
      masterW: isAudio ? null : (p.masterW ?? dims.widthPx ?? 1),
      masterH: isAudio ? null : (p.masterH ?? dims.heightPx ?? 1),
      sizeBytes: bytes.byteLength,
    });
    return respondUploaded(201, asset);
  } catch (err) {
    await safeDelete(deps.storage, r2Key);
    throw err;
  }
}

async function handleDirectUpload(c: Context<EdgeEnv>, deps: UploadCompatDeps, audioOnly: boolean) {
  const ownerId = getOwnerId(c);
  const maxBytes = deps.maxDirectUploadBytes ?? MAX_DIRECT_UPLOAD_BYTES;
  const p = isJsonContentType(c.req.header("content-type"))
    ? extractJsonUpload(c, maxBytes, audioOnly)
    : await extractBinaryUpload(c, maxBytes, audioOnly);
  if (p instanceof Response) return p;
  if (!(await deps.repo.projectExistsForOwner(p.projectId, ownerId)))
    return uErr(404, "not_found", "Not found.");
  const magic = validateDirectMagic(p.mediaType, p.mime, p.bytes, maxBytes);
  return magic instanceof Response ? magic : storeDirectAsset(deps, ownerId, p, magic);
}

/** Registers Studio upload compatibility endpoints over tenant-scoped Wasabi storage. */
export function registerUploadCompatRoutes(app: Hono<EdgeEnv>, deps: UploadCompatDeps): void {
  app.post("/api/upload/presign", (c) => handleUploadPresign(c, deps));
  app.post("/api/upload/complete", (c) => handleUploadComplete(c, deps));
  app.post("/api/upload", (c) => handleDirectUpload(c, deps, false));
  app.post("/api/project/upload-asset", (c) => handleDirectUpload(c, deps, false));
  app.post("/api/project/upload-audio", (c) => handleDirectUpload(c, deps, true));
}
