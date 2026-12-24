import { StreamingSha256 } from "./sha256";
import { AsrError, type IAsrCacheWriteHandle } from "./types";

const MAX_MODEL_DOWNLOAD_CHUNKS = 262_144;

function assertDownloadNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new AsrError("ASR_ABORTED", "Model download aborted.");
  }
}

function validateStreamChunk(
  chunk: Uint8Array,
  receivedBytes: number,
  expectedBytes: number,
  chunkCount: number,
): number {
  if (chunkCount >= MAX_MODEL_DOWNLOAD_CHUNKS) {
    throw new AsrError(
      "MODEL_CACHE_IO_ERROR",
      `Model shard stream exceeded ${MAX_MODEL_DOWNLOAD_CHUNKS} chunks.`,
    );
  }
  if (chunk.byteLength === 0) {
    throw new AsrError("MODEL_CACHE_IO_ERROR", "Model shard stream emitted an empty chunk.");
  }
  const nextBytes = receivedBytes + chunk.byteLength;
  if (nextBytes > expectedBytes) {
    throw new AsrError(
      "MODEL_SIZE_MISMATCH",
      `Model shard exceeded expectedBytes (${expectedBytes}).`,
    );
  }
  return nextBytes;
}

/** Stream a fetched shard into its temp handle with bounded reads, SHA-256, and cancel-on-error. */
export async function streamModelBodyToHandle(
  body: ReadableStream<Uint8Array>,
  handle: IAsrCacheWriteHandle,
  expectedBytes: number,
  signal?: AbortSignal,
): Promise<{ readonly bytes: number; readonly sha256: string }> {
  const reader = body.getReader();
  const hasher = new StreamingSha256();
  let receivedBytes = 0;
  try {
    for (let chunkCount = 0; chunkCount <= MAX_MODEL_DOWNLOAD_CHUNKS; chunkCount += 1) {
      assertDownloadNotAborted(signal);
      const { done, value } = await reader.read();
      if (done) {
        assertDownloadNotAborted(signal);
        return { bytes: receivedBytes, sha256: hasher.digestHex() };
      }
      receivedBytes = validateStreamChunk(value, receivedBytes, expectedBytes, chunkCount);
      hasher.update(value);
      await handle.write(value);
    }
    throw new AsrError("MODEL_CACHE_IO_ERROR", "Model shard stream exceeded chunk bound.");
  } catch (err) {
    await reader.cancel().catch(() => undefined);
    if (err instanceof AsrError) {
      throw err;
    }
    if (signal?.aborted) {
      throw new AsrError("ASR_ABORTED", "Model download aborted.", { cause: err });
    }
    throw err;
  } finally {
    reader.releaseLock();
  }
}
