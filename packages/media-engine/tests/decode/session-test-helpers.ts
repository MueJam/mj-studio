import { vi } from "vitest";
import type {
  IDecodedFrameHandle,
  IDpbHandleAuditor,
  IEncodedPacketChunk,
  IGpuFrameUploaderPort,
  IGpuTextureHandle,
  IPacketSliceReader,
  IPacketSliceRequest,
  ITextureCachePort,
  ITextureLease,
  IVideoDecoderPort,
  TextureCacheKey,
  TexturePixelFormat,
} from "../../src/decode/types";
import { SeekableVideoDecoderSession } from "../../src/decode/video-decoder-session";
import { buildVfrSampleIndex, FLICKS_PER_SECOND, type VfrSampleIndex } from "../../src/ingest";

export function buildIndex(frames: number, gopSize = 100, fps = 30): VfrSampleIndex {
  const durSec = 1 / fps;
  return buildVfrSampleIndex(
    Array.from({ length: frames }, (_, idx) => ({
      timestampSec: idx * durSec,
      durationSec: durSec,
      isKeyFrame: idx % gopSize === 0,
    })),
  );
}

export function entryAt(index: VfrSampleIndex, decodeIdx: number) {
  const entry = index.decodeEntries[decodeIdx];
  if (!entry) throw new Error(`Missing entry ${decodeIdx}`);
  return entry;
}

export function makeFrame(timestampUs: number, widthPx = 1920, heightPx = 1080) {
  const frame = {
    timestamp: timestampUs,
    duration: 33_333,
    displayWidth: widthPx,
    displayHeight: heightPx,
    closedCount: 0,
    close: vi.fn(() => {
      frame.closedCount += 1;
    }),
  };
  return frame;
}

export function makeTex(
  width = 1920,
  height = 1080,
  fmt: TexturePixelFormat = "rgba8unorm",
): IGpuTextureHandle {
  return { width, height, format: fmt, createView: vi.fn(() => ({})), destroy: vi.fn() };
}

export function keyStr(k: TextureCacheKey): string {
  return `${k.assetSha256}:${k.variant}:${k.ptsFlicks}:${k.format}`;
}

export function ptsUs(entry: { readonly ptsFlicks: number }): number {
  return Math.round((entry.ptsFlicks / FLICKS_PER_SECOND) * 1_000_000);
}

function toMockChunk(index: VfrSampleIndex, decodeIdx: number): IEncodedPacketChunk | null {
  const entry = index.decodeEntries[decodeIdx];
  if (!entry) return null;
  return {
    data: new Uint8Array([entry.decodeIndex & 0xff]),
    type: entry.isKeyFrame ? "key" : "delta",
    timestampUs: ptsUs(entry),
    durationUs: Math.round((entry.durationFlicks / FLICKS_PER_SECOND) * 1_000_000),
    decodeIndex: entry.decodeIndex,
    cursorToken: entry.decodeIndex,
  };
}

export interface DecoderHarness {
  port: IVideoDecoderPort;
  chunks: IEncodedPacketChunk[];
  emitOutput: (f: IDecodedFrameHandle) => void;
  emitError: (e: unknown) => void;
  fireDequeue: () => void;
  setState: (s: "unconfigured" | "configured" | "closed") => void;
  setQueueSize: (n: number) => void;
  createDecoder: ReturnType<typeof vi.fn>;
}

