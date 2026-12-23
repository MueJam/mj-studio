import { StorageError } from "../errors";
import type {
  IOpfsDirectoryHandle,
  IOpfsFileHandle,
  IOpfsReadableFile,
  IOpfsRoot,
  IOpfsSyncAccessHandle,
  IStorageQuotaProvider,
  OpfsDirectoryEntry,
} from "./ports";

interface NativeSyncAccessHandle {
  read(buffer: ArrayBufferView, options?: { at?: number }): number;
  write(buffer: ArrayBufferView, options?: { at?: number }): number;
  truncate(newSize: number): void;
  getSize(): number;
  flush(): void;
  close(): void;
}

interface NativeFileHandle {
  readonly kind: "file";
  readonly name: string;
  createSyncAccessHandle(): Promise<NativeSyncAccessHandle>;
  getFile(): Promise<IOpfsReadableFile>;
  move?(newName: string): Promise<void>;
}

interface NativeDirectoryHandle {
  readonly kind: "directory";
  readonly name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<NativeDirectoryHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<NativeFileHandle>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  entries(): AsyncIterable<[string, NativeFileHandle | NativeDirectoryHandle]>;
}

function mapNativeOpfsError(error: unknown, context: string): StorageError {
  if (error instanceof StorageError) {
    return error;
  }
  const name = error instanceof Error ? error.name : "";
  if (name === "NoModificationAllowedError") {
    return new StorageError("LOCK_HELD", `OPFS handle lock held (${context}).`, { cause: error });
  }
  if (name === "NotFoundError") {
    return new StorageError("BLOB_NOT_FOUND", `OPFS entry not found (${context}).`, {
      cause: error,
    });
  }
  if (name === "QuotaExceededError") {
    return new StorageError("QUOTA_INSUFFICIENT", `OPFS quota exceeded (${context}).`, {
      cause: error,
    });
  }
  return new StorageError("OPFS_UNAVAILABLE", `OPFS operation failed (${context}).`, {
    cause: error,
  });
}

function wrapFileHandle(native: NativeFileHandle): IOpfsFileHandle {
  const wrapped: IOpfsFileHandle = {
    kind: "file",
    name: native.name,
    async createSyncAccessHandle(): Promise<IOpfsSyncAccessHandle> {
      try {
        return await native.createSyncAccessHandle();
      } catch (err) {
        throw mapNativeOpfsError(err, `createSyncAccessHandle:${native.name}`);
      }
    },
    async getFile(): Promise<IOpfsReadableFile> {
      try {
        return await native.getFile();
      } catch (err) {
        throw mapNativeOpfsError(err, `getFile:${native.name}`);
      }
    },
    ...(typeof native.move === "function"
      ? {
          async move(newName: string): Promise<void> {
            try {
              await native.move?.(newName);
            } catch (err) {
              throw mapNativeOpfsError(err, `move:${native.name}->${newName}`);
            }
          },
        }
      : {}),
  };
  return wrapped;
}

function wrapDirectoryHandle(native: NativeDirectoryHandle): IOpfsDirectoryHandle {
  return {
    kind: "directory",
    name: native.name,
    async getDirectoryHandle(name, options) {
      try {
        const dir = await native.getDirectoryHandle(
          name,
          options?.create !== undefined ? { create: options.create } : undefined,
        );
        return wrapDirectoryHandle(dir);
      } catch (err) {
        throw mapNativeOpfsError(err, `getDirectoryHandle:${name}`);
      }
    },
    async getFileHandle(name, options) {
      try {
        const file = await native.getFileHandle(
          name,
          options?.create !== undefined ? { create: options.create } : undefined,
        );
        return wrapFileHandle(file);
      } catch (err) {
        throw mapNativeOpfsError(err, `getFileHandle:${name}`);
      }
    },
    async removeEntry(name, options) {
      try {
        await native.removeEntry(
          name,
          options?.recursive !== undefined ? { recursive: options.recursive } : undefined,
        );
      } catch (err) {
        throw mapNativeOpfsError(err, `removeEntry:${name}`);
      }
    },
    async *entries(): AsyncIterable<OpfsDirectoryEntry> {
      for await (const [entryName, handle] of native.entries()) {
        if (handle.kind === "directory") {
          yield [entryName, wrapDirectoryHandle(handle)] as const;
        } else {
          yield [entryName, wrapFileHandle(handle)] as const;
        }
      }
    },
  };
}

/** Browser OPFS root + quota adapter backed by `navigator.storage`. */
export class BrowserOpfsAdapter implements IOpfsRoot, IStorageQuotaProvider {
  private rootPromise: Promise<IOpfsDirectoryHandle> | undefined;

  private async getRootDir(): Promise<IOpfsDirectoryHandle> {
    if (this.rootPromise === undefined) {
      const storage = globalThis.navigator?.storage as unknown as
        | { getDirectory?: () => Promise<NativeDirectoryHandle> }
        | undefined;
      if (typeof storage?.getDirectory !== "function") {
        throw new StorageError(
          "OPFS_UNAVAILABLE",
          "navigator.storage.getDirectory is unavailable.",
        );
      }
      this.rootPromise = storage
        .getDirectory()
        .then(wrapDirectoryHandle)
        .catch((err: unknown) => {
          this.rootPromise = undefined;
          throw mapNativeOpfsError(err, "getDirectory");
        });
    }
    return this.rootPromise;
  }

  async getDirectoryHandle(
    name: string,
    options?: { readonly create?: boolean },
  ): Promise<IOpfsDirectoryHandle> {
    const root = await this.getRootDir();
    return root.getDirectoryHandle(name, options);
  }

  async persist(): Promise<boolean> {
    const storage = globalThis.navigator?.storage as
      | { persist?: () => Promise<boolean> }
      | undefined;
    if (typeof storage?.persist !== "function") {
      return false;
    }
    try {
      return await storage.persist();
    } catch {
      return false;
    }
  }

  async estimate(): Promise<{ readonly quotaBytes: number; readonly usageBytes: number }> {
    const storage = globalThis.navigator?.storage as
      | { estimate?: () => Promise<{ quota?: number; usage?: number }> }
      | undefined;
    if (typeof storage?.estimate !== "function") {
      return { quotaBytes: 0, usageBytes: 0 };
    }
    const raw = await storage.estimate();
    const quotaBytes =
      typeof raw.quota === "number" && Number.isFinite(raw.quota) && raw.quota >= 0 ? raw.quota : 0;
    const usageBytes =
      typeof raw.usage === "number" && Number.isFinite(raw.usage) && raw.usage >= 0 ? raw.usage : 0;
    return { quotaBytes, usageBytes };
  }
}
