import { StorageError } from "../../src/errors";
import type {
  IOpfsDirectoryHandle,
  IOpfsFileHandle,
  IOpfsReadableFile,
  IOpfsRoot,
  IOpfsSyncAccessHandle,
  IStorageQuotaProvider,
  OpfsDirectoryEntry,
} from "../../src/opfs/ports";

interface MemFileNode {
  readonly kind: "file";
  bytes: Uint8Array;
  locked: boolean;
}

interface MemDirNode {
  readonly kind: "directory";
  readonly children: Map<string, MemFileNode | MemDirNode>;
}

export interface InMemoryOpfsOptions {
  readonly supportsMove?: boolean;
  readonly quotaBytes?: number;
  readonly usageBytes?: number;
  readonly persistGranted?: boolean;
}

class MemorySyncAccessHandle implements IOpfsSyncAccessHandle {
  private closed = false;

  constructor(private readonly node: MemFileNode) {}

  private assertOpen(): void {
    if (this.closed) {
      throw new StorageError("OPFS_UNAVAILABLE", "SyncAccessHandle is closed.");
    }
  }

  read(buffer: ArrayBufferView, options?: { readonly at?: number }): number {
    this.assertOpen();
    const at = options?.at ?? 0;
    if (at < 0 || at >= this.node.bytes.byteLength) {
      return 0;
    }
    const dst = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    const available = this.node.bytes.byteLength - at;
    const toCopy = Math.min(dst.byteLength, available);
    dst.set(this.node.bytes.subarray(at, at + toCopy), 0);
    return toCopy;
  }

  write(buffer: ArrayBufferView, options?: { readonly at?: number }): number {
    this.assertOpen();
    const at = options?.at ?? 0;
    if (at < 0) {
      throw new StorageError("CORRUPT_WAL_FRAME", "Negative OPFS write offset.");
    }
    const src = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    const end = at + src.byteLength;
    if (end > this.node.bytes.byteLength) {
      const next = new Uint8Array(end);
      next.set(this.node.bytes, 0);
      this.node.bytes = next;
    }
    this.node.bytes.set(src, at);
    return src.byteLength;
  }

  truncate(newSizeBytes: number): void {
    this.assertOpen();
    if (newSizeBytes < 0) {
      throw new StorageError("CORRUPT_WAL_FRAME", "Negative OPFS truncate size.");
    }
    if (newSizeBytes === this.node.bytes.byteLength) {
      return;
    }
    const next = new Uint8Array(newSizeBytes);
    next.set(this.node.bytes.subarray(0, Math.min(newSizeBytes, this.node.bytes.byteLength)), 0);
    this.node.bytes = next;
  }

  getSize(): number {
    this.assertOpen();
    return this.node.bytes.byteLength;
  }

  flush(): void {
    this.assertOpen();
  }

  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.node.locked = false;
  }
}

function makeFileHandle(
  parentDir: MemDirNode,
  name: string,
  node: MemFileNode,
  supportsMove: boolean,
): IOpfsFileHandle {
  const base: IOpfsFileHandle = {
    kind: "file",
    name,
    async createSyncAccessHandle(): Promise<IOpfsSyncAccessHandle> {
      if (node.locked) {
        throw new StorageError("LOCK_HELD", `Exclusive OPFS lock already held on '${name}'.`);
      }
      node.locked = true;
      return new MemorySyncAccessHandle(node);
    },
    async getFile(): Promise<IOpfsReadableFile> {
      const snapshot = node.bytes.slice();
      return {
        size: snapshot.byteLength,
        async arrayBuffer(): Promise<ArrayBuffer> {
          return snapshot.buffer;
        },
      };
    },
    ...(supportsMove
      ? {
          async move(newName: string): Promise<void> {
            if (node.locked) {
              throw new StorageError("LOCK_HELD", `Cannot move locked file '${name}'.`);
            }
            const existing = parentDir.children.get(newName);
            if (existing?.kind === "file" && existing.locked) {
              throw new StorageError("LOCK_HELD", `Cannot overwrite locked file '${newName}'.`);
            }
            parentDir.children.delete(name);
            parentDir.children.set(newName, node);
          },
        }
      : {}),
  };
  return base;
}

