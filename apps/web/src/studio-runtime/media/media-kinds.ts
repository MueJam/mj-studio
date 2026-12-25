export const MEDIA_DRAG_MIME = "application/x-muejam-media";

export type ImportableMediaKind = "video" | "image" | "audio";

export const MAX_IMPORT_FILE_BYTES = 256 * 1024 * 1024;
export const MAX_IMPORT_BATCH_FILES = 8;
export const FALLBACK_MEDIA_DURATION_FLICKS = 5 * 705_600_000;

const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov", "m4v", "mkv"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "m4a", "aac", "wav", "ogg", "opus", "flac", "webm"]);
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif", "avif"]);

function extensionOf(fileName: string): string {
  const index = fileName.lastIndexOf(".");
  return index < 0 ? "" : fileName.slice(index + 1).toLowerCase();
}

export function detectImportableKind(file: File): ImportableMediaKind | null {
  const mime = file.type.toLowerCase();
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("image/")) return "image";
  const extension = extensionOf(file.name);
  if (IMAGE_EXTENSIONS.has(extension)) return "image";
  if (AUDIO_EXTENSIONS.has(extension) && extension !== "webm") return "audio";
  if (VIDEO_EXTENSIONS.has(extension)) return "video";
  if (extension === "webm") return "video";
  return null;
}

export function titleFromFileName(fileName: string): string {
  const base = fileName
    .replace(/\.[^.]+$/, "")
    .trim()
    .slice(0, 48);
  return base.length > 0 ? base : "Imported clip";
}

export async function computeAssetDigestHex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource);
  const view = new Uint8Array(digest);
  let hex = "";
  for (const byte of view) hex += byte.toString(16).padStart(2, "0");
  return hex;
}
