import { isStorageError, StorageError } from "../errors";
import type { IKernelBridge, ProjectId, WalHydrationResult } from "../types";
import {
  type IOpfsDirectoryHandle,
  type IOpfsRoot,
  type IOpfsSyncAccessHandle,
  type IStorageQuotaProvider,
  promoteOpfsFile,
} from "./ports";
import {
  decodeSnapshotRecord,
  encodeSnapshotRecord,
  encodeWalFrame,
  encodeWalHeader,
  hexToBytes32,
  probeWalEnvelopeHeader,
  type SnapshotRecord,
  scanWalBuffer,
  WAL_HEADER_BYTES,
  type WalFrameRecord,
} from "./wal-codec";

const PROJECTS_ROOT_DIR = "projects";
const WAL_FILE_NAME = "strata.wal";
const SNAPSHOT_FILE_NAME = "snapshot.bin";
const SNAPSHOT_TMP_NAME = "snapshot.tmp";
const SYNCED_SNAPSHOT_FILE_NAME = "synced-snapshot.bin";
const SYNCED_SNAPSHOT_TMP_NAME = "synced-snapshot.tmp";

const DEFAULT_MAX_WAL_RECORDS_BEFORE_COMPACT = 128;
const DEFAULT_MAX_WAL_BYTES_BEFORE_COMPACT = 4 * 1024 * 1024;

export interface WalStoreOptions {
  readonly maxWalRecordsBeforeCompact?: number;
  readonly maxWalBytesBeforeCompact?: number;
}

export interface OpenWalStoreParams {
  readonly root: IOpfsRoot;
  readonly quotaProvider: IStorageQuotaProvider;
  readonly projectId: ProjectId;
  readonly options?: WalStoreOptions;
}

async function readOptionalFileBytes(
  dir: IOpfsDirectoryHandle,
  name: string,
): Promise<Uint8Array | null> {
  try {
    const fileHandle = await dir.getFileHandle(name, { create: false });
    const file = await fileHandle.getFile();
    return new Uint8Array(await file.arrayBuffer());
  } catch (err) {
    if (isStorageError(err, "BLOB_NOT_FOUND")) {
      return null;
    }
    throw err;
  }
}

async function removeIfExists(dir: IOpfsDirectoryHandle, name: string): Promise<void> {
  try {
    await dir.removeEntry(name);
  } catch (err) {
    if (!isStorageError(err, "BLOB_NOT_FOUND")) {
      throw err;
    }
  }
}

async function writeAtomicSnapshotFile(
  dir: IOpfsDirectoryHandle,
  tmpName: string,
  finalName: string,
  encodedBytes: Uint8Array,
): Promise<void> {
  const tmpFile = await dir.getFileHandle(tmpName, { create: true });
  const handle = await tmpFile.createSyncAccessHandle();
  try {
    handle.truncate(0);
    handle.write(encodedBytes, { at: 0 });
    handle.flush();
  } finally {
    handle.close();
  }
  await promoteOpfsFile(dir, tmpName, finalName);
}

async function loadRecoverableSnapshot(
  dir: IOpfsDirectoryHandle,
  finalName: string,
  tmpName: string,
): Promise<{ readonly record: SnapshotRecord | null; readonly recoveredFromTmp: boolean }> {
  const mainBytes = await readOptionalFileBytes(dir, finalName);
  if (mainBytes !== null) {
    try {
      const record = decodeSnapshotRecord(mainBytes);
      await removeIfExists(dir, tmpName);
      return { record, recoveredFromTmp: false };
    } catch {
      // Fall through to check if a valid CRC-verified .tmp survived a mid-promote crash.
    }
  }
  const tmpBytes = await readOptionalFileBytes(dir, tmpName);
  if (tmpBytes !== null) {
    const record = decodeSnapshotRecord(tmpBytes);
    await promoteOpfsFile(dir, tmpName, finalName);
    return { record, recoveredFromTmp: true };
  }
  if (mainBytes !== null) {
    throw new StorageError(
      "CORRUPT_WAL_FRAME",
      `Corrupt '${finalName}' with no valid '${tmpName}'.`,
    );
  }
  return { record: null, recoveredFromTmp: false };
}