export function makeDecoderHarness(
  onDecode?: (c: IEncodedPacketChunk, h: DecoderHarness) => void,
): DecoderHarness {
  let state: "unconfigured" | "configured" | "closed" = "unconfigured";
  let queueSize = 0;
  const listeners = new Set<() => void>();
  let cb: { output: (f: IDecodedFrameHandle) => void; error: (e: unknown) => void } | null = null;
  const chunks: IEncodedPacketChunk[] = [];
  const port: IVideoDecoderPort = {
    get state() {
      return state;
    },
    get decodeQueueSize() {
      return queueSize;
    },
    configure: vi.fn(() => {
      state = "configured";
    }),
    decode: vi.fn((c) => {
      chunks.push(c);
      onDecode?.(c, h);
    }),
    flush: vi.fn(async () => {}),
    reset: vi.fn(() => {
      state = "unconfigured";
    }),
    close: vi.fn(() => {
      state = "closed";
    }),
    addEventListener: vi.fn((_t, l) => listeners.add(l)),
    removeEventListener: vi.fn((_t, l) => listeners.delete(l)),
  };
  const h: DecoderHarness = {
    chunks,
    port,
    emitOutput: (f) => cb?.output(f),
    emitError: (e) => cb?.error(e),
    fireDequeue: () => {
      for (const l of listeners) l();
    },
    setState: (s) => {
      state = s;
    },
    setQueueSize: (n) => {
      queueSize = n;
    },
    createDecoder: vi.fn((callbacks) => {
      cb = callbacks;
      return port;
    }),
  };
  return h;
}

export function createSessionFixture(
  opts: {
    frames?: number;
    gopSize?: number;
    onDecode?: (c: IEncodedPacketChunk, h: DecoderHarness) => void;
  } = {},
) {
  const index = buildIndex(opts.frames ?? 10, opts.gopSize ?? 100);
  const open = new Set<IDecodedFrameHandle>();
  const auditor: IDpbHandleAuditor = {
    onFrameOpen: vi.fn((f) => open.add(f)),
    onExternalTextureImport: vi.fn(),
    onCommandEncode: vi.fn(),
    onQueueSubmit: vi.fn(),
    onFrameClose: vi.fn((f) => open.delete(f)),
    onTextureAllocate: vi.fn(),
    onTextureDestroy: vi.fn(),
    getSummary: vi.fn(),
  };
  const map = new Map<string, IGpuTextureHandle>();
  const cache: ITextureCachePort = {
    maxBudgetBytes: 64 * 1024 * 1024,
    getAndPin: vi.fn((k): ITextureLease | null => {
      const t = map.get(keyStr(k));
      return t ? { texture: t, cacheKey: k, release: vi.fn() } : null;
    }),
    evictToFit: vi.fn(),
    putAndPin: vi.fn((k, tex): ITextureLease => {
      map.set(keyStr(k), tex);
      return { texture: tex, cacheKey: k, release: vi.fn() };
    }),
    invalidateAll: vi.fn(() => {
      const n = map.size;
      map.clear();
      return n;
    }),
    getStats: vi.fn(),
  };
  const requests: IPacketSliceRequest[] = [];
  const reader: IPacketSliceReader = {
    async *readPacketSlice(req, signal) {
      requests.push(req);
      const start =
        req.resumeFromCursor !== undefined
          ? Number(req.resumeFromCursor) + 1
          : req.startDecodeIndex;
      for (let off = 0; off < req.maxPackets && !signal?.aborted; off += 1) {
        const chunk = toMockChunk(index, start + off);
        if (chunk === null) return;
        yield chunk;
      }
    },
  };
  const h = makeDecoderHarness(opts.onDecode);
  const uploadSpy = vi.fn(
    (f: IDecodedFrameHandle, w: number, ht: number, fmt: TexturePixelFormat) => {
      f.close();
      auditor.onFrameClose(f);
      return makeTex(w, ht, fmt);
    },
  );
  const gpuUploader: IGpuFrameUploaderPort = {
    uploadVideoFrameToTexture: uploadSpy,
    invalidateDeviceResources: vi.fn(),
  };
  const session = new SeekableVideoDecoderSession({
    assetSha256: "asset-1",
    variant: "master",
    index,
    masterWidthPx: 1920,
    masterHeightPx: 1080,
    targetFormat: "rgba8unorm",
    decoderConfig: { codec: "avc1" },
    packetReader: reader,
    createDecoder: h.createDecoder,
    gpuUploader,
    textureCache: cache,
    auditor,
  });
  return { index, open, auditor, map, cache, requests, h, uploadSpy, gpuUploader, session };
}
