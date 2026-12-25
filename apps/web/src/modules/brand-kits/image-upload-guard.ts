export const MAX_ACCOUNT_IMAGE_BYTES = 256 * 1024;
export const ALLOWED_IMAGE_MIMES = ["image/png", "image/webp"] as const;
export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIMES)[number];

export type ImageCheckResult =
  | { readonly ok: true; readonly mimeType: AllowedImageMime }
  | { readonly ok: false; readonly reason: "empty" | "invalid_type" | "too_large" };

/** Client-side pre-validation before server magic-byte verification (`PNG`/`WebP`, `<= 256 KiB`). */
export function validateAccountImageFile(file: {
  readonly type: string;
  readonly size: number;
}): ImageCheckResult {
  const mime = file.type.trim().toLowerCase();
  if (mime !== "image/png" && mime !== "image/webp") {
    return { ok: false, reason: "invalid_type" };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, reason: "empty" };
  }
  if (file.size > MAX_ACCOUNT_IMAGE_BYTES) {
    return { ok: false, reason: "too_large" };
  }
  return { ok: true, mimeType: mime };
}
