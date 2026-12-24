import type { Context } from "hono";
import { isUuid } from "../auth/access-token";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";
import type { IYouTubeApiClient, IYouTubeRepository } from "./ports";
import type { YouTubeTokenVault } from "./token-crypto";
import {
  DEFAULT_MAX_UPLOAD_CHUNK_BYTES,
  parseContentRangeHeader,
  validateYouTubeUploadUrl,
  YOUTUBE_UPLOAD_CHUNK_MAX_BYTES,
  YouTubeUploadError,
} from "./upload-session";

export { YOUTUBE_UPLOAD_CHUNK_MAX_BYTES };

const MAX_CHUNK_READ_ITERATIONS = 8_192;

async function readChunkBytesBounded(
  c: Context<EdgeEnv>,
  maxChunkBytes: number,
): Promise<Uint8Array | Response> {
  const validated = c.get("validatedJsonBytes") as Uint8Array | undefined;
  if (validated !== undefined) return validated;
  const body = c.req.raw.body;
  if (body === null) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    for (let i = 0; i < MAX_CHUNK_READ_ITERATIONS; i++) {
      const step = await reader.read();
      if (step.done) break;
      totalBytes += step.value.byteLength;
      if (totalBytes > maxChunkBytes) {
        await reader.cancel().catch(() => {});
        return jsonError(413, "chunk_too_large", "Upload chunk exceeds maximum allowed size.");
      }
      chunks.push(step.value);
    }
    const out = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  } finally {
    reader.releaseLock();
  }
}

export interface YouTubeUploadHandlerDeps {
  readonly repo: IYouTubeRepository;
  readonly tokenVault: YouTubeTokenVault;
  readonly maxChunkBytes?: number;
}

async function resolveOwnedUploadTarget(
  ownerId: string,
  jobId: string,
  deps: YouTubeUploadHandlerDeps,
): Promise<{ readonly jobId: string; readonly uploadUrl: string } | Response> {
  const job = await deps.repo.findJobByIdForOwner(ownerId, jobId);
  if (job === null || job.uploadSessionUrlEnc === null) {
    return jsonError(404, "not_found", "Upload job not found.");
  }
  try {
    const decryptedUrl = await deps.tokenVault.decrypt(job.uploadSessionUrlEnc, {
      userId: ownerId,
      scopeId: job.channelId,
      purpose: "upload_session",
    });
    return { jobId: job.id, uploadUrl: validateYouTubeUploadUrl(decryptedUrl).href };
  } catch {
    return jsonError(403, "invalid_upload_url", "Stored upload session URL is invalid.");
  }
}

function parseChunkRangeOrError(
  contentRange: string | undefined,
  maxChunkBytes: number,
): ReturnType<typeof parseContentRangeHeader> | Response {
  try {
    return parseContentRangeHeader(contentRange, maxChunkBytes);
  } catch (err) {
    const status = err instanceof YouTubeUploadError && err.code === "chunk_too_large" ? 413 : 400;
    const code = err instanceof YouTubeUploadError ? err.code : "invalid_content_range";
    return jsonError(status, code, "Invalid Content-Range header.");
  }
}

async function forwardChunkToYouTube(params: {
  readonly ownerId: string;
  readonly target: { readonly jobId: string; readonly uploadUrl: string };
  readonly chunkBytes: Uint8Array;
  readonly contentRange: string;
  readonly contentType: string;
  readonly endByte: number;
  readonly totalBytes: number;
  readonly deps: YouTubeUploadHandlerDeps;
  readonly apiClient: IYouTubeApiClient;
}): Promise<Response> {
  try {
    const result = await params.apiClient.uploadChunk({
      uploadUrl: params.target.uploadUrl,
      chunkBytes: params.chunkBytes,
      contentRange: params.contentRange,
      contentType: params.contentType,
    });
    const pct = Math.min(100, Math.round(((params.endByte + 1) / params.totalBytes) * 100));
    await params.deps.repo.updateJobProgress(
      params.ownerId,
      params.target.jobId,
      result.completed ? "processing" : "uploading",
      pct,
    );
    return jsonResponse(result.completed ? 200 : 308, {
      jobId: params.target.jobId,
      completed: result.completed,
      progressPct: pct,
      rangeHeader: result.rangeHeader,
      youtubeVideoId: result.youtubeVideoId,
    });
  } catch {
    return jsonError(502, "upload_chunk_failed", "Failed to proxy upload chunk to YouTube.");
  }
}

export async function handleYouTubeUploadChunk(
  c: Context<EdgeEnv>,
  deps: YouTubeUploadHandlerDeps,
  apiClient: IYouTubeApiClient,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const jobId = c.req.header("x-youtube-job-id") ?? c.req.query("jobId") ?? "";
  if (!isUuid(jobId)) return jsonError(400, "invalid_job_id", "A valid jobId is required.");
  const contentRange = c.req.header("content-range") ?? "";
  const maxChunkBytes = deps.maxChunkBytes ?? DEFAULT_MAX_UPLOAD_CHUNK_BYTES;
  const parsedRange = parseChunkRangeOrError(contentRange, maxChunkBytes);
  if (parsedRange instanceof Response) return parsedRange;
  const target = await resolveOwnedUploadTarget(ownerId, jobId, deps);
  if (target instanceof Response) return target;
  const chunkBytes = await readChunkBytesBounded(c, maxChunkBytes);
  if (chunkBytes instanceof Response) return chunkBytes;
  if (chunkBytes.byteLength !== parsedRange.chunkBytes) {
    return jsonError(400, "invalid_content_range", "Chunk length does not match Content-Range.");
  }
  return forwardChunkToYouTube({
    ownerId,
    target,
    chunkBytes,
    contentRange,
    contentType: c.req.header("content-type") ?? "application/octet-stream",
    endByte: parsedRange.endByte,
    totalBytes: parsedRange.totalBytes,
    deps,
    apiClient,
  });
}
