import { createHostAllowlist, validateEgressUrl } from "../egress/url-policy";
import type { YouTubeFetchFn } from "./oauth";

export const YOUTUBE_UPLOAD_INIT_URL =
  "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";

export const YOUTUBE_UPLOAD_HOSTS: ReadonlySet<string> = createHostAllowlist([
  "www.googleapis.com",
  "upload.youtube.com",
]);

export const DEFAULT_MAX_UPLOAD_CHUNK_BYTES = 16 * 1024 * 1024;
/**
 * Recommended route-level upload chunk body cap. Note: global `json-body-limit.ts`
 * caps `/api/*` at 256 KiB; if raising the limit for `/api/youtube/upload-chunk`,
 * keep it bounded to at most `YOUTUBE_UPLOAD_CHUNK_MAX_BYTES`.
 */
export const YOUTUBE_UPLOAD_CHUNK_MAX_BYTES = DEFAULT_MAX_UPLOAD_CHUNK_BYTES;
const CONTENT_RANGE_PATTERN = /^bytes (\d+)-(\d+)\/(\d+)$/;

function toOwnedArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export type YouTubeUploadErrorCode =
  | "invalid_upload_url"
  | "invalid_content_range"
  | "chunk_too_large"
  | "upload_init_failed"
  | "upload_chunk_failed";

export class YouTubeUploadError extends Error {
  readonly code: YouTubeUploadErrorCode;

  constructor(code: YouTubeUploadErrorCode, message: string) {
    super(message);
    this.name = "YouTubeUploadError";
    this.code = code;
  }
}

export interface ParsedContentRange {
  readonly startByte: number;
  readonly endByte: number;
  readonly totalBytes: number;
  readonly chunkBytes: number;
}

export interface YouTubeUploadMetadata {
  readonly title: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly privacyStatus: "private" | "unlisted" | "public";
  readonly totalBytes: number;
  readonly contentType: string;
}

export interface YouTubeChunkProxyResult {
  readonly status: number;
  readonly rangeHeader: string | null;
  readonly youtubeVideoId: string | null;
  readonly completed: boolean;
}

/**
 * Validates that a YouTube resumable upload URL is HTTPS, has no credentials
 * or custom port, is not a literal IP/local host, and targets an allowlisted
 * Google YouTube upload host.
 */
export function validateYouTubeUploadUrl(rawUrl: string): URL {
  try {
    return validateEgressUrl(rawUrl, YOUTUBE_UPLOAD_HOSTS);
  } catch {
    throw new YouTubeUploadError(
      "invalid_upload_url",
      "Upload URL is not an allowlisted HTTPS YouTube upload endpoint.",
    );
  }
}

export function parseContentRangeHeader(
  rawHeader: string | undefined,
  maxChunkBytes: number = DEFAULT_MAX_UPLOAD_CHUNK_BYTES,
): ParsedContentRange {
  if (rawHeader === undefined) {
    throw new YouTubeUploadError("invalid_content_range", "Content-Range header is required.");
  }
  const match = CONTENT_RANGE_PATTERN.exec(rawHeader.trim());
  if (match === null) {
    throw new YouTubeUploadError("invalid_content_range", "Content-Range header is malformed.");
  }
  const startByte = Number(match[1]);
  const endByte = Number(match[2]);
  const totalBytes = Number(match[3]);
  if (
    !Number.isSafeInteger(startByte) ||
    !Number.isSafeInteger(endByte) ||
    !Number.isSafeInteger(totalBytes) ||
    totalBytes <= 0 ||
    startByte < 0 ||
    endByte < startByte ||
    endByte >= totalBytes
  ) {
    throw new YouTubeUploadError("invalid_content_range", "Content-Range bounds are invalid.");
  }
  const chunkBytes = endByte - startByte + 1;
  if (chunkBytes > maxChunkBytes) {
    throw new YouTubeUploadError("chunk_too_large", "Upload chunk exceeds maximum allowed size.");
  }
  return { startByte, endByte, totalBytes, chunkBytes };
}

