import { describe, expect, it, vi } from "vitest";
import type { TexturePoolTierMiB } from "../../src/capabilities";
import {
  assertCleanSummary,
  createDpbHandleAuditor,
  GpuExternalTextureUploader,
  type IDecodedFrameHandle,
  type IEncodedPacketChunk,
  type IGpuCommandEncoderPort,
  type IGpuDevicePort,
  type IGpuRenderPassPort,
  type IGpuTextureHandle,
  type IPacketSliceReader,
  type IVideoDecoderPort,
  SeekableVideoDecoderSession,
  TieredGpuTextureCache,
} from "../../src/decode";
import { buildVfrSampleIndex, FLICKS_PER_SECOND, type VfrSampleIndex } from "../../src/ingest";

const BYTES_PER_MIB = 1024 * 1024;
const PROXY_WIDTH_PX = 1280;
const PROXY_HEIGHT_PX = 720;

function createAuditedMockGpuDevice(): IGpuDevicePort {
  return {
    createTexture(descriptor): IGpuTextureHandle {
      let destroyed = false;
      return {
        width: descriptor.size.width,
        height: descriptor.size.height,
        format: descriptor.format,
        createView: () => ({ destroyed }),
        destroy: () => {
          destroyed = true;
        },
      };
    },
    importExternalTexture: () => ({}),
    createShaderModule: () => ({}),
    createSampler: () => ({}),
    createRenderPipeline: () => ({ getBindGroupLayout: () => ({}) }),
    createBindGroup: () => ({}),
    createCommandEncoder(): IGpuCommandEncoderPort {
      const pass: IGpuRenderPassPort = {
        setPipeline() {},
        setBindGroup() {},
        draw() {},
        end() {},
      };
      return { beginRenderPass: () => pass, finish: () => ({}) };
    },
    queue: { submit() {} },
  };
}

function buildBFrameProxyIndex(frameCount: number, gopSize = 24): VfrSampleIndex {
  const frameSec = 1 / 30;
  const rawPackets = Array.from({ length: frameCount }, (_, decodeIdx) => {
    const gopOffset = decodeIdx % gopSize;
    const isKey = gopOffset === 0;
    let ptsSlot = decodeIdx;
    if (!isKey && gopOffset % 3 === 1 && decodeIdx + 1 < frameCount) ptsSlot = decodeIdx + 1;
    else if (!isKey && gopOffset % 3 === 2) ptsSlot = decodeIdx - 1;
    return { timestampSec: ptsSlot * frameSec, durationSec: frameSec, isKeyFrame: isKey };
  });
  return buildVfrSampleIndex(rawPackets);
}

function buildChunkFromEntry(
  index: VfrSampleIndex,
  decodeIndex: number,
): IEncodedPacketChunk | null {
  const entry = index.decodeEntries[decodeIndex];
  if (entry === undefined) return null;
  return {
    data: new Uint8Array([entry.decodeIndex & 0xff]),
    type: entry.isKeyFrame ? "key" : "delta",
    timestampUs: Math.round((entry.ptsFlicks / FLICKS_PER_SECOND) * 1_000_000),
    durationUs: Math.round((entry.durationFlicks / FLICKS_PER_SECOND) * 1_000_000),
    decodeIndex: entry.decodeIndex,
    cursorToken: entry.decodeIndex,
  };
}

function makeSliceReader(index: VfrSampleIndex): IPacketSliceReader {
  return {
    async *readPacketSlice(req, signal) {
      const start =
        req.resumeFromCursor !== undefined
          ? Number(req.resumeFromCursor) + 1
          : req.startDecodeIndex;
      for (let off = 0; off < req.maxPackets && !signal?.aborted; off += 1) {
        const chunk = buildChunkFromEntry(index, start + off);
        if (chunk === null) return;
        yield chunk;
      }
    },
  };
}

function emitMicrotaskFrame(
  ready: IEncodedPacketChunk,
  isConfigured: () => boolean,
  onOutput: (frame: IDecodedFrameHandle) => void,
): void {
  const frame: IDecodedFrameHandle = {
    timestamp: ready.timestampUs,
    duration: ready.durationUs,
    displayWidth: PROXY_WIDTH_PX,
    displayHeight: PROXY_HEIGHT_PX,
    close() {},
  };
  queueMicrotask(() => {
    if (isConfigured()) onOutput(frame);
  });
}

