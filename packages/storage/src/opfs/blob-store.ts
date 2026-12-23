import { isStorageError, StorageError } from "../errors";
import {
  type AssetPromotionRecord,
  type ExportContainerExt,
  type IBlobStore,
  type IBlobWriteStream,
  MAX_SEMANTIC_JSON_BYTES,
  type ProjectId,
  type PromotionState,
  type QuotaEnforceReport,
  validateAssetSha256,
  validateExportId,
} from "../types";
import { isEvictableCacheRelPath, LruQuotaManager } from "./lru-quota";
import {
  type IOpfsDirectoryHandle,
  type IOpfsRoot,
  type IStorageQuotaProvider,
  promoteOpfsFile,
} from "./ports";
import { PromotionStore } from "./promotion-store";
import { createStagedWriteStream } from "./staged-stream";

const PROJECTS_ROOT_DIR = "projects";
const MEDIA_DIR = "media";
const PEAKS_DIR = "peaks";
const SEMANTIC_DIR = "semantic";
const EXPORTS_DIR = "exports";
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

export interface OpenBlobStoreParams {
  readonly root: IOpfsRoot;
  readonly quotaProvider: IStorageQuotaProvider;
  readonly projectId: ProjectId;
  readonly clockMs?: () => number;
}

async function fileExists(dir: IOpfsDirectoryHandle, name: string): Promise<boolean> {
  try {
    await dir.getFileHandle(name, { create: false });
    return true;
  } catch (err) {
    if (isStorageError(err, "BLOB_NOT_FOUND")) {
      return false;
    }
    throw err;
  }
}

async function readFullFile(dir: IOpfsDirectoryHandle, name: string): Promise<Uint8Array> {
  const handle = await dir.getFileHandle(name, { create: false });
  const file = await handle.getFile();
  return new Uint8Array(await file.arrayBuffer());
}

async function writeAtomicFile(
  dir: IOpfsDirectoryHandle,
  tmpName: string,
  finalName: string,
  bytes: Uint8Array,
): Promise<void> {
  const tmpFile = await dir.getFileHandle(tmpName, { create: true });
  const handle = await tmpFile.createSyncAccessHandle();
  try {
    handle.truncate(0);
    handle.write(bytes, { at: 0 });
    handle.flush();
  } finally {
    handle.close();
  }
  await promoteOpfsFile(dir, tmpName, finalName);
}

/**
 * OPFS implementation of `IBlobStore` (`REQ-DATA-01/02`), structurally compatible with
 * `@muejam/media-engine`'s `IIngestBlobStore` without importing `@muejam/media-engine`.
 */
export class OpfsBlobStore implements IBlobStore {
  private readonly mediaDir: IOpfsDirectoryHandle;
  private readonly peaksDir: IOpfsDirectoryHandle;
  private readonly semanticDir: IOpfsDirectoryHandle;
  private readonly exportsDir: IOpfsDirectoryHandle;
  private readonly lru: LruQuotaManager;
  private readonly promotion: PromotionStore;

  private constructor(params: {
    readonly mediaDir: IOpfsDirectoryHandle;
    readonly peaksDir: IOpfsDirectoryHandle;
    readonly semanticDir: IOpfsDirectoryHandle;
    readonly exportsDir: IOpfsDirectoryHandle;
    readonly lru: LruQuotaManager;
    readonly promotion: PromotionStore;
  }) {
    this.mediaDir = params.mediaDir;
    this.peaksDir = params.peaksDir;
    this.semanticDir = params.semanticDir;
    this.exportsDir = params.exportsDir;
    this.lru = params.lru;
    this.promotion = params.promotion;
  }

  static async open(params: OpenBlobStoreParams): Promise<OpfsBlobStore> {
    const projectsDir = await params.root.getDirectoryHandle(PROJECTS_ROOT_DIR, { create: true });
    const projectDir = await projectsDir.getDirectoryHandle(params.projectId, { create: true });
    const mediaDir = await projectDir.getDirectoryHandle(MEDIA_DIR, { create: true });
    const peaksDir = await projectDir.getDirectoryHandle(PEAKS_DIR, { create: true });
    const semanticDir = await projectDir.getDirectoryHandle(SEMANTIC_DIR, { create: true });
    const exportsDir = await projectDir.getDirectoryHandle(EXPORTS_DIR, { create: true });

    const clock = params.clockMs ?? (() => Date.now());
    const [lru, promotion] = await Promise.all([
      LruQuotaManager.load(projectDir, params.quotaProvider, clock),
      PromotionStore.load(projectDir, clock),
    ]);
    return new OpfsBlobStore({
      mediaDir,
      peaksDir,
      semanticDir,
      exportsDir,
      lru,
      promotion,
    });
  }

