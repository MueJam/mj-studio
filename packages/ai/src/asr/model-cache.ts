import { StreamingSha256 } from "./sha256";
import {
  AsrError,
  type AsrModelFileSpec,
  type AsrModelManifest,
  AsrModelManifestSchema,
  type CachedModelEntry,
  type IAsrCacheWriteHandle,
  type IAsrModelCacheStore,
  MAX_ASR_MODEL_CACHE_BYTES,
} from "./types";

const IPV4_LITERAL_RE = /^\d{1,3}(\.\d{1,3}){3}$/;
const MAX_MODEL_DOWNLOAD_CHUNKS = 262_144;

/** Options configuring `AsrModelCacheManager`. */
export interface AsrModelCacheOptions {
  readonly store: IAsrModelCacheStore;
  readonly allowedHosts: readonly string[];
  readonly maxCacheBytes?: number;
  readonly fetchImpl?: typeof fetch;
  readonly nowMs?: () => number;
}

/** Validate that a model download URL is HTTPS, non-IP, credential-free, default-port, and allowlisted. */
export function validateModelDownloadUrl(rawUrl: string, allowedHosts: readonly string[]): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch (err) {
    throw new AsrError("DISALLOWED_MODEL_URL", `Invalid model URL: ${rawUrl}`, { cause: err });
  }
  if (parsed.protocol !== "https:") {
    throw new AsrError("DISALLOWED_MODEL_URL", `Model URL must use https: ${rawUrl}`);
  }
  if (parsed.username.length > 0 || parsed.password.length > 0 || parsed.port.length > 0) {
    throw new AsrError(
      "DISALLOWED_MODEL_URL",
      `Model URL must not include credentials or custom port: ${rawUrl}`,
    );
  }
  const host = parsed.hostname.toLowerCase();
  if (host.startsWith("[") || host.includes(":") || IPV4_LITERAL_RE.test(host)) {
    throw new AsrError("DISALLOWED_MODEL_URL", `IP literal model URLs are forbidden: ${rawUrl}`);
  }
  const allowed = allowedHosts.some((entry) => entry.toLowerCase() === host);
  if (!allowed) {
    throw new AsrError("DISALLOWED_MODEL_URL", `Host '${host}' is not in ASR model allowlist.`);
  }
  return parsed;
}

function entryPath(modelId: string, version: string, fileName: string): string {
  return `${modelId}/${version}/${fileName}`;
}

/** Temp files use a reserved `.tmp-` prefix, which can never collide with a valid final shard name. */
function tempPathFor(relativePath: string): string {
  const slashIndex = relativePath.lastIndexOf("/");
  return `${relativePath.slice(0, slashIndex + 1)}.tmp-${relativePath.slice(slashIndex + 1)}`;
}

async function safeDeleteFile(store: IAsrModelCacheStore, relativePath: string): Promise<void> {
  try {
    await store.deleteFile(relativePath);
  } catch {
    // Preserve the primary quota/integrity error.
  }
}

function sumBytes(entries: readonly CachedModelEntry[]): number {
  let total = 0;
  for (const entry of entries) {
    total += entry.bytes;
  }
  return total;
}

async function safeAbortHandle(handle: IAsrCacheWriteHandle): Promise<void> {
  try {
    await handle.abort();
  } catch {
    // Preserve the primary download/integrity error.
  }
}

async function safeDeleteMetadata(store: IAsrModelCacheStore, relativePath: string): Promise<void> {
  try {
    await store.deleteMetadata(relativePath);
  } catch {
    // Preserve the primary quota/integrity error.
  }
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new AsrError("ASR_ABORTED", "Model download aborted.");
  }
}

function validateStreamChunk(
  chunk: Uint8Array,
  receivedBytes: number,
  expectedBytes: number,
  chunkCount: number,
): number {
  if (chunkCount >= MAX_MODEL_DOWNLOAD_CHUNKS) {
    throw new AsrError(
      "MODEL_CACHE_IO_ERROR",
      `Model shard stream exceeded ${MAX_MODEL_DOWNLOAD_CHUNKS} chunks.`,
    );
  }
  if (chunk.byteLength === 0) {
    throw new AsrError("MODEL_CACHE_IO_ERROR", "Model shard stream emitted an empty chunk.");
  }
  const nextBytes = receivedBytes + chunk.byteLength;
  if (nextBytes > expectedBytes) {
    throw new AsrError(
      "MODEL_SIZE_MISMATCH",
      `Model shard exceeded expectedBytes (${expectedBytes}).`,
    );
  }
  return nextBytes;
}