function createRealWiredSession(tierMiB: TexturePoolTierMiB, frameCount = 240) {
  const index = buildBFrameProxyIndex(frameCount, 24);
  const auditor = createDpbHandleAuditor(1, tierMiB * BYTES_PER_MIB);
  const cache = new TieredGpuTextureCache(tierMiB, auditor);
  const gpuUploader = new GpuExternalTextureUploader(createAuditedMockGpuDevice(), auditor);

  const session = new SeekableVideoDecoderSession({
    assetSha256: `proxy-${tierMiB}`,
    variant: "proxy",
    index,
    masterWidthPx: PROXY_WIDTH_PX,
    masterHeightPx: PROXY_HEIGHT_PX,
    targetFormat: "rgba8unorm",
    decoderConfig: {
      codec: "avc1.4d001f",
      codedWidth: PROXY_WIDTH_PX,
      codedHeight: PROXY_HEIGHT_PX,
    },
    packetReader: makeSliceReader(index),
    createDecoder: (callbacks) => {
      let state: "unconfigured" | "configured" | "closed" = "unconfigured";
      let pending: IEncodedPacketChunk[] = [];
      const port: IVideoDecoderPort = {
        get state() {
          return state;
        },
        get decodeQueueSize() {
          return 0;
        },
        configure: () => {
          state = "configured";
          pending = [];
        },
        decode: (chunk) => {
          pending.push(chunk);
          if (pending.length < 2) return;
          const ready = pending.shift();
          if (ready) emitMicrotaskFrame(ready, () => state === "configured", callbacks.output);
        },
        flush: async () => {
          for (const ready of pending.splice(0)) {
            callbacks.output({
              timestamp: ready.timestampUs,
              duration: ready.durationUs,
              displayWidth: PROXY_WIDTH_PX,
              displayHeight: PROXY_HEIGHT_PX,
              close() {},
            });
          }
        },
        reset: () => {
          state = "unconfigured";
          pending = [];
        },
        close: () => {
          state = "closed";
          pending = [];
        },
      };
      return port;
    },
    gpuUploader,
    textureCache: cache,
    auditor,
  });

  return { index, auditor, cache, session };
}

async function runSingleAuditStep(
  session: SeekableVideoDecoderSession,
  ptsFlicks: number,
  shouldAbortBurst: boolean,
  latenciesMs: number[],
): Promise<void> {
  const controller = new AbortController();
  const seekPromise = session.seekAtFlicks(ptsFlicks, controller.signal);
  if (shouldAbortBurst) {
    controller.abort();
    const res = await seekPromise;
    if (res.status === "ready") res.release();
    return;
  }
  const result = await seekPromise;
  expect(result.status).toBe("ready");
  if (result.status !== "ready") return;
  latenciesMs.push(result.seekLatencyMs);
  result.release();
  result.release();
}

describe("1,000-seek DPB handle auditor & algorithmic proxy scrub gate", () => {
  it.each([128, 256, 512] as const)(
    "executes 1,000 randomized proxy seeks on %d MiB tier with 0 leaks, 0 ordering errors, and <= 45 ms mocked algorithmic latency",
    async (tierMiB) => {
      const { index, auditor, cache, session } = createRealWiredSession(tierMiB, 240);
      let seed = 0x1357_2468 + tierMiB;
      const nextInt = (maxExclusive: number): number => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed % maxExclusive;
      };

      const latenciesMs: number[] = [];
      for (let step = 0; step < 1_000; step += 1) {
        const entry = index.decodeEntries[nextInt(index.decodeEntries.length)];
        if (!entry) throw new Error("Missing VFR entry");
        await runSingleAuditStep(session, entry.ptsFlicks, step % 37 === 36, latenciesMs);
      }

      session.dispose();
      const preInvalidateStats = cache.getStats();
      const preInvalidateSummary = auditor.getSummary();

      // Note: Real hardware NVDEC/VideoToolbox latency runs in T-032 Playwright E2E;
      // this gate measures mocked session + cache + uploader algorithmic/handle overhead.
      expect(Math.max(...latenciesMs)).toBeLessThanOrEqual(45);
      expect(preInvalidateSummary.leakedFrames).toBe(0);
      expect(preInvalidateSummary.maxConcurrentOpenFrames).toBeLessThanOrEqual(1);
      expect(preInvalidateSummary.submitBeforeCloseViolations).toBe(0);
      expect(preInvalidateSummary.peakVramBytes).toBeLessThanOrEqual(tierMiB * BYTES_PER_MIB);
      expect(preInvalidateSummary.allocatedTextures).toBe(
        preInvalidateSummary.destroyedTextures + preInvalidateStats.entryCount,
      );

      cache.invalidateAll();
      assertCleanSummary(auditor.getSummary(), 1, tierMiB * BYTES_PER_MIB);
      vi.restoreAllMocks();
    },
  );
});