/**
 * Persistent OPFS `SyncAccessHandle` WAL & atomic snapshot store (`REQ-DATA-01/05`, `REQ-PERF-08`).
 */
export class OpfsWalStore {
  private readonly projectDir: IOpfsDirectoryHandle;
  private readonly walHandle: IOpfsSyncAccessHandle;
  private readonly maxWalRecords: number;
  private readonly maxWalBytes: number;
  private readonly persisted: boolean;
  private frames: WalFrameRecord[];
  private walLengthBytes: number;
  private truncatedTailBytes: number;
  private closed = false;

  private constructor(params: {
    readonly projectDir: IOpfsDirectoryHandle;
    readonly walHandle: IOpfsSyncAccessHandle;
    readonly persisted: boolean;
    readonly frames: WalFrameRecord[];
    readonly walLengthBytes: number;
    readonly truncatedTailBytes: number;
    readonly maxWalRecords: number;
    readonly maxWalBytes: number;
  }) {
    this.projectDir = params.projectDir;
    this.walHandle = params.walHandle;
    this.persisted = params.persisted;
    this.frames = params.frames;
    this.walLengthBytes = params.walLengthBytes;
    this.truncatedTailBytes = params.truncatedTailBytes;
    this.maxWalRecords = params.maxWalRecords;
    this.maxWalBytes = params.maxWalBytes;
  }

