import { describe, expect, it, vi } from "vitest";
import { AsrModelCacheManager } from "../../src/asr/model-cache";
import type { AsrModelManifest } from "../../src/asr/types";
import {
  InMemoryModelCacheStore,
  makeCustomResponse,
  makeResponse,
  sha256Hex,
} from "./model-cache-harness";

const PAYLOAD = new Uint8Array(128).map((_, idx) => idx % 251);
const BASE_MANIFEST: AsrModelManifest = {
  modelId: "parakeet-tdt-0.6b",
  version: "v1.0.0",
  files: [
    {
      fileName: "encoder.onnx",
      downloadUrl: "https://cdn.muejam.studio/models/encoder.onnx",
      expectedBytes: PAYLOAD.byteLength,
      sha256: sha256Hex(PAYLOAD),
    },
  ],
};

function createManager(
  store: InMemoryModelCacheStore,
  fetchImpl: typeof fetch,
): AsrModelCacheManager {
  return new AsrModelCacheManager({
    store,
    allowedHosts: ["cdn.muejam.studio"],
    fetchImpl,
  });
}

describe("AsrModelCacheManager hostile downloads and temp namespace", () => {
  it("cancels the response body when response.url points to a disallowed host", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(PAYLOAD);
      },
      cancel() {
        cancelled = true;
      },
    });
    const store = new InMemoryModelCacheStore();
    const manager = createManager(
      store,
      vi.fn<typeof fetch>(async () =>
        makeCustomResponse(body, "https://attacker.example.com/encoder.onnx"),
      ),
    );
    await expect(manager.ensureModel(BASE_MANIFEST)).rejects.toMatchObject({
      code: "DISALLOWED_MODEL_URL",
    });
    expect(cancelled).toBe(true);
    expect(store.openHandleCount).toBe(0);
  });

  it("rejects zero-length chunks, cancels the stream, and aborts the temp handle", async () => {
    let cancelled = false;
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulls >= 3) {
          controller.close();
          return;
        }
        pulls += 1;
        controller.enqueue(new Uint8Array(0));
      },
      cancel() {
        cancelled = true;
      },
    });
    const store = new InMemoryModelCacheStore();
    const manager = createManager(
      store,
      vi.fn<typeof fetch>(async () =>
        makeCustomResponse(body, "https://cdn.muejam.studio/models/encoder.onnx"),
      ),
    );
    await expect(manager.ensureModel(BASE_MANIFEST)).rejects.toMatchObject({
      code: "MODEL_CACHE_IO_ERROR",
    });
    expect(cancelled).toBe(true);
    expect(store.openHandleCount).toBe(0);
    expect(store.deletedTempPaths).toContain("parakeet-tdt-0.6b/v1.0.0/.tmp-encoder.onnx");
  });

  it("cancels an oversize stream and aborts the temp handle", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(PAYLOAD.byteLength + 1));
      },
      cancel() {
        cancelled = true;
      },
    });
    const store = new InMemoryModelCacheStore();
    const manager = createManager(
      store,
      vi.fn<typeof fetch>(async () =>
        makeCustomResponse(body, "https://cdn.muejam.studio/models/encoder.onnx"),
      ),
    );
    await expect(manager.ensureModel(BASE_MANIFEST)).rejects.toMatchObject({
      code: "MODEL_SIZE_MISMATCH",
    });
    expect(cancelled).toBe(true);
    expect(store.openHandleCount).toBe(0);
    expect(store.deletedTempPaths).toContain("parakeet-tdt-0.6b/v1.0.0/.tmp-encoder.onnx");
  });

  it("never collides temp files with a valid final shard whose name ends in .tmp", async () => {
    const shardA = new Uint8Array([1, 2, 3, 4]);
    const shardB = new Uint8Array([5, 6, 7, 8]);
    const manifest: AsrModelManifest = {
      modelId: "parakeet-tdt-0.6b",
      version: "v1.0.0",
      files: [
        {
          fileName: "shard.tmp",
          downloadUrl: "https://cdn.muejam.studio/models/a",
          expectedBytes: shardA.byteLength,
          sha256: sha256Hex(shardA),
        },
        {
          fileName: "shard",
          downloadUrl: "https://cdn.muejam.studio/models/b",
          expectedBytes: shardB.byteLength,
          sha256: sha256Hex(shardB),
        },
      ],
    };
    const store = new InMemoryModelCacheStore();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      return makeResponse(url.endsWith("/a") ? shardA : shardB, url);
    });
    const manager = createManager(store, fetchMock);
    await manager.ensureModel(manifest);

    const base = "parakeet-tdt-0.6b/v1.0.0";
    expect(Array.from(store.files.get(`${base}/shard.tmp`) ?? [])).toEqual(Array.from(shardA));
    expect(Array.from(store.files.get(`${base}/shard`) ?? [])).toEqual(Array.from(shardB));
    expect(store.openedTempPaths).not.toContain(`${base}/shard.tmp`);
    expect(store.openedTempPaths).toEqual([`${base}/.tmp-shard.tmp`, `${base}/.tmp-shard`]);
    expect(store.files.size).toBe(2);
    expect(store.metadata.size).toBe(2);
    expect(store.openHandleCount).toBe(0);
  });
});
