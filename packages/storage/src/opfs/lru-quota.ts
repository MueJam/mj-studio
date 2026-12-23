import type { AssetSha256 } from "@muejam/sdk";
import { z } from "zod";
import { isStorageError, StorageError } from "../errors";
import {
  MAX_LRU_EVICTIONS_PER_PASS,
  MIN_FREE_QUOTA_BYTES,
  type QuotaEnforceReport,
  validateAssetSha256,
} from "../types";
import { type IOpfsDirectoryHandle, type IStorageQuotaProvider, promoteOpfsFile } from "./ports";

const LRU_INDEX_FILE = "lru-index.json";
const LRU_INDEX_TMP = "lru-index.tmp";
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

export type EvictableBlobKind = "proxy" | "peaks" | "semantic";

export interface LruBlobEntry {
  readonly key: string;
  readonly assetSha256: AssetSha256;
  readonly kind: EvictableBlobKind;
  readonly relPath: string;
  readonly sizeBytes: number;
  readonly lastAccessedMs: number;
}

export function expectedEvictableRelPath(kind: EvictableBlobKind, sha: string): string {
  if (kind === "proxy") return `media/${sha}.proxy.mp4`;
  if (kind === "peaks") return `peaks/${sha}.f32`;
  return `semantic/${sha}.json`;
}

const EVICTABLE_REL_PATH_PATTERN =
  /^(?:media\/[0-9a-f]{64}\.proxy\.mp4|peaks\/[0-9a-f]{64}\.f32|semantic\/[0-9a-f]{64}\.json)$/;

/** Strictly verifies that `relPath` points to a regenerable cache file (never `.orig` or exports). */
export function isEvictableCacheRelPath(relPath: string): boolean {
  return EVICTABLE_REL_PATH_PATTERN.test(relPath);
}

const LruEntrySchema = z
  .object({
    key: z.string().min(1),
    assetSha256: z.string().regex(/^[0-9a-f]{64}$/),
    kind: z.enum(["proxy", "peaks", "semantic"]),
    relPath: z.string().min(1),
    sizeBytes: z.number().int().nonnegative(),
    lastAccessedMs: z.number().finite().nonnegative(),
  })
  .refine(
    (entry) =>
      entry.relPath === expectedEvictableRelPath(entry.kind, entry.assetSha256) &&
      entry.key === entry.relPath,
    { message: "LRU entry relPath must match canonical evictable cache path." },
  );

const LruIndexFileSchema = z.object({
  schemaVer: z.literal(1),
  entries: z.array(LruEntrySchema),
});

async function readOptionalText(dir: IOpfsDirectoryHandle, name: string): Promise<string | null> {
  try {
    const handle = await dir.getFileHandle(name, { create: false });
    const file = await handle.getFile();
    return TEXT_DECODER.decode(new Uint8Array(await file.arrayBuffer()));
  } catch (err) {
    if (isStorageError(err, "BLOB_NOT_FOUND")) {
      return null;
    }
    throw err;
  }
}

async function getSubdirIfExists(
  parent: IOpfsDirectoryHandle,
  name: string,
): Promise<IOpfsDirectoryHandle | null> {
  try {
    return await parent.getDirectoryHandle(name, { create: false });
  } catch (err) {
    if (isStorageError(err, "BLOB_NOT_FOUND")) {
      return null;
    }
    throw err;
  }
}

async function purgeOrphanTmpInDir(dir: IOpfsDirectoryHandle): Promise<void> {
  const toRemove: string[] = [];
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind === "file" && name.endsWith(".tmp")) {
      toRemove.push(name);
    }
  }
  for (const name of toRemove) {
    await dir.removeEntry(name);
  }
}

function classifyRescannedFile(
  subDirName: string,
  fileName: string,
): { readonly kind: EvictableBlobKind; readonly sha: AssetSha256 } | null {
  if (subDirName === "media" && fileName.endsWith(".proxy.mp4")) {
    const rawSha = fileName.slice(0, -".proxy.mp4".length);
    return { kind: "proxy", sha: validateAssetSha256(rawSha) };
  }
  if (subDirName === "peaks" && fileName.endsWith(".f32")) {
    const rawSha = fileName.slice(0, -".f32".length);
    return { kind: "peaks", sha: validateAssetSha256(rawSha) };
  }
  if (subDirName === "semantic" && fileName.endsWith(".json")) {
    const rawSha = fileName.slice(0, -".json".length);
    return { kind: "semantic", sha: validateAssetSha256(rawSha) };
  }
  // Strictly skip media/*.orig, exports/*, and unrecognized files so originals/exports are never evicted.
  return null;
}

