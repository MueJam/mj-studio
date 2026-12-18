import type { TexturePoolTierMiB } from "../capabilities/types";
import {
  computeTextureByteSize,
  type IDpbHandleAuditor,
  type IGpuTextureHandle,
  type ITextureCachePort,
  type ITextureLease,
  type TextureCacheKey,
  type TexturePixelFormat,
  TexturePoolExhaustedError,
  type TexturePoolStats,
} from "./types";

const BYTES_PER_MIB = 1024 * 1024;

interface CacheEntry {
  readonly keyString: string;
  readonly cacheKey: TextureCacheKey;
  readonly texture: IGpuTextureHandle;
  readonly byteSize: number;
  pinCount: number;
}

/** Formats a canonical lookup key distinguishing asset, variant, PTS flicks, and pixel format. */
export function formatTextureCacheKey(key: TextureCacheKey): string {
  return `${key.assetSha256}:${key.variant}:${key.ptsFlicks}:${key.format}`;
}

/**
 * Tiered `128 / 256 / 512 MiB` LRU GPU texture pool with pin-safe lease management.
 * Guarantees deterministic destruction of evicted or invalidated `GPUTexture` handles.
 */
export class TieredGpuTextureCache implements ITextureCachePort {
  public readonly maxBudgetBytes: number;
  private readonly tierMiB: TexturePoolTierMiB;
  private readonly auditor?: IDpbHandleAuditor;
  private readonly entries = new Map<string, CacheEntry>();
  private usedBytes = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  public constructor(tierMiB: TexturePoolTierMiB, auditor?: IDpbHandleAuditor) {
    this.tierMiB = tierMiB;
    this.auditor = auditor;
    this.maxBudgetBytes = tierMiB * BYTES_PER_MIB;
  }

  public getAndPin(key: TextureCacheKey): ITextureLease | null {
    const entry = this.entries.get(formatTextureCacheKey(key));
    if (entry === undefined) {
      this.misses += 1;
      return null;
    }
    this.promoteToMru(entry);
    entry.pinCount += 1;
    this.hits += 1;
    return this.createLease(entry);
  }

  public evictToFit(requiredBytes: number): void {
    this.assertRequiredBytesValid(requiredBytes);
    if (this.hasHeadroomFor(requiredBytes)) {
      return;
    }

    this.evictUnpinnedUntilFit(requiredBytes);
    if (!this.hasHeadroomFor(requiredBytes)) {
      const availableUnpinnedBytes = Math.max(0, this.maxBudgetBytes - this.usedBytes);
      throw new TexturePoolExhaustedError(
        requiredBytes,
        availableUnpinnedBytes,
        this.maxBudgetBytes,
      );
    }
  }

  public putAndPin(
    key: TextureCacheKey,
    texture: IGpuTextureHandle,
    widthPx: number,
    heightPx: number,
    format: TexturePixelFormat,
  ): ITextureLease {
    const byteSize = computeTextureByteSize(widthPx, heightPx, format);
    const keyString = formatTextureCacheKey(key);
    const existing = this.entries.get(keyString);

    if (existing !== undefined) {
      if (existing.pinCount > 0) {
        texture.destroy();
        this.auditor?.onTextureDestroy(byteSize);
        this.promoteToMru(existing);
        existing.pinCount += 1;
        return this.createLease(existing);
      }
      this.destroyEntry(keyString, existing);
    }

    this.evictToFit(byteSize);
    const entry: CacheEntry = {
      keyString,
      cacheKey: key,
      texture,
      byteSize,
      pinCount: 1,
    };
    this.entries.set(keyString, entry);
    this.usedBytes += byteSize;
    return this.createLease(entry);
  }

  public invalidateAll(): number {
    let destroyedCount = 0;
    for (const entry of this.entries.values()) {
      entry.texture.destroy();
      this.auditor?.onTextureDestroy(entry.byteSize);
      destroyedCount += 1;
    }
    this.entries.clear();
    this.usedBytes = 0;
    return destroyedCount;
  }

  public getStats(): TexturePoolStats {
    let pinnedCount = 0;
    for (const entry of this.entries.values()) {
      if (entry.pinCount > 0) {
        pinnedCount += 1;
      }
    }
    return {
      tierMiB: this.tierMiB,
      maxBudgetBytes: this.maxBudgetBytes,
      usedBytes: this.usedBytes,
      entryCount: this.entries.size,
      pinnedCount,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
    };
  }

  private assertRequiredBytesValid(requiredBytes: number): void {
    if (!Number.isFinite(requiredBytes) || requiredBytes < 0) {
      throw new RangeError(`requiredBytes must be non-negative finite, got ${requiredBytes}.`);
    }
    if (requiredBytes > this.maxBudgetBytes) {
      throw new TexturePoolExhaustedError(requiredBytes, 0, this.maxBudgetBytes);
    }
  }

  private hasHeadroomFor(requiredBytes: number): boolean {
    return this.usedBytes + requiredBytes <= this.maxBudgetBytes;
  }

  private evictUnpinnedUntilFit(requiredBytes: number): void {
    const maxScanCount = this.entries.size;
    let scannedCount = 0;
    for (const [keyString, entry] of this.entries) {
      if (scannedCount >= maxScanCount || this.hasHeadroomFor(requiredBytes)) {
        break;
      }
      scannedCount += 1;
      if (entry.pinCount === 0) {
        this.destroyEntry(keyString, entry);
        this.evictions += 1;
      }
    }
  }

  private promoteToMru(entry: CacheEntry): void {
    this.entries.delete(entry.keyString);
    this.entries.set(entry.keyString, entry);
  }

  private destroyEntry(keyString: string, entry: CacheEntry): void {
    this.entries.delete(keyString);
    this.usedBytes -= entry.byteSize;
    entry.texture.destroy();
    this.auditor?.onTextureDestroy(entry.byteSize);
  }

  private createLease(entry: CacheEntry): ITextureLease {
    let released = false;
    return {
      texture: entry.texture,
      cacheKey: entry.cacheKey,
      release: (): void => {
        if (released) {
          return;
        }
        released = true;
        if (entry.pinCount > 0) {
          entry.pinCount -= 1;
        }
      },
    };
  }
}
