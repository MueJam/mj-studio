import { describe, expect, it, vi } from "vitest";
import { AsrModelCacheManager, validateModelDownloadUrl } from "../../src/asr/model-cache";
import { encodeBitLengthTrailer, StreamingSha256 } from "../../src/asr/sha256";
import {
  AsrError,
  type AsrModelManifest,
  type CachedModelEntry,
  type IAsrCacheWriteHandle,
  type IAsrModelCacheStore,
  MAX_ASR_MODEL_CACHE_BYTES,
} from "../../src/asr/types";

class InMemoryModelCacheStore implements IAsrModelCacheStore {
  public readonly files = new Map<string, Uint8Array>();
  public readonly metadata = new Map<string, CachedModelEntry>();
  public readonly deletedTempPaths: string[] = [];
  public openHandleCount = 0;

  public async listEntries(): Promise<readonly CachedModelEntry[]> {
    return Array.from(this.metadata.values());
  }

  public async getFileSize(relativePath: string): Promise<number | null> {
    const file = this.files.get(relativePath);
    return file !== undefined ? file.byteLength : null;
  }

  public async openTempWrite(tempPath: string): Promise<IAsrCacheWriteHandle> {
    const chunks: Uint8Array[] = [];
    let closed = false;
    this.openHandleCount += 1;
    const store = this;
    return {
      async write(chunk: Uint8Array): Promise<void> {
        chunks.push(chunk.slice());
      },
      async commit(finalPath: string): Promise<void> {
        if (!closed) {
          closed = true;
          store.openHandleCount -= 1;
        }
        const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }
        store.files.set(finalPath, merged);
      },
      async abort(): Promise<void> {
        if (!closed) {
          closed = true;
          store.openHandleCount -= 1;
        }
        store.deletedTempPaths.push(tempPath);
      },
    };
  }

  public async deleteFile(relativePath: string): Promise<void> {
    this.files.delete(relativePath);
  }

  public async recordMetadata(entry: CachedModelEntry): Promise<void> {
    this.metadata.set(`${entry.modelId}/${entry.version}/${entry.fileName}`, entry);
  }

  public async deleteMetadata(relativePath: string): Promise<void> {
    this.metadata.delete(relativePath);
  }
}

function sha256Hex(data: Uint8Array): string {
  const h = new StreamingSha256();
  h.update(data);
  return h.digestHex();
}

function makeByteStream(data: Uint8Array, chunkSize = 7): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < data.byteLength; i += chunkSize) {
        controller.enqueue(data.subarray(i, Math.min(data.byteLength, i + chunkSize)));
      }
      controller.close();
    },
  });
}

function makeResponse(data: Uint8Array, responseUrl: string): Response {
  const response = new Response(makeByteStream(data), { status: 200 });
  Object.defineProperty(response, "url", { value: responseUrl });
  return response;
}

describe("StreamingSha256", () => {
  it("matches NIST vectors for 'abc' and multi-block payloads", () => {
    const abc = new StreamingSha256();
    abc.update(new TextEncoder().encode("abc"));
    expect(abc.digestHex()).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );

    const multiBlock = new TextEncoder().encode(
      "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq",
    );
    const h = new StreamingSha256();
    h.update(multiBlock.subarray(0, 17));
    h.update(multiBlock.subarray(17, 43));
    h.update(multiBlock.subarray(43));
    expect(h.digestHex()).toBe("248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
  });

  it("encodes 64-bit bit-length trailers accurately across the 512 MiB boundary", () => {
    const readPair = (bytes: number): [number, number] => {
      const view = new DataView(encodeBitLengthTrailer(bytes).buffer);
      return [view.getUint32(0, false), view.getUint32(4, false)];
    };
    expect(readPair(0x2000_0000 - 1)).toEqual([0, 0xffff_fff8]);
    expect(readPair(0x2000_0000)).toEqual([1, 0]);
    expect(readPair(0x2000_0000 + 1)).toEqual([1, 8]);
    expect(readPair(MAX_ASR_MODEL_CACHE_BYTES)).toEqual([3, 0]);
  });
});

describe("validateModelDownloadUrl", () => {
  it("accepts allowlisted HTTPS hosts and rejects HTTP, credentials, ports, IPs, and unknown hosts", () => {
    const allowed = ["cdn.muejam.studio"];
    expect(validateModelDownloadUrl("https://cdn.muejam.studio/asr/v1.onnx", allowed).host).toBe(
      "cdn.muejam.studio",
    );
    for (const bad of [
      "http://cdn.muejam.studio/asr/v1.onnx",
      "https://user:pass@cdn.muejam.studio/asr/v1.onnx",
      "https://cdn.muejam.studio:8443/asr/v1.onnx",
      "https://127.0.0.1/asr/v1.onnx",
      "https://[::1]/asr/v1.onnx",
      "https://evil.example.com/asr/v1.onnx",
    ]) {
      expect(() => validateModelDownloadUrl(bad, allowed)).toThrowError(AsrError);
    }
  });
});