export async function initiateYouTubeResumableUpload(params: {
  readonly accessToken: string;
  readonly metadata: YouTubeUploadMetadata;
  readonly fetchFn?: YouTubeFetchFn;
}): Promise<string> {
  const initUrl = validateYouTubeUploadUrl(YOUTUBE_UPLOAD_INIT_URL);
  const fetchFn: YouTubeFetchFn = params.fetchFn ?? ((input, init) => fetch(input, init));
  let response: Response;
  try {
    response = await fetchFn(initUrl.href, {
      method: "POST",
      headers: {
        authorization: `Bearer ${params.accessToken}`,
        "content-type": "application/json; charset=utf-8",
        "x-upload-content-length": String(params.metadata.totalBytes),
        "x-upload-content-type": params.metadata.contentType,
      },
      body: JSON.stringify({
        snippet: {
          title: params.metadata.title,
          description: params.metadata.description,
          tags: params.metadata.tags,
        },
        status: {
          privacyStatus: params.metadata.privacyStatus,
        },
      }),
      redirect: "error",
      credentials: "omit",
    });
  } catch {
    throw new YouTubeUploadError("upload_init_failed", "YouTube upload init request failed.");
  }
  if (!response.ok) {
    throw new YouTubeUploadError("upload_init_failed", "YouTube upload init rejected.");
  }
  const location = response.headers.get("location");
  if (location === null || location.length === 0) {
    throw new YouTubeUploadError("upload_init_failed", "YouTube did not return an upload URL.");
  }
  return validateYouTubeUploadUrl(location).href;
}

export async function proxyYouTubeUploadChunk(params: {
  readonly uploadUrl: string;
  readonly chunkBytes: Uint8Array;
  readonly contentRange: string;
  readonly contentType: string;
  readonly maxChunkBytes?: number;
  readonly fetchFn?: YouTubeFetchFn;
}): Promise<YouTubeChunkProxyResult> {
  const validatedUrl = validateYouTubeUploadUrl(params.uploadUrl);
  const maxChunkBytes = params.maxChunkBytes ?? DEFAULT_MAX_UPLOAD_CHUNK_BYTES;
  const parsedRange = parseContentRangeHeader(params.contentRange, maxChunkBytes);
  if (params.chunkBytes.byteLength !== parsedRange.chunkBytes) {
    throw new YouTubeUploadError(
      "invalid_content_range",
      "Chunk byte length does not match Content-Range header.",
    );
  }
  const fetchFn: YouTubeFetchFn = params.fetchFn ?? ((input, init) => fetch(input, init));
  let response: Response;
  try {
    response = await fetchFn(validatedUrl.href, {
      method: "PUT",
      headers: {
        "content-type": params.contentType,
        "content-length": String(params.chunkBytes.byteLength),
        "content-range": params.contentRange,
      },
      body: toOwnedArrayBuffer(params.chunkBytes),
      redirect: "error",
      credentials: "omit",
    });
  } catch {
    throw new YouTubeUploadError("upload_chunk_failed", "YouTube chunk upload request failed.");
  }
  if (response.status === 308) {
    return {
      status: 308,
      rangeHeader: response.headers.get("range"),
      youtubeVideoId: null,
      completed: false,
    };
  }
  if (response.status === 200 || response.status === 201) {
    const youtubeVideoId = await extractVideoIdFromResponse(response);
    return {
      status: response.status,
      rangeHeader: null,
      youtubeVideoId,
      completed: true,
    };
  }
  throw new YouTubeUploadError("upload_chunk_failed", "YouTube chunk upload rejected.");
}

async function extractVideoIdFromResponse(response: Response): Promise<string | null> {
  try {
    const json = (await response.json()) as unknown;
    if (json !== null && typeof json === "object" && "id" in json) {
      const id = (json as { id?: unknown }).id;
      if (typeof id === "string" && id.length > 0 && id.length <= 64) return id;
    }
  } catch {
    // Non-JSON completion body is acceptable; videoId may be finalized via upload-complete.
  }
  return null;
}
