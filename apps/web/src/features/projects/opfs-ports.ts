export interface OpfsWritableFileStream {
  write(data: Uint8Array | string): Promise<void>;
  close(): Promise<void>;
  abort?(): Promise<void>;
}

export interface OpfsReadableFile {
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}

export interface OpfsFileHandle {
  getFile(): Promise<OpfsReadableFile>;
  createWritable(): Promise<OpfsWritableFileStream>;
}

export interface OpfsDirectoryHandleLike {
  getDirectoryHandle(
    name: string,
    options?: { readonly create?: boolean },
  ): Promise<OpfsDirectoryHandleLike>;
  getFileHandle(name: string, options?: { readonly create?: boolean }): Promise<OpfsFileHandle>;
  removeEntry(name: string, options?: { readonly recursive?: boolean }): Promise<void>;
  entries?(): AsyncIterable<[string, OpfsDirectoryHandleLike | OpfsFileHandle]>;
}

interface StorageManagerWithDirectory {
  getDirectory?: () => Promise<OpfsDirectoryHandleLike>;
}

export async function getBrowserOpfsRoot(): Promise<OpfsDirectoryHandleLike> {
  const storage = (globalThis.navigator as { storage?: StorageManagerWithDirectory } | undefined)
    ?.storage;
  if (typeof storage?.getDirectory !== "function") {
    throw new Error("OPFS is unavailable in this browser.");
  }
  return storage.getDirectory();
}

export function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error.name === "NotFoundError" || error.name === "TypeMismatchError")
  );
}