describe("AsrModelCacheManager", () => {
  const payload = new Uint8Array(128).map((_, idx) => idx % 251);
  const digest = sha256Hex(payload);
  const baseManifest: AsrModelManifest = {
    modelId: "parakeet-tdt-0.6b",
    version: "v1.0.0",
    files: [
      {
        fileName: "encoder.onnx",
        downloadUrl: "https://cdn.muejam.studio/models/encoder.onnx",
        expectedBytes: payload.byteLength,
        sha256: digest,
      },
    ],
  };

  it("streams verified shard with redirect:'error', reuses intact hit, and closes all handles", async () => {
    const store = new InMemoryModelCacheStore();
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      expect(init?.redirect).toBe("error");
      return makeResponse(payload, "https://cdn.muejam.studio/models/encoder.onnx");
    });
    const manager = new AsrModelCacheManager({
      store,
      allowedHosts: ["cdn.muejam.studio"],
      fetchImpl: fetchMock,
    });

    await manager.ensureModel(baseManifest);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(store.openHandleCount).toBe(0);

    // Second call hits cache without refetching.
    await manager.ensureModel(baseManifest);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Truncated cache file forces clean re-download.
    store.files.set("parakeet-tdt-0.6b/v1.0.0/encoder.onnx", payload.subarray(0, 10));
    await manager.ensureModel(baseManifest);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(store.openHandleCount).toBe(0);
  });

  it("rejects >1.5 GiB manifests, path traversal segments, and duplicate fileNames", async () => {
    const store = new InMemoryModelCacheStore();
    const manager = new AsrModelCacheManager({ store, allowedHosts: ["cdn.muejam.studio"] });
    const baseFile = baseManifest.files[0];
    if (baseFile === undefined) {
      throw new Error("Expected base manifest file.");
    }
    await expect(
      manager.ensureModel({
        ...baseManifest,
        modelId: "../escape",
      }),
    ).rejects.toThrowError(AsrError);
    await expect(
      manager.ensureModel({
        ...baseManifest,
        files: [baseFile, baseFile],
      }),
    ).rejects.toThrowError(AsrError);
    await expect(
      manager.ensureModel({
        ...baseManifest,
        files: [
          { ...baseFile, fileName: "a.onnx", expectedBytes: 1_000_000_000 },
          { ...baseFile, fileName: "b.onnx", expectedBytes: 1_000_000_000 },
        ],
      }),
    ).rejects.toThrowError(AsrError);
  });

  it("blocks redirect-host bypass, deletes .tmp on hash mismatch, and LRU-evicts old versions", async () => {
    const store = new InMemoryModelCacheStore();
    const redirectFetch = vi.fn<typeof fetch>(async () =>
      makeResponse(payload, "https://attacker.example.com/encoder.onnx"),
    );
    const redirectMgr = new AsrModelCacheManager({
      store,
      allowedHosts: ["cdn.muejam.studio"],
      fetchImpl: redirectFetch,
    });
    await expect(redirectMgr.ensureModel(baseManifest)).rejects.toThrowError(AsrError);

    const badHashFetch = vi.fn<typeof fetch>(async () =>
      makeResponse(
        new Uint8Array(payload.byteLength).fill(9),
        "https://cdn.muejam.studio/models/encoder.onnx",
      ),
    );
    const badHashMgr = new AsrModelCacheManager({
      store,
      allowedHosts: ["cdn.muejam.studio"],
      fetchImpl: badHashFetch,
    });
    await expect(badHashMgr.ensureModel(baseManifest)).rejects.toThrowError(AsrError);
    expect(store.deletedTempPaths).toContain("parakeet-tdt-0.6b/v1.0.0/encoder.onnx.tmp");
    expect(store.openHandleCount).toBe(0);

    // LRU eviction: seed an older model occupying 150 bytes under a 200-byte cap.
    store.files.set("old/v0/w.onnx", new Uint8Array(150));
    store.metadata.set("old/v0/w.onnx", {
      modelId: "old",
      version: "v0",
      fileName: "w.onnx",
      bytes: 150,
      sha256: "b".repeat(64),
      lastAccessMs: 1,
    });
    const okFetch = vi.fn<typeof fetch>(async () =>
      makeResponse(payload, "https://cdn.muejam.studio/models/encoder.onnx"),
    );
    const lruMgr = new AsrModelCacheManager({
      store,
      allowedHosts: ["cdn.muejam.studio"],
      maxCacheBytes: 200,
      fetchImpl: okFetch,
      nowMs: () => 10,
    });
    await lruMgr.ensureModel(baseManifest);
    expect(store.files.has("old/v0/w.onnx")).toBe(false);
    expect(store.files.has("parakeet-tdt-0.6b/v1.0.0/encoder.onnx")).toBe(true);
  });
});
