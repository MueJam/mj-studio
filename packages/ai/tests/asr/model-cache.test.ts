import { describe, expect, it, vi } from "vitest";
import { AsrModelCacheManager, validateModelDownloadUrl } from "../../src/asr/model-cache";
import { encodeBitLengthTrailer, StreamingSha256 } from "../../src/asr/sha256";
import { AsrError, type AsrModelManifest, MAX_ASR_MODEL_CACHE_BYTES } from "../../src/asr/types";
import { InMemoryModelCacheStore, makeResponse, sha256Hex } from "./model-cache-harness";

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
    expect(store.deletedTempPaths).toContain("parakeet-tdt-0.6b/v1.0.0/.tmp-encoder.onnx");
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

  it("serializes concurrent ensureModel calls so maxCacheBytes is never exceeded", async () => {
    const store = new InMemoryModelCacheStore();
    const payloadA = new Uint8Array(100).fill(1);
    const payloadB = new Uint8Array(100).fill(2);
    const manifestA: AsrModelManifest = {
      modelId: "model-a",
      version: "v1",
      files: [
        {
          fileName: "a.onnx",
          downloadUrl: "https://cdn.muejam.studio/models/a.onnx",
          expectedBytes: 100,
          sha256: sha256Hex(payloadA),
        },
      ],
    };
    const manifestB: AsrModelManifest = {
      modelId: "model-b",
      version: "v1",
      files: [
        {
          fileName: "b.onnx",
          downloadUrl: "https://cdn.muejam.studio/models/b.onnx",
          expectedBytes: 100,
          sha256: sha256Hex(payloadB),
        },
      ],
    };
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      return makeResponse(url.endsWith("a.onnx") ? payloadA : payloadB, url);
    });
    const manager = new AsrModelCacheManager({
      store,
      allowedHosts: ["cdn.muejam.studio"],
      maxCacheBytes: 150,
      fetchImpl: fetchMock,
    });
    const results = await Promise.all([
      manager.ensureModel(manifestA),
      manager.ensureModel(manifestB),
    ]);
    expect(results).toHaveLength(2);
    const metadataTotal = Array.from(store.metadata.values()).reduce(
      (sum, entry) => sum + entry.bytes,
      0,
    );
    expect(metadataTotal).toBeLessThanOrEqual(150);
    expect(store.metadata.size).toBe(1);
    expect(store.files.size).toBe(1);
    expect(store.openHandleCount).toBe(0);
  });

  it("fetches a shared manifest only once for concurrent ensureModel callers", async () => {
    const store = new InMemoryModelCacheStore();
    const fetchMock = vi.fn<typeof fetch>(async () =>
      makeResponse(payload, "https://cdn.muejam.studio/models/encoder.onnx"),
    );
    const manager = new AsrModelCacheManager({
      store,
      allowedHosts: ["cdn.muejam.studio"],
      fetchImpl: fetchMock,
    });
    const [first, second] = await Promise.all([
      manager.ensureModel(baseManifest),
      manager.ensureModel(baseManifest),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first.cachedBytes).toBe(payload.byteLength);
    expect(second.cachedBytes).toBe(payload.byteLength);
    expect(store.metadata.size).toBe(1);
    expect(store.openHandleCount).toBe(0);
  });

  it("enforces maxCacheBytes across separate manager instances sharing one store", async () => {
    const store = new InMemoryModelCacheStore();
    const makeManifest = (id: string, fill: number): AsrModelManifest => {
      const data = new Uint8Array(100).fill(fill);
      return {
        modelId: id,
        version: "v1",
        files: [
          {
            fileName: "shard.onnx",
            downloadUrl: `https://cdn.muejam.studio/models/${id}.onnx`,
            expectedBytes: 100,
            sha256: sha256Hex(data),
          },
        ],
      };
    };
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      const fill = url.includes("model-a") ? 1 : 2;
      return makeResponse(new Uint8Array(100).fill(fill), url);
    });
    const options = {
      store,
      allowedHosts: ["cdn.muejam.studio"],
      maxCacheBytes: 150,
      fetchImpl: fetchMock,
    };
    const managerA = new AsrModelCacheManager(options);
    const managerB = new AsrModelCacheManager(options);
    await Promise.all([
      managerA.ensureModel(makeManifest("model-a", 1)),
      managerB.ensureModel(makeManifest("model-b", 2)),
    ]);
    const total = Array.from(store.metadata.values()).reduce((sum, e) => sum + e.bytes, 0);
    expect(total).toBeLessThanOrEqual(150);
    expect(store.metadata.size).toBe(1);
    expect(store.files.size).toBe(1);
    expect(store.openHandleCount).toBe(0);
  });
});