  async hasOriginal(rawSha: string): Promise<boolean> {
    const sha = validateAssetSha256(rawSha);
    return fileExists(this.mediaDir, `${sha}.orig`);
  }

  async writeOriginal(rawSha: string, bytes: Uint8Array): Promise<void> {
    const sha = validateAssetSha256(rawSha);
    await writeAtomicFile(this.mediaDir, `${sha}.orig.tmp`, `${sha}.orig`, bytes);
  }

  async readOriginal(rawSha: string): Promise<Uint8Array> {
    const sha = validateAssetSha256(rawSha);
    return readFullFile(this.mediaDir, `${sha}.orig`);
  }

  async readOriginalSlice(
    rawSha: string,
    offsetBytes: number,
    lengthBytes: number,
  ): Promise<Uint8Array> {
    const sha = validateAssetSha256(rawSha);
    if (
      !Number.isSafeInteger(offsetBytes) ||
      offsetBytes < 0 ||
      !Number.isSafeInteger(lengthBytes) ||
      lengthBytes < 0
    ) {
      throw new StorageError("INVALID_PATH_ID", "Invalid slice offsetBytes/lengthBytes.");
    }
    const handle = await this.mediaDir.getFileHandle(`${sha}.orig`, { create: false });
    const sync = await handle.createSyncAccessHandle();
    try {
      const sizeBytes = sync.getSize();
      const clampedLen = Math.min(lengthBytes, Math.max(0, sizeBytes - offsetBytes));
      const out = new Uint8Array(clampedLen);
      if (clampedLen > 0) {
        sync.read(out, { at: offsetBytes });
      }
      return out;
    } finally {
      sync.close();
    }
  }

  async hasProxy(rawSha: string): Promise<boolean> {
    const sha = validateAssetSha256(rawSha);
    return fileExists(this.mediaDir, `${sha}.proxy.mp4`);
  }

  async openProxyStream(rawSha: string): Promise<IBlobWriteStream> {
    const sha = validateAssetSha256(rawSha);
    const finalName = `${sha}.proxy.mp4`;
    return createStagedWriteStream({
      dir: this.mediaDir,
      tmpName: `${sha}.proxy.tmp`,
      finalName,
      onCommitted: async (sizeBytes) => {
        await this.lru.recordEntry({
          assetSha256: sha,
          kind: "proxy",
          relPath: `${MEDIA_DIR}/${finalName}`,
          sizeBytes,
        });
      },
    });
  }

  async readProxy(rawSha: string): Promise<Uint8Array> {
    const sha = validateAssetSha256(rawSha);
    const name = `${sha}.proxy.mp4`;
    const bytes = await readFullFile(this.mediaDir, name);
    await this.lru.touch(`${MEDIA_DIR}/${name}`);
    return bytes;
  }

  async hasPeaks(rawSha: string): Promise<boolean> {
    const sha = validateAssetSha256(rawSha);
    return fileExists(this.peaksDir, `${sha}.f32`);
  }

  async writePeaks(rawSha: string, mjpkBytes: Uint8Array): Promise<void> {
    const sha = validateAssetSha256(rawSha);
    const finalName = `${sha}.f32`;
    await writeAtomicFile(this.peaksDir, `${sha}.f32.tmp`, finalName, mjpkBytes);
    await this.lru.recordEntry({
      assetSha256: sha,
      kind: "peaks",
      relPath: `${PEAKS_DIR}/${finalName}`,
      sizeBytes: mjpkBytes.byteLength,
    });
  }