async function scanSubdirForLruEntries(
  projectDir: IOpfsDirectoryHandle,
  subDirName: "media" | "peaks" | "semantic",
  out: Map<string, LruBlobEntry>,
): Promise<void> {
  const dir = await getSubdirIfExists(projectDir, subDirName);
  if (dir === null) {
    return;
  }
  for await (const [fileName, handle] of dir.entries()) {
    if (handle.kind !== "file") continue;
    try {
      const match = classifyRescannedFile(subDirName, fileName);
      if (match === null) continue;
      const file = await handle.getFile();
      const relPath = `${subDirName}/${fileName}`;
      out.set(relPath, {
        key: relPath,
        assetSha256: match.sha,
        kind: match.kind,
        relPath,
        sizeBytes: file.size,
        lastAccessedMs: 0,
      });
    } catch {
      // Ignore malformed filenames during recovery scan.
    }
  }
}

async function writeLruIndexAtomic(
  projectDir: IOpfsDirectoryHandle,
  entries: Map<string, LruBlobEntry>,
): Promise<void> {
  const bytes = TEXT_ENCODER.encode(
    JSON.stringify({ schemaVer: 1, entries: [...entries.values()] }),
  );
  const tmpFile = await projectDir.getFileHandle(LRU_INDEX_TMP, { create: true });
  const handle = await tmpFile.createSyncAccessHandle();
  try {
    handle.truncate(0);
    handle.write(bytes, { at: 0 });
    handle.flush();
  } finally {
    handle.close();
  }
  await promoteOpfsFile(projectDir, LRU_INDEX_TMP, LRU_INDEX_FILE);
}

/**
 * Tracks regenerable OPFS cache artifacts (`proxy`, `peaks`, `semantic`) and enforces the
 * `< 2 GiB` free quota LRU eviction budget without ever evicting originals, exports, or WAL files.
 */
export class LruQuotaManager {
  private readonly projectDir: IOpfsDirectoryHandle;
  private readonly quotaProvider: IStorageQuotaProvider;
  private readonly clockMs: () => number;
  private readonly entries: Map<string, LruBlobEntry>;
  private readonly pinRefCounts = new Map<AssetSha256, number>();

  private constructor(
    projectDir: IOpfsDirectoryHandle,
    quotaProvider: IStorageQuotaProvider,
    entries: Map<string, LruBlobEntry>,
    clockMs: () => number,
  ) {
    this.projectDir = projectDir;
    this.quotaProvider = quotaProvider;
    this.entries = entries;
    this.clockMs = clockMs;
  }

  static async load(
    projectDir: IOpfsDirectoryHandle,
    quotaProvider: IStorageQuotaProvider,
    clockMs: () => number = () => Date.now(),
  ): Promise<LruQuotaManager> {
    // Always purge orphaned *.tmp staging files across all blob directories on cold open.
    for (const sub of ["media", "peaks", "semantic", "exports"] as const) {
      const dir = await getSubdirIfExists(projectDir, sub);
      if (dir !== null) {
        await purgeOrphanTmpInDir(dir);
      }
    }

    const parsed = await LruQuotaManager.tryParsePersistedIndex(projectDir);
    if (parsed !== null) {
      return new LruQuotaManager(projectDir, quotaProvider, parsed, clockMs);
    }

    // Corrupt or missing lru-index.json -> rebuild from disk (skipping *.orig & completed exports).
    const rebuilt = new Map<string, LruBlobEntry>();
    for (const sub of ["media", "peaks", "semantic"] as const) {
      await scanSubdirForLruEntries(projectDir, sub, rebuilt);
    }
    const manager = new LruQuotaManager(projectDir, quotaProvider, rebuilt, clockMs);
    if (rebuilt.size > 0) {
      await writeLruIndexAtomic(projectDir, rebuilt);
    }
    return manager;
  }

  private static async tryParsePersistedIndex(
    projectDir: IOpfsDirectoryHandle,
  ): Promise<Map<string, LruBlobEntry> | null> {
    const rawText = await readOptionalText(projectDir, LRU_INDEX_FILE);
    if (rawText === null) {
      return null;
    }
    try {
      const parsed = LruIndexFileSchema.safeParse(JSON.parse(rawText));
      if (!parsed.success) {
        return null;
      }
      const map = new Map<string, LruBlobEntry>();
      for (const e of parsed.data.entries) {
        map.set(e.key, {
          key: e.key,
          assetSha256: validateAssetSha256(e.assetSha256),
          kind: e.kind,
          relPath: e.relPath,
          sizeBytes: e.sizeBytes,
          lastAccessedMs: e.lastAccessedMs,
        });
      }
      return map;
    } catch {
      return null;
    }
  }