function makeDirHandle(
  name: string,
  dirNode: MemDirNode,
  supportsMove: boolean,
): IOpfsDirectoryHandle {
  return {
    kind: "directory",
    name,
    async getDirectoryHandle(childName, options) {
      const existing = dirNode.children.get(childName);
      if (existing !== undefined) {
        if (existing.kind !== "directory") {
          throw new StorageError("OPFS_UNAVAILABLE", `'${childName}' is a file, not a directory.`);
        }
        return makeDirHandle(childName, existing, supportsMove);
      }
      if (!options?.create) {
        throw new StorageError("BLOB_NOT_FOUND", `Directory '${childName}' not found.`);
      }
      const created: MemDirNode = { kind: "directory", children: new Map() };
      dirNode.children.set(childName, created);
      return makeDirHandle(childName, created, supportsMove);
    },
    async getFileHandle(childName, options) {
      const existing = dirNode.children.get(childName);
      if (existing !== undefined) {
        if (existing.kind !== "file") {
          throw new StorageError("OPFS_UNAVAILABLE", `'${childName}' is a directory, not a file.`);
        }
        return makeFileHandle(dirNode, childName, existing, supportsMove);
      }
      if (!options?.create) {
        throw new StorageError("BLOB_NOT_FOUND", `File '${childName}' not found.`);
      }
      const created: MemFileNode = { kind: "file", bytes: new Uint8Array(0), locked: false };
      dirNode.children.set(childName, created);
      return makeFileHandle(dirNode, childName, created, supportsMove);
    },
    async removeEntry(childName) {
      const existing = dirNode.children.get(childName);
      if (existing === undefined) {
        throw new StorageError("BLOB_NOT_FOUND", `Entry '${childName}' not found.`);
      }
      if (existing.kind === "file" && existing.locked) {
        throw new StorageError("LOCK_HELD", `Cannot remove locked file '${childName}'.`);
      }
      dirNode.children.delete(childName);
    },
    async *entries(): AsyncIterable<OpfsDirectoryEntry> {
      for (const [childName, child] of dirNode.children.entries()) {
        if (child.kind === "directory") {
          yield [childName, makeDirHandle(childName, child, supportsMove)] as const;
        } else {
          yield [childName, makeFileHandle(dirNode, childName, child, supportsMove)] as const;
        }
      }
    },
  };
}

/** Deterministic in-memory OPFS + quota simulator for Vitest. */
export class InMemoryOpfsRoot implements IOpfsRoot, IStorageQuotaProvider {
  private readonly rootNode: MemDirNode = { kind: "directory", children: new Map() };
  private readonly supportsMove: boolean;
  quotaBytes: number;
  usageBytes: number;
  persistGranted: boolean;
  persistCallCount = 0;
  estimateCallCount = 0;

  constructor(options?: InMemoryOpfsOptions) {
    this.supportsMove = options?.supportsMove ?? true;
    this.quotaBytes = options?.quotaBytes ?? 10 * 1024 * 1024 * 1024;
    this.usageBytes = options?.usageBytes ?? 0;
    this.persistGranted = options?.persistGranted ?? true;
  }

  async getDirectoryHandle(
    name: string,
    options?: { readonly create?: boolean },
  ): Promise<IOpfsDirectoryHandle> {
    const rootHandle = makeDirHandle("", this.rootNode, this.supportsMove);
    return rootHandle.getDirectoryHandle(name, options);
  }

  async persist(): Promise<boolean> {
    this.persistCallCount += 1;
    return this.persistGranted;
  }

  async estimate(): Promise<{ readonly quotaBytes: number; readonly usageBytes: number }> {
    this.estimateCallCount += 1;
    return { quotaBytes: this.quotaBytes, usageBytes: this.usageBytes };
  }

  /** Direct test hook to inject arbitrary/corrupt bytes into a path (e.g., torn WAL write). */
  setRawFile(pathSegments: readonly string[], bytes: Uint8Array): void {
    let dir = this.rootNode;
    for (let i = 0; i < pathSegments.length - 1; i += 1) {
      const seg = pathSegments[i] ?? "";
      const existing = dir.children.get(seg);
      if (existing?.kind === "directory") {
        dir = existing;
      } else {
        const next: MemDirNode = { kind: "directory", children: new Map() };
        dir.children.set(seg, next);
        dir = next;
      }
    }
    const fileName = pathSegments[pathSegments.length - 1] ?? "";
    dir.children.set(fileName, { kind: "file", bytes: bytes.slice(), locked: false });
  }

  /** Direct test hook to inspect exact bytes stored at a path without opening handles. */
  getRawFile(pathSegments: readonly string[]): Uint8Array | undefined {
    let cur: MemDirNode | MemFileNode = this.rootNode;
    for (const seg of pathSegments) {
      if (cur.kind !== "directory") {
        return undefined;
      }
      const next = cur.children.get(seg);
      if (next === undefined) {
        return undefined;
      }
      cur = next;
    }
    return cur.kind === "file" ? cur.bytes.slice() : undefined;
  }

  /** Returns the count of currently locked SyncAccessHandles across the entire simulated OPFS tree. */
  countLockedHandles(): number {
    const stack: MemDirNode[] = [this.rootNode];
    let locked = 0;
    for (let dir = stack.pop(); dir !== undefined; dir = stack.pop()) {
      locked += collectDirLocks(dir, stack);
    }
    return locked;
  }
}

function collectDirLocks(dir: MemDirNode, stack: MemDirNode[]): number {
  let count = 0;
  for (const child of dir.children.values()) {
    if (child.kind === "directory") {
      stack.push(child);
    } else if (child.locked) {
      count += 1;
    }
  }
  return count;
}
