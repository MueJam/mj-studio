import { StorageError } from "../errors";

/** Minimal Web OPFS `FileSystemSyncAccessHandle` port owned exclusively by the Storage Worker. */
export interface IOpfsSyncAccessHandle {
  read(buffer: ArrayBufferView, options?: { readonly at?: number }): number;
  write(buffer: ArrayBufferView, options?: { readonly at?: number }): number;
  truncate(newSizeBytes: number): void;
  getSize(): number;
  flush(): void;
  close(): void;
}

/** Read-only file snapshot metadata & content returned by `IOpfsFileHandle.getFile()`. */
export interface IOpfsReadableFile {
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** Minimal Web OPFS `FileSystemFileHandle` port (`move()` is optional for Safari/Firefox parity). */
export interface IOpfsFileHandle {
  readonly kind: "file";
  readonly name: string;
  createSyncAccessHandle(): Promise<IOpfsSyncAccessHandle>;
  getFile(): Promise<IOpfsReadableFile>;
  move?(newName: string): Promise<void>;
}

/** Directory entry union returned by `IOpfsDirectoryHandle.entries()`. */
export type OpfsDirectoryEntry =
  | readonly [string, IOpfsFileHandle]
  | readonly [string, IOpfsDirectoryHandle];

/** Minimal Web OPFS `FileSystemDirectoryHandle` port. */
export interface IOpfsDirectoryHandle {
  readonly kind: "directory";
  readonly name: string;
  getDirectoryHandle(
    name: string,
    options?: { readonly create?: boolean },
  ): Promise<IOpfsDirectoryHandle>;
  getFileHandle(name: string, options?: { readonly create?: boolean }): Promise<IOpfsFileHandle>;
  removeEntry(name: string, options?: { readonly recursive?: boolean }): Promise<void>;
  entries(): AsyncIterable<OpfsDirectoryEntry>;
}

/** Root OPFS directory provider (`navigator.storage.getDirectory()`). */
export interface IOpfsRoot {
  getDirectoryHandle(
    name: string,
    options?: { readonly create?: boolean },
  ): Promise<IOpfsDirectoryHandle>;
}

/** Storage quota & persistence provider (`navigator.storage.persist()` / `estimate()`). */
export interface IStorageQuotaProvider {
  persist(): Promise<boolean>;
  estimate(): Promise<{ readonly quotaBytes: number; readonly usageBytes: number }>;
}

const PROMOTE_COPY_CHUNK_BYTES = 1024 * 1024;
const MAX_PROMOTE_CHUNKS = 65_536;

/**
 * Atomically promotes a closed `.tmp` file to `finalName` inside `dir`.
 * Uses Chromium's native `FileSystemFileHandle.move()` when available and falls back to
 * buffered `SyncAccessHandle` copy + `flush()` + `close()` + `removeEntry(tmpName)` on Safari/Firefox.
 */
export async function promoteOpfsFile(
  dir: IOpfsDirectoryHandle,
  tmpName: string,
  finalName: string,
): Promise<void> {
  const tmpFile = await dir.getFileHandle(tmpName, { create: false });
  if (typeof tmpFile.move === "function") {
    await tmpFile.move(finalName);
    return;
  }

  const finalFile = await dir.getFileHandle(finalName, { create: true });
  const srcHandle = await tmpFile.createSyncAccessHandle();
  let dstHandle: IOpfsSyncAccessHandle | undefined;
  try {
    dstHandle = await finalFile.createSyncAccessHandle();
    const totalBytes = srcHandle.getSize();
    dstHandle.truncate(0);
    const chunkBuf = new Uint8Array(Math.min(PROMOTE_COPY_CHUNK_BYTES, Math.max(1, totalBytes)));
    let offsetBytes = 0;
    let chunks = 0;
    while (offsetBytes < totalBytes) {
      if (chunks >= MAX_PROMOTE_CHUNKS) {
        throw new StorageError("CORRUPT_WAL_FRAME", `promoteOpfsFile exceeded max chunk bound.`);
      }
      const remainingBytes = totalBytes - offsetBytes;
      const view =
        remainingBytes < chunkBuf.byteLength ? chunkBuf.subarray(0, remainingBytes) : chunkBuf;
      const readBytes = srcHandle.read(view, { at: offsetBytes });
      if (readBytes <= 0) {
        break;
      }
      dstHandle.write(view.subarray(0, readBytes), { at: offsetBytes });
      offsetBytes += readBytes;
      chunks += 1;
    }
    dstHandle.flush();
  } finally {
    if (dstHandle !== undefined) {
      dstHandle.close();
    }
    srcHandle.close();
  }
  await dir.removeEntry(tmpName);
}