  async recordEntry(params: {
    readonly assetSha256: AssetSha256;
    readonly kind: EvictableBlobKind;
    readonly relPath: string;
    readonly sizeBytes: number;
  }): Promise<void> {
    this.entries.set(params.relPath, {
      key: params.relPath,
      assetSha256: params.assetSha256,
      kind: params.kind,
      relPath: params.relPath,
      sizeBytes: params.sizeBytes,
      lastAccessedMs: this.clockMs(),
    });
    await writeLruIndexAtomic(this.projectDir, this.entries);
  }

  async touch(relPath: string): Promise<void> {
    const existing = this.entries.get(relPath);
    if (existing === undefined) {
      return;
    }
    this.entries.set(relPath, { ...existing, lastAccessedMs: this.clockMs() });
    await writeLruIndexAtomic(this.projectDir, this.entries);
  }

  pinAsset(assetSha256: AssetSha256): void {
    const next = (this.pinRefCounts.get(assetSha256) ?? 0) + 1;
    this.pinRefCounts.set(assetSha256, next);
  }

  unpinAsset(assetSha256: AssetSha256): void {
    const cur = this.pinRefCounts.get(assetSha256) ?? 0;
    const next = Math.max(0, cur - 1);
    if (next === 0) {
      this.pinRefCounts.delete(assetSha256);
    } else {
      this.pinRefCounts.set(assetSha256, next);
    }
  }

  isPinned(assetSha256: AssetSha256): boolean {
    return (this.pinRefCounts.get(assetSha256) ?? 0) > 0;
  }

  private async evictOldestUnpinned(
    freeBytesBefore: number,
    minFreeBytes: number,
    deleteRelPath: (relPath: string) => Promise<void>,
  ): Promise<{ readonly reclaimedBytes: number; readonly evictedKeys: readonly string[] }> {
    const candidates = [...this.entries.values()]
      .filter((e) => !this.isPinned(e.assetSha256))
      .sort((a, b) => a.lastAccessedMs - b.lastAccessedMs || a.key.localeCompare(b.key));
    let reclaimedBytes = 0;
    const evictedKeys: string[] = [];
    for (const candidate of candidates) {
      if (
        freeBytesBefore + reclaimedBytes >= minFreeBytes ||
        evictedKeys.length >= MAX_LRU_EVICTIONS_PER_PASS
      ) {
        break;
      }
      await deleteRelPath(candidate.relPath);
      this.entries.delete(candidate.key);
      reclaimedBytes += candidate.sizeBytes;
      evictedKeys.push(candidate.key);
    }
    return { reclaimedBytes, evictedKeys };
  }

  /**
   * Enforces `minFreeBytes` (`2 GiB` default) using a single initial `estimate()` call plus
   * accumulated `reclaimedBytes` to avoid lagging browser quota over-eviction.
   */
  async enforceQuotaBudget(
    deleteRelPath: (relPath: string) => Promise<void>,
    minFreeBytes: number = MIN_FREE_QUOTA_BYTES,
  ): Promise<QuotaEnforceReport> {
    const { quotaBytes, usageBytes } = await this.quotaProvider.estimate();
    const freeBytesBefore = Math.max(0, quotaBytes - usageBytes);
    if (freeBytesBefore >= minFreeBytes) {
      return {
        freeBytesBefore,
        freeBytesAfter: freeBytesBefore,
        minFreeBytes,
        evictedCount: 0,
        evictedBytes: 0,
        evictedKeys: [],
      };
    }

    const { reclaimedBytes, evictedKeys } = await this.evictOldestUnpinned(
      freeBytesBefore,
      minFreeBytes,
      deleteRelPath,
    );
    if (evictedKeys.length > 0) {
      await writeLruIndexAtomic(this.projectDir, this.entries);
    }
    const freeBytesAfter = freeBytesBefore + reclaimedBytes;
    if (freeBytesAfter < minFreeBytes) {
      throw new StorageError(
        "QUOTA_INSUFFICIENT",
        `OPFS free quota ${freeBytesAfter} B remains below ${minFreeBytes} B after evicting ${evictedKeys.length} regenerable items.`,
      );
    }
    return {
      freeBytesBefore,
      freeBytesAfter,
      minFreeBytes,
      evictedCount: evictedKeys.length,
      evictedBytes: reclaimedBytes,
      evictedKeys,
    };
  }
}
