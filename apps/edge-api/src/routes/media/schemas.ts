import { z } from "zod";
import { isUuid } from "../../auth/access-token";

export const PRESIGN_PUT_TTL_SEC = 900;
export const PRESIGN_GET_TTL_SEC = 300;
export const MAX_ASSET_BYTES = 5 * 1024 * 1024 * 1024;
export const MAX_SAFE_INT53 = Number.MAX_SAFE_INTEGER;
export const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;
const SHA256_BYTES_LENGTH = 32;
const BASE64_STD_REGEX = /^[A-Za-z0-9+/]{43}=$/;

export const PROMOTION_STATES = [
  "LocalOnly",
  "Hashing",
  "Uploading",
  "Verified",
  "CloudBacked",
] as const;
export type PromotionState = (typeof PROMOTION_STATES)[number];

export const ASSET_MEDIA_TYPES = ["video", "audio", "image", "vector"] as const;
export type AssetMediaType = (typeof ASSET_MEDIA_TYPES)[number];

export const ALLOWED_MEDIA_CONTENT_TYPES: Readonly<Record<AssetMediaType, readonly string[]>> = {
  video: ["video/mp4", "video/webm", "video/quicktime"],
  audio: [
    "audio/mpeg",
    "audio/wav",
    "audio/mp4",
    "audio/aac",
    "audio/ogg",
    "audio/flac",
    "audio/webm",
  ],
  image: ["image/png", "image/webp", "image/jpeg"],
  vector: ["application/json", "application/octet-stream"],
};

export function normalizeMimeEssence(raw: string | null | undefined): string {
  if (raw === null || raw === undefined) return "";
  return raw.split(";")[0]?.trim().toLowerCase() ?? "";
}

function addCustomIssue(ctx: z.RefinementCtx, path: string, message: string): void {
  ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
}

function isPresent(value: number | null | undefined): boolean {
  return value !== undefined && value !== null;
}

function validateDimensionAndDuration(
  mediaType: AssetMediaType,
  durationFlicks: number | null | undefined,
  masterW: number | null | undefined,
  masterH: number | null | undefined,
  ctx: z.RefinementCtx,
): void {
  const hasW = isPresent(masterW);
  const hasH = isPresent(masterH);
  const hasDur = isPresent(durationFlicks);
  if (mediaType === "audio") {
    if (hasW || hasH)
      addCustomIssue(ctx, "masterW", "Audio assets must not define masterW/masterH.");
    if (!hasDur) addCustomIssue(ctx, "durationFlicks", "Audio assets require durationFlicks >= 1.");
    return;
  }
  if (!hasW || !hasH) {
    addCustomIssue(ctx, "masterW", `Media type '${mediaType}' requires masterW and masterH >= 1.`);
  }
  if (mediaType === "video" && !hasDur) {
    addCustomIssue(ctx, "durationFlicks", "Video assets require durationFlicks >= 1.");
  }
}

function validateAssetMetadata(
  value: {
    readonly mediaType: AssetMediaType;
    readonly contentType: string;
    readonly durationFlicks?: number | null | undefined;
    readonly masterW?: number | null | undefined;
    readonly masterH?: number | null | undefined;
  },
  ctx: z.RefinementCtx,
): void {
  const allowedMimes = ALLOWED_MEDIA_CONTENT_TYPES[value.mediaType];
  if (!allowedMimes.includes(normalizeMimeEssence(value.contentType))) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["contentType"],
      message: `Content-Type is not allowed for mediaType '${value.mediaType}'.`,
    });
  }
  validateDimensionAndDuration(
    value.mediaType,
    value.durationFlicks,
    value.masterW,
    value.masterH,
    ctx,
  );
}

const BaseAssetRequestSchema = z
  .object({
    assetSha256: z.string().regex(SHA256_HEX_REGEX),
    mediaType: z.enum(ASSET_MEDIA_TYPES),
    sizeBytes: z.number().int().min(1).max(MAX_ASSET_BYTES),
    contentType: z.string().min(3).max(128),
    durationFlicks: z.number().int().min(1).max(MAX_SAFE_INT53).nullable().optional(),
    masterW: z.number().int().min(1).max(65_536).nullable().optional(),
    masterH: z.number().int().min(1).max(65_536).nullable().optional(),
  })
  .strict()
  .superRefine(validateAssetMetadata);

export const PresignPutRequestSchema = BaseAssetRequestSchema;
export const VerifyAssetRequestSchema = BaseAssetRequestSchema;
export type PresignPutRequest = z.infer<typeof PresignPutRequestSchema>;
export type VerifyAssetRequest = z.infer<typeof VerifyAssetRequestSchema>;

/** Builds strictly tenant+project-scoped R2 object key (`projects/{owner}/{project}/assets/{sha256}`). */
export function buildAssetR2Key(ownerId: string, projectId: string, sha256Hex: string): string {
  if (!isUuid(ownerId) || !isUuid(projectId) || !SHA256_HEX_REGEX.test(sha256Hex)) {
    throw new Error("Invalid ownerId, projectId, or assetSha256 for R2 key.");
  }
  return `projects/${ownerId.toLowerCase()}/${projectId.toLowerCase()}/assets/${sha256Hex}`;
}

/** Builds server-generated Brand Kit logo R2 key (`brand-kits/{owner}/{kit}/logo-{uuid}.{ext}`). */
export function buildLogoR2Key(
  ownerId: string,
  brandKitId: string,
  logoUuid: string,
  ext: "png" | "webp",
): string {
  if (!isUuid(ownerId) || !isUuid(brandKitId) || !isUuid(logoUuid)) {
    throw new Error("Invalid UUID for Brand Kit logo R2 key.");
  }
  return `brand-kits/${ownerId.toLowerCase()}/${brandKitId.toLowerCase()}/logo-${logoUuid.toLowerCase()}.${ext}`;
}

export function hexSha256ToBytes(sha256Hex: string): Uint8Array {
  if (!SHA256_HEX_REGEX.test(sha256Hex)) {
    throw new Error("Invalid lowercase 64-hex SHA-256 digest.");
  }
  const output = new Uint8Array(SHA256_BYTES_LENGTH);
  for (let i = 0; i < SHA256_BYTES_LENGTH; i++) {
    output[i] = Number.parseInt(sha256Hex.slice(i * 2, i * 2 + 2), 16);
  }
  return output;
}

export function hexSha256ToBase64(sha256Hex: string): string {
  const bytes = hexSha256ToBytes(sha256Hex);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64Sha256ToBytesStrict(raw: string): Uint8Array | null {
  const trimmed = raw.trim();
  if (!BASE64_STD_REGEX.test(trimmed)) return null;
  let binary: string;
  try {
    binary = atob(trimmed);
  } catch {
    return null;
  }
  if (binary.length !== SHA256_BYTES_LENGTH) return null;
  const output = new Uint8Array(SHA256_BYTES_LENGTH);
  for (let i = 0; i < SHA256_BYTES_LENGTH; i++) output[i] = binary.charCodeAt(i);
  if (btoa(binary) !== trimmed) return null;
  return output;
}
