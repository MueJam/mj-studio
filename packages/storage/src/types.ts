import { type AssetSha256, assetSha256 } from "@muejam/sdk";
import { StorageError } from "./errors";

declare const PROJECT_ID_BRAND: unique symbol;

/** Validated OPFS-safe project identifier (`^[a-zA-Z0-9_-]{1,128}$`). */
export type ProjectId = string & { readonly [PROJECT_ID_BRAND]: true };

/** Minimum free OPFS quota target (`2 GiB`) before LRU eviction runs (`SRS §6`). */
export const MIN_FREE_QUOTA_BYTES = 2 * 1024 * 1024 * 1024;

/** Maximum canonical CBOR WAL envelope or snapshot byte length (`16 MiB`, matches Rust `MAX_CBOR_BYTES`). */
export const MAX_CBOR_ENVELOPE_BYTES = 16 * 1024 * 1024;

/** Maximum cached semantic ASR JSON byte length (`16 MiB`). */
export const MAX_SEMANTIC_JSON_BYTES = 16 * 1024 * 1024;

/** Maximum WAL frames scanned during a single cold-open hydration (`Power of 10`). */
export const MAX_WAL_FRAMES_PER_OPEN = 100_000;

/** Maximum LRU evictions executed in a single quota enforcement pass (`Power of 10`). */
export const MAX_LRU_EVICTIONS_PER_PASS = 4_096;

/** Maximum concurrent open streaming blob handles per project. */
export const MAX_OPEN_STREAMS_PER_PROJECT = 16;

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const SHA256_LOWER_HEX_REGEX = /^[0-9a-f]{64}$/;

/** Validates a project ID against OPFS path traversal and length caps. */
export function validateProjectId(raw: string): ProjectId {
  if (!SAFE_ID_REGEX.test(raw)) {
    throw new StorageError("INVALID_PATH_ID", `Invalid projectId '${raw}'.`);
  }
  return raw as ProjectId;
}

/** Validates an export identifier against OPFS path traversal and length caps. */
export function validateExportId(raw: string): string {
  if (!SAFE_ID_REGEX.test(raw)) {
    throw new StorageError("INVALID_PATH_ID", `Invalid exportId '${raw}'.`);
  }
  return raw;
}

/** Validates a lowercase 64-hex SHA-256 asset digest before OPFS path construction. */
export function validateAssetSha256(raw: string): AssetSha256 {
  if (!SHA256_LOWER_HEX_REGEX.test(raw)) {
    throw new StorageError("INVALID_PATH_ID", `Invalid assetSha256 '${raw}'.`);
  }
  return assetSha256(raw);
}

/** Categories of files managed under `/opfs/projects/<projectId>/`. */
export type BlobKind = "original" | "proxy" | "peaks" | "semantic" | "export";

/** Supported export container file extensions (`T-018`). */
export type ExportContainerExt = "mp4" | "webm";

/** Explicit OPFS -> R2 promotion state machine (`REQ-DATA-02`, `T-027` seam). */
export type PromotionState = "LocalOnly" | "Hashing" | "Uploading" | "Verified" | "CloudBacked";

/** Durable cloud-promotion status record persisted in `promotion-index.json`. */
export interface AssetPromotionRecord {
  readonly assetSha256: AssetSha256;
  readonly state: PromotionState;
  readonly updatedAtMs: number;
  readonly r2Key?: string;
  readonly lastError?: string;
}

/** Random-access chunk payload structurally identical to `ProxyStreamChunk` (`T-012`). */
export interface BlobWriteChunk {
  readonly type: "write";
  readonly data: Uint8Array;
  readonly position: number;
}

/** Streaming OPFS write session structurally identical to `IProxyWriteStream` (`T-012`, `T-018`). */
export interface IBlobWriteStream {
  readonly writable: WritableStream<BlobWriteChunk>;
  commit(): Promise<void>;
  abort(): Promise<void>;
}

/** Result emitted by `LruQuotaManager.enforceQuotaBudget()`. */
export interface QuotaEnforceReport {
  readonly freeBytesBefore: number;
  readonly freeBytesAfter: number;
  readonly minFreeBytes: number;
  readonly evictedCount: number;
  readonly evictedBytes: number;
  readonly evictedKeys: readonly string[];
}

/**
 * Dependency-inversion blob storage port (`REQ-DATA-01/02`).
 * Structurally assignable to `IIngestBlobStore` (`hasProxy`, `openProxyStream`, `writePeaks`)
 * without `@muejam/storage` importing `@muejam/media-engine`.
 */
export interface IBlobStore {
  hasOriginal(assetSha256: string): Promise<boolean>;
  writeOriginal(assetSha256: string, bytes: Uint8Array): Promise<void>;
  readOriginal(assetSha256: string): Promise<Uint8Array>;
  readOriginalSlice(
    assetSha256: string,
    offsetBytes: number,
    lengthBytes: number,
  ): Promise<Uint8Array>;

  hasProxy(assetSha256: string): Promise<boolean>;
  openProxyStream(assetSha256: string): Promise<IBlobWriteStream>;
  readProxy(assetSha256: string): Promise<Uint8Array>;

  hasPeaks(assetSha256: string): Promise<boolean>;
  writePeaks(assetSha256: string, mjpkBytes: Uint8Array): Promise<void>;
  readPeaks(assetSha256: string): Promise<Uint8Array>;

  hasSemantic(assetSha256: string): Promise<boolean>;
  writeSemanticJson(assetSha256: string, jsonText: string): Promise<void>;
  readSemanticJson(assetSha256: string): Promise<string>;

  openExportStream(exportId: string, ext: ExportContainerExt): Promise<IBlobWriteStream>;

  pinAsset(assetSha256: string): void;
  unpinAsset(assetSha256: string): void;
  enforceQuotaBudget(minFreeBytes?: number): Promise<QuotaEnforceReport>;

  getPromotionState(assetSha256: string): AssetPromotionRecord;
  transitionPromotionState(
    assetSha256: string,
    nextState: PromotionState,
    detail?: { readonly r2Key?: string; readonly errorMessage?: string },
  ): Promise<AssetPromotionRecord>;
}

/** Narrow Rust/WASM kernel bridge consumed by `OpfsWalStore` (`T-008` `WasmTimelineKernel` seam). */
export interface IKernelBridge {
  loadSnapshotCbor(bytes: Uint8Array): void;
  replayWalEnvelopeCbor(bytes: Uint8Array): string;
  canonicalSnapshotCbor(): Uint8Array;
  validateWalEnvelopeCbor(bytes: Uint8Array): Uint8Array;
  snapshotRev(): number;
  docHashHex(): string;
}

/** Telemetry returned by `OpfsWalStore.hydrate()` proving `<= 250 ms` cold open (`REQ-PERF-08`). */
export interface WalHydrationResult {
  readonly snapshotLoaded: boolean;
  readonly recoveredFromTmpSnapshot: boolean;
  readonly baseRev: number;
  readonly currentRev: number;
  readonly replayedCount: number;
  readonly skippedCompactedCount: number;
  readonly truncatedTailBytes: number;
  readonly hydratedMs: number;
  readonly docHashHex: string;
}
