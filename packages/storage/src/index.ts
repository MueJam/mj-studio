export {
  createAbortError,
  isStorageError,
  StorageError,
  type StorageErrorCode,
} from "./errors";
export { type OpenBlobStoreParams, OpfsBlobStore } from "./opfs/blob-store";
export { BrowserOpfsAdapter } from "./opfs/browser-adapter";
export { probeWalEnvelopeHeader, type WalEnvelopeHeader } from "./opfs/cbor-probe";
export { computeCrc32 } from "./opfs/crc32";
export {
  type EvictableBlobKind,
  type LruBlobEntry,
  LruQuotaManager,
} from "./opfs/lru-quota";
export {
  type IOpfsDirectoryHandle,
  type IOpfsFileHandle,
  type IOpfsReadableFile,
  type IOpfsRoot,
  type IOpfsSyncAccessHandle,
  type IStorageQuotaProvider,
  type OpfsDirectoryEntry,
  promoteOpfsFile,
} from "./opfs/ports";
export { PromotionStore } from "./opfs/promotion-store";
export { createStagedWriteStream, type StagedWriteStreamParams } from "./opfs/staged-stream";
export {
  decodeSnapshotRecord,
  encodeSnapshotRecord,
  encodeWalFrame,
  encodeWalHeader,
  SNAPSHOT_HEADER_BYTES,
  SNAPSHOT_MAGIC_BYTES,
  type SnapshotRecord,
  scanWalBuffer,
  validateWalHeader,
  WAL_FORMAT_VERSION,
  WAL_FRAME_OVERHEAD_BYTES,
  WAL_HEADER_BYTES,
  WAL_MAGIC_BYTES,
  type WalFrameRecord,
  type WalScanResult,
} from "./opfs/wal-codec";
export {
  type OpenWalStoreParams,
  OpfsWalStore,
  type WalStoreOptions,
} from "./opfs/wal-store";
export { rebaseOnConflict } from "./sync/conflict-rebase";
export {
  type ConflictResolution,
  type ConflictResolutionMap,
  type IKernelRebaseBridge,
  type ISyncTransport,
  type LocalPendingTx,
  MAX_REBASE_ATTEMPTS,
  type RebaseConflict,
  type RebaseConflictParams,
  type RebaseConflictReason,
  type RebaseResult,
  type RemoteTxDelta,
  type SyncOutcome,
  type SyncPushResponse,
} from "./sync/rebase-types";
export { ProjectSyncClient, type SyncPendingParams } from "./sync/sync-client";
export {
  type AssetPromotionRecord,
  type BlobKind,
  type BlobWriteChunk,
  type ExportContainerExt,
  type IBlobStore,
  type IBlobWriteStream,
  type IKernelBridge,
  MAX_CBOR_ENVELOPE_BYTES,
  MAX_LRU_EVICTIONS_PER_PASS,
  MAX_OPEN_STREAMS_PER_PROJECT,
  MAX_SEMANTIC_JSON_BYTES,
  MAX_WAL_FRAMES_PER_OPEN,
  MIN_FREE_QUOTA_BYTES,
  type ProjectId,
  type PromotionState,
  type QuotaEnforceReport,
  validateAssetSha256,
  validateExportId,
  validateProjectId,
  type WalHydrationResult,
} from "./types";
export { BlobStreamRegistry } from "./worker/blob-stream-registry";
export {
  type HandledWorkerMessage,
  type StorageWorkerRequest,
  StorageWorkerRequestSchema,
  type StorageWorkerResponse,
  toOwnedArrayBuffer,
} from "./worker/protocol";
export {
  type BindStorageWorkerParams,
  bindDedicatedStorageWorker,
} from "./worker/storage.worker";
export {
  StorageWorkerHost,
  type StorageWorkerHostOptions,
} from "./worker/storage-worker-host";