async function streamBodyToHandle(
  body: ReadableStream<Uint8Array>,
  handle: IAsrCacheWriteHandle,
  expectedBytes: number,
  signal?: AbortSignal,
): Promise<{ readonly bytes: number; readonly sha256: string }> {
  const reader = body.getReader();
  const hasher = new StreamingSha256();
  let receivedBytes = 0;
  try {
    for (let chunkCount = 0; chunkCount <= MAX_MODEL_DOWNLOAD_CHUNKS; chunkCount += 1) {
      assertNotAborted(signal);
      const { done, value } = await reader.read();
      if (done) {
        return { bytes: receivedBytes, sha256: hasher.digestHex() };
      }
      receivedBytes = validateStreamChunk(value, receivedBytes, expectedBytes, chunkCount);
      hasher.update(value);
      await handle.write(value);
    }
    throw new AsrError("MODEL_CACHE_IO_ERROR", "Model shard stream exceeded chunk bound.");
  } catch (err) {
    await reader.cancel().catch(() => undefined);
    throw err;
  } finally {
    reader.releaseLock();
  }
}

async function requireModelResponseBody(
  response: Response,
  allowedHosts: readonly string[],
  url: URL,
): Promise<ReadableStream<Uint8Array>> {
  if (response.url.length > 0) {
    try {
      validateModelDownloadUrl(response.url, allowedHosts);
    } catch (err) {
      await response.body?.cancel().catch(() => undefined);
      throw err;
    }
  }
  if (!response.ok || response.body === null) {
    await response.body?.cancel().catch(() => undefined);
    throw new AsrError(
      "MODEL_CACHE_IO_ERROR",
      `Model shard fetch failed with HTTP ${response.status}: ${url.pathname}`,
    );
  }
  return response.body;
}

/**
 * Isolated `<= 1.5 GiB` OPFS model cache manager for Worker 7.
 * Streams shards into `.tmp` while computing incremental SHA-256 in `O(1)` memory.
 */
export class AsrModelCacheManager {
  private readonly store: IAsrModelCacheStore;
  private readonly allowedHosts: readonly string[];
  private readonly maxCacheBytes: number;
  private readonly fetchImpl: typeof fetch;
  private readonly nowMs: () => number;
  private ensureTail: Promise<void> = Promise.resolve();