  async readPeaks(rawSha: string): Promise<Uint8Array> {
    const sha = validateAssetSha256(rawSha);
    const name = `${sha}.f32`;
    const bytes = await readFullFile(this.peaksDir, name);
    await this.lru.touch(`${PEAKS_DIR}/${name}`);
    return bytes;
  }

  async hasSemantic(rawSha: string): Promise<boolean> {
    const sha = validateAssetSha256(rawSha);
    return fileExists(this.semanticDir, `${sha}.json`);
  }

  async writeSemanticJson(rawSha: string, jsonText: string): Promise<void> {
    const sha = validateAssetSha256(rawSha);
    const bytes = TEXT_ENCODER.encode(jsonText);
    if (bytes.byteLength > MAX_SEMANTIC_JSON_BYTES) {
      throw new StorageError("CORRUPT_WAL_FRAME", "Semantic JSON exceeds 16 MiB cap.");
    }
    try {
      JSON.parse(jsonText);
    } catch (err) {
      throw new StorageError("CORRUPT_WAL_FRAME", "Semantic JSON payload is not valid JSON.", {
        cause: err,
      });
    }
    const finalName = `${sha}.json`;
    await writeAtomicFile(this.semanticDir, `${sha}.json.tmp`, finalName, bytes);
    await this.lru.recordEntry({
      assetSha256: sha,
      kind: "semantic",
      relPath: `${SEMANTIC_DIR}/${finalName}`,
      sizeBytes: bytes.byteLength,
    });
  }

  async readSemanticJson(rawSha: string): Promise<string> {
    const sha = validateAssetSha256(rawSha);
    const name = `${sha}.json`;
    const bytes = await readFullFile(this.semanticDir, name);
    await this.lru.touch(`${SEMANTIC_DIR}/${name}`);
    return TEXT_DECODER.decode(bytes);
  }

  async openExportStream(exportId: string, ext: ExportContainerExt): Promise<IBlobWriteStream> {
    const validId = validateExportId(exportId);
    const finalName = `${validId}.${ext}`;
    return createStagedWriteStream({
      dir: this.exportsDir,
      tmpName: `${finalName}.tmp`,
      finalName,
    });
  }

  pinAsset(rawSha: string): void {
    this.lru.pinAsset(validateAssetSha256(rawSha));
  }

  unpinAsset(rawSha: string): void {
    this.lru.unpinAsset(validateAssetSha256(rawSha));
  }

  async enforceQuotaBudget(minFreeBytes?: number): Promise<QuotaEnforceReport> {
    return this.lru.enforceQuotaBudget(async (relPath) => {
      await this.deleteByRelPath(relPath);
    }, minFreeBytes);
  }

  private resolveCacheDir(sub: string): IOpfsDirectoryHandle | undefined {
    const dirs: Readonly<Record<string, IOpfsDirectoryHandle>> = {
      [MEDIA_DIR]: this.mediaDir,
      [PEAKS_DIR]: this.peaksDir,
      [SEMANTIC_DIR]: this.semanticDir,
    };
    return dirs[sub];
  }

  private async deleteByRelPath(relPath: string): Promise<void> {
    if (!isEvictableCacheRelPath(relPath)) {
      throw new StorageError(
        "INVALID_PATH_ID",
        `Refusing to evict non-evictable path '${relPath}'.`,
      );
    }
    const slashIdx = relPath.indexOf("/");
    const dir = slashIdx > 0 ? this.resolveCacheDir(relPath.slice(0, slashIdx)) : undefined;
    if (dir === undefined) {
      throw new StorageError("INVALID_PATH_ID", `Refusing to evict non-cache path '${relPath}'.`);
    }
    const name = relPath.slice(slashIdx + 1);
    try {
      await dir.removeEntry(name);
    } catch (err) {
      if (!isStorageError(err, "BLOB_NOT_FOUND")) {
        throw err;
      }
    }
  }

  getPromotionState(rawSha: string): AssetPromotionRecord {
    return this.promotion.getState(validateAssetSha256(rawSha));
  }

  async transitionPromotionState(
    rawSha: string,
    nextState: PromotionState,
    detail?: { readonly r2Key?: string; readonly errorMessage?: string },
  ): Promise<AssetPromotionRecord> {
    return this.promotion.transition(validateAssetSha256(rawSha), nextState, detail);
  }
}