  static async open(params: OpenWalStoreParams): Promise<OpfsWalStore> {
    const projectsDir = await params.root.getDirectoryHandle(PROJECTS_ROOT_DIR, { create: true });
    const projectDir = await projectsDir.getDirectoryHandle(params.projectId, { create: true });
    const persisted = await params.quotaProvider.persist();
    const walFile = await projectDir.getFileHandle(WAL_FILE_NAME, { create: true });
    const walHandle = await walFile.createSyncAccessHandle();

    try {
      const sizeBytes = walHandle.getSize();
      if (sizeBytes === 0) {
        const header = encodeWalHeader();
        walHandle.write(header, { at: 0 });
        walHandle.flush();
        return new OpfsWalStore({
          projectDir,
          walHandle,
          persisted,
          frames: [],
          walLengthBytes: WAL_HEADER_BYTES,
          truncatedTailBytes: 0,
          maxWalRecords:
            params.options?.maxWalRecordsBeforeCompact ?? DEFAULT_MAX_WAL_RECORDS_BEFORE_COMPACT,
          maxWalBytes:
            params.options?.maxWalBytesBeforeCompact ?? DEFAULT_MAX_WAL_BYTES_BEFORE_COMPACT,
        });
      }

      const raw = new Uint8Array(sizeBytes);
      walHandle.read(raw, { at: 0 });
      const scan = scanWalBuffer(raw);
      if (scan.truncatedTailBytes > 0) {
        walHandle.truncate(scan.validLengthBytes);
        walHandle.flush();
      }
      return new OpfsWalStore({
        projectDir,
        walHandle,
        persisted,
        frames: [...scan.frames],
        walLengthBytes: scan.validLengthBytes,
        truncatedTailBytes: scan.truncatedTailBytes,
        maxWalRecords:
          params.options?.maxWalRecordsBeforeCompact ?? DEFAULT_MAX_WAL_RECORDS_BEFORE_COMPACT,
        maxWalBytes:
          params.options?.maxWalBytesBeforeCompact ?? DEFAULT_MAX_WAL_BYTES_BEFORE_COMPACT,
      });
    } catch (err) {
      walHandle.close();
      throw err;
    }
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new StorageError("OPFS_UNAVAILABLE", "OpfsWalStore is closed.");
    }
  }

  isPersisted(): boolean {
    return this.persisted;
  }

  isClosed(): boolean {
    return this.closed;
  }

  readAllEnvelopes(): readonly WalFrameRecord[] {
    this.assertOpen();
    return this.frames;
  }

  /** Hydrates `kernel` from `snapshot.bin` (with `.tmp` recovery) + post-snapshot `strata.wal` tail. */
  async hydrate(kernel: IKernelBridge): Promise<WalHydrationResult> {
    this.assertOpen();
    const startMs = performance.now();
    const snap = await loadRecoverableSnapshot(
      this.projectDir,
      SNAPSHOT_FILE_NAME,
      SNAPSHOT_TMP_NAME,
    );
    let baseRev = 0;
    if (snap.record !== null) {
      kernel.loadSnapshotCbor(snap.record.snapshotCbor);
      baseRev = snap.record.baseRev;
    }

    let skippedCompactedCount = 0;
    let replayedCount = 0;
    for (const frame of this.frames) {
      if (frame.nextRev <= baseRev) {
        skippedCompactedCount += 1;
        continue;
      }
      kernel.replayWalEnvelopeCbor(frame.envelopeCbor);
      replayedCount += 1;
    }

    const truncatedTailBytes = this.truncatedTailBytes;
    this.truncatedTailBytes = 0;
    return {
      snapshotLoaded: snap.record !== null,
      recoveredFromTmpSnapshot: snap.recoveredFromTmp,
      baseRev,
      currentRev: kernel.snapshotRev(),
      replayedCount,
      skippedCompactedCount,
      truncatedTailBytes,
      hydratedMs: performance.now() - startMs,
      docHashHex: kernel.docHashHex(),
    };
  }

  /** Appends one canonical CBOR `WalEnvelope`, verifying `schema_ver >= 1` & CRC-32 framing. */
  async appendEnvelope(
    envelopeCbor: Uint8Array,
    kernelForAutoCompact?: IKernelBridge,
  ): Promise<{ readonly walRecordCount: number; readonly compacted: boolean }> {
    this.assertOpen();
    const hdr = probeWalEnvelopeHeader(envelopeCbor);
    const frameBytes = encodeWalFrame(envelopeCbor, hdr.nextRev);
    this.walHandle.write(frameBytes, { at: this.walLengthBytes });
    this.walHandle.flush();
    this.walLengthBytes += frameBytes.byteLength;
    this.frames.push({ nextRev: hdr.nextRev, envelopeCbor: envelopeCbor.slice() });

    const shouldCompact =
      kernelForAutoCompact !== undefined &&
      (this.frames.length >= this.maxWalRecords || this.walLengthBytes >= this.maxWalBytes);
    if (shouldCompact) {
      await this.compact(kernelForAutoCompact);
      return { walRecordCount: this.frames.length, compacted: true };
    }
    return { walRecordCount: this.frames.length, compacted: false };
  }

  /** Atomically promotes `snapshot.tmp -> snapshot.bin` and resets `strata.wal` to its 8 B header. */
  async compact(
    kernel: IKernelBridge,
  ): Promise<{ readonly baseRev: number; readonly snapshotBytes: number }> {
    this.assertOpen();
    const snapshotCbor = kernel.canonicalSnapshotCbor();
    const baseRev = kernel.snapshotRev();
    const encoded = encodeSnapshotRecord({
      baseRev,
      docHashBytes: hexToBytes32(kernel.docHashHex()),
      snapshotCbor,
    });
    await writeAtomicSnapshotFile(this.projectDir, SNAPSHOT_TMP_NAME, SNAPSHOT_FILE_NAME, encoded);
    this.walHandle.truncate(WAL_HEADER_BYTES);
    this.walHandle.flush();
    this.walLengthBytes = WAL_HEADER_BYTES;
    this.frames = [];
    return { baseRev, snapshotBytes: encoded.byteLength };
  }

  /** Persists the last cloud-synced snapshot (`synced-snapshot.bin`) so offline 409 rebases survive reloads. */
  async saveSyncedSnapshot(record: SnapshotRecord): Promise<void> {
    this.assertOpen();
    const encoded = encodeSnapshotRecord(record);
    await writeAtomicSnapshotFile(
      this.projectDir,
      SYNCED_SNAPSHOT_TMP_NAME,
      SYNCED_SNAPSHOT_FILE_NAME,
      encoded,
    );
  }

  /** Loads the last persisted cloud-synced snapshot (`synced-snapshot.bin`, with `.tmp` recovery). */
  async loadSyncedSnapshot(): Promise<SnapshotRecord | null> {
    this.assertOpen();
    const loaded = await loadRecoverableSnapshot(
      this.projectDir,
      SYNCED_SNAPSHOT_FILE_NAME,
      SYNCED_SNAPSHOT_TMP_NAME,
    );
    return loaded.record;
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    try {
      this.walHandle.flush();
    } finally {
      this.walHandle.close();
    }
  }
}