  public constructor(options: AsrModelCacheOptions) {
    this.store = options.store;
    this.allowedHosts = options.allowedHosts.map((host) => host.toLowerCase());
    const requestedBytes = options.maxCacheBytes ?? MAX_ASR_MODEL_CACHE_BYTES;
    if (!Number.isSafeInteger(requestedBytes) || requestedBytes <= 0) {
      throw new RangeError(`maxCacheBytes must be a positive safe integer, got ${requestedBytes}.`);
    }
    this.maxCacheBytes = Math.min(requestedBytes, MAX_ASR_MODEL_CACHE_BYTES);
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  /**
   * Ensure every file in `manifest` is cached, size-checked, and SHA-256 verified.
   * Serialized per manager so concurrent callers can never race eviction or exceed `maxCacheBytes`.
   */
  public ensureModel(
    rawManifest: AsrModelManifest,
    signal?: AbortSignal,
  ): Promise<{ readonly manifest: AsrModelManifest; readonly cachedBytes: number }> {
    const run = this.ensureTail.then(
      () => this.ensureModelSerialized(rawManifest, signal),
      () => this.ensureModelSerialized(rawManifest, signal),
    );
    this.ensureTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async ensureModelSerialized(
    rawManifest: AsrModelManifest,
    signal?: AbortSignal,
  ): Promise<{ readonly manifest: AsrModelManifest; readonly cachedBytes: number }> {
    const parsed = AsrModelManifestSchema.safeParse(rawManifest);
    if (!parsed.success) {
      throw new AsrError("MODEL_MANIFEST_INVALID", parsed.error.message);
    }
    const manifest = parsed.data;
    const activePaths = new Set(
      manifest.files.map((file) => entryPath(manifest.modelId, manifest.version, file.fileName)),
    );
    for (const file of manifest.files) {
      assertNotAborted(signal);
      await this.ensureSingleFile(manifest, file, activePaths, signal);
    }
    const finalEntries = await this.store.listEntries();
    return { manifest, cachedBytes: sumBytes(finalEntries) };
  }

  /** Return current total bytes stored in the ASR model cache. */
  public async getCachedBytes(): Promise<number> {
    const entries = await this.store.listEntries();
    return sumBytes(entries);
  }

  private async ensureSingleFile(
    manifest: AsrModelManifest,
    file: AsrModelFileSpec,
    activePaths: ReadonlySet<string>,
    signal?: AbortSignal,
  ): Promise<void> {
    const relativePath = entryPath(manifest.modelId, manifest.version, file.fileName);
    const hit = await this.checkCacheHit(relativePath, file);
    if (hit !== null) {
      await this.store.recordMetadata({ ...hit, lastAccessMs: this.nowMs() });
      return;
    }
    await this.evictForBytes(file.expectedBytes, activePaths);
    await this.fetchVerifiedShard(manifest, file, relativePath, signal);
  }

  private async checkCacheHit(
    relativePath: string,
    file: AsrModelFileSpec,
  ): Promise<CachedModelEntry | null> {
    const entries = await this.store.listEntries();
    const existing = entries.find(
      (entry) => entryPath(entry.modelId, entry.version, entry.fileName) === relativePath,
    );
    if (existing === undefined) {
      return null;
    }
    const actualSize = await this.store.getFileSize(relativePath);
    if (
      actualSize === file.expectedBytes &&
      existing.bytes === file.expectedBytes &&
      existing.sha256 === file.sha256
    ) {
      return existing;
    }
    await this.store.deleteMetadata(relativePath);
    await this.store.deleteFile(relativePath);
    return null;
  }

  private async evictForBytes(
    neededBytes: number,
    activePaths: ReadonlySet<string>,
  ): Promise<void> {
    const entries = await this.store.listEntries();
    let totalBytes = sumBytes(entries);
    if (totalBytes + neededBytes <= this.maxCacheBytes) {
      return;
    }
    const evictable = entries
      .filter((entry) => !activePaths.has(entryPath(entry.modelId, entry.version, entry.fileName)))
      .sort((a, b) => a.lastAccessMs - b.lastAccessMs);
    for (const candidate of evictable) {
      if (totalBytes + neededBytes <= this.maxCacheBytes) {
        break;
      }
      const path = entryPath(candidate.modelId, candidate.version, candidate.fileName);
      await this.store.deleteFile(path);
      await this.store.deleteMetadata(path);
      totalBytes -= candidate.bytes;
    }
    if (totalBytes + neededBytes > this.maxCacheBytes) {
      throw new AsrError(
        "MODEL_CACHE_QUOTA_EXCEEDED",
        `Cannot cache ${neededBytes} bytes within ${this.maxCacheBytes}-byte ASR cache budget.`,
      );
    }
  }

  private async fetchVerifiedShard(
    manifest: AsrModelManifest,
    file: AsrModelFileSpec,
    relativePath: string,
    signal?: AbortSignal,
  ): Promise<void> {
    const url = validateModelDownloadUrl(file.downloadUrl, this.allowedHosts);
    const response = await this.fetchImpl(url.toString(), {
      redirect: "error",
      ...(signal !== undefined ? { signal } : {}),
    });
    const body = await requireModelResponseBody(response, this.allowedHosts, url);
    const tempPath = tempPathFor(relativePath);
    const handle = await this.store.openTempWrite(tempPath);
    let committed = false;
    try {
      const result = await streamBodyToHandle(body, handle, file.expectedBytes, signal);
      if (result.bytes !== file.expectedBytes) {
        throw new AsrError(
          "MODEL_SIZE_MISMATCH",
          `Expected ${file.expectedBytes} bytes, received ${result.bytes}.`,
        );
      }
      if (result.sha256 !== file.sha256) {
        throw new AsrError(
          "MODEL_HASH_MISMATCH",
          `SHA-256 mismatch for ${file.fileName}: got ${result.sha256}.`,
        );
      }
      await handle.commit(relativePath);
      committed = true;
      const entriesAfterCommit = await this.store.listEntries();
      if (sumBytes(entriesAfterCommit) + file.expectedBytes > this.maxCacheBytes) {
        throw new AsrError(
          "MODEL_CACHE_QUOTA_EXCEEDED",
          `Committing ${file.fileName} would exceed the ${this.maxCacheBytes}-byte ASR cache budget.`,
        );
      }
      await this.store.recordMetadata({
        modelId: manifest.modelId,
        version: manifest.version,
        fileName: file.fileName,
        bytes: file.expectedBytes,
        sha256: file.sha256,
        lastAccessMs: this.nowMs(),
      });
    } catch (err) {
      if (committed) {
        await safeDeleteFile(this.store, relativePath);
        await safeDeleteMetadata(this.store, relativePath);
      } else {
        await safeAbortHandle(handle);
      }
      throw err;
    }
  }
}
