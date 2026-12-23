import { createAbortError, isStorageError, StorageError } from "../errors";
import type { BlobWriteChunk, IBlobWriteStream } from "../types";
import { type IOpfsDirectoryHandle, type IOpfsSyncAccessHandle, promoteOpfsFile } from "./ports";

type StagedStreamState = "open" | "committing" | "committed" | "aborted";

export interface StagedWriteStreamParams {
  readonly dir: IOpfsDirectoryHandle;
  readonly tmpName: string;
  readonly finalName: string;
  readonly onCommitted?: (sizeBytes: number) => Promise<void>;
}

interface StreamContext {
  readonly accessHandle: IOpfsSyncAccessHandle;
  state: StagedStreamState;
  handleClosed: boolean;
  tmpRemoved: boolean;
}

function closeHandleOnce(ctx: StreamContext): void {
  if (!ctx.handleClosed) {
    ctx.handleClosed = true;
    ctx.accessHandle.close();
  }
}

function createWriteSink(ctx: StreamContext): WritableStream<BlobWriteChunk> {
  return new WritableStream<BlobWriteChunk>({
    write(chunk) {
      if (ctx.state !== "open" || ctx.handleClosed) {
        throw createAbortError("Blob write stream is closed or aborted.");
      }
      if (!Number.isSafeInteger(chunk.position) || chunk.position < 0) {
        throw new StorageError("CORRUPT_WAL_FRAME", `Invalid chunk position ${chunk.position}.`);
      }
      ctx.accessHandle.write(chunk.data, { at: chunk.position });
    },
    abort() {
      ctx.state = "aborted";
      closeHandleOnce(ctx);
    },
  });
}

/**
 * Creates a crash-safe OPFS `.tmp` write stream that truncates any leftover `.tmp` bytes on open
 * and supports idempotent `abort()` even while a `WritableStreamDefaultWriter` is locked.
 */
export async function createStagedWriteStream(
  params: StagedWriteStreamParams,
): Promise<IBlobWriteStream> {
  const tmpFile = await params.dir.getFileHandle(params.tmpName, { create: true });
  const accessHandle = await tmpFile.createSyncAccessHandle();
  try {
    accessHandle.truncate(0);
  } catch (err) {
    accessHandle.close();
    throw err;
  }

  const ctx: StreamContext = {
    accessHandle,
    state: "open",
    handleClosed: false,
    tmpRemoved: false,
  };
  const writable = createWriteSink(ctx);

  return {
    writable,
    async commit(): Promise<void> {
      if (ctx.state !== "open") {
        throw new StorageError("STREAM_ABORTED", `Cannot commit stream in state '${ctx.state}'.`);
      }
      ctx.state = "committing";
      let sizeBytes = 0;
      try {
        sizeBytes = ctx.accessHandle.getSize();
        ctx.accessHandle.flush();
      } finally {
        closeHandleOnce(ctx);
      }
      await promoteOpfsFile(params.dir, params.tmpName, params.finalName);
      ctx.tmpRemoved = true;
      if (params.onCommitted !== undefined) {
        await params.onCommitted(sizeBytes);
      }
      ctx.state = "committed";
    },
    async abort(): Promise<void> {
      if (ctx.state === "committed" || ctx.tmpRemoved) {
        return;
      }
      ctx.state = "aborted";
      closeHandleOnce(ctx);
      try {
        await params.dir.removeEntry(params.tmpName);
      } catch (err) {
        if (!isStorageError(err, "BLOB_NOT_FOUND")) {
          throw err;
        }
      }
      ctx.tmpRemoved = true;
    },
  };
}
