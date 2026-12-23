/** Machine-readable error codes emitted by `@muejam/storage`. */
export type StorageErrorCode =
  | "INVALID_PATH_ID"
  | "LOCK_HELD"
  | "CORRUPT_WAL_FRAME"
  | "UNSUPPORTED_SCHEMA"
  | "QUOTA_INSUFFICIENT"
  | "BLOB_NOT_FOUND"
  | "INVALID_PROMOTION_TRANSITION"
  | "SYNC_CONFLICT"
  | "SYNC_PROTOCOL_ERROR"
  | "OPFS_UNAVAILABLE"
  | "STREAM_ABORTED"
  | "STREAM_NOT_FOUND";

/** Typed domain error for all OPFS, WAL, LRU quota, promotion, rebase, and worker operations. */
export class StorageError extends Error {
  readonly code: StorageErrorCode;

  constructor(code: StorageErrorCode, message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = "StorageError";
    this.code = code;
  }
}

export function isStorageError(value: unknown, code?: StorageErrorCode): value is StorageError {
  if (!(value instanceof StorageError)) {
    return false;
  }
  return code === undefined || value.code === code;
}

export function createAbortError(message: string): Error {
  if (typeof DOMException === "function") {
    return new DOMException(message, "AbortError");
  }
  return Object.assign(new Error(message), { name: "AbortError" });
}
