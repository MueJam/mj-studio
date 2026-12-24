import type { Input, VideoSample, VideoSampleSink } from "mediabunny";

const MAX_CACHED_SOURCES = 3;
const MAX_FRAME_EDGE_PX = 1600;
const SAMPLE_TIMEOUT_MS = 4_000;

interface ScrubEntry {
  readonly url: string;
  source: Blob | null;
  onReady: (() => void) | null;
  input: Input | null;
  sink: VideoSampleSink | null;
  canvas: HTMLCanvasElement | null;
  ctx: CanvasRenderingContext2D | null;
  desiredSec: number | null;
  decodedSec: number | null;
  missedSec: number | null;
  busy: boolean;
  ready: boolean;
  failed: boolean;
}

const entries = new Map<string, ScrubEntry>();

function disposeEntry(entry: ScrubEntry): void {
  try {
    entry.input?.dispose();
  } catch {
    // Input already disposed.
  }
  entry.input = null;
  entry.sink = null;
  entry.canvas = null;
  entry.ctx = null;
  entry.failed = true;
}

async function initEntry(entry: ScrubEntry): Promise<void> {
  try {
    if (entry.source === null) {
      entry.failed = true;
      return;
    }
    // Mediabunny stays in a lazy chunk (never the eager studio bundle).
    const mediabunny = await import("mediabunny");
    const input = new mediabunny.Input({
      formats: mediabunny.ALL_FORMATS,
      source: new mediabunny.BlobSource(entry.source),
    });
    const track = await input.getPrimaryVideoTrack();
    if (track === null) {
      input.dispose();
      entry.failed = true;
      return;
    }
    entry.input = input;
    entry.sink = new mediabunny.VideoSampleSink(track);
    entry.ready = true;
    void pump(entry);
  } catch {
    entry.failed = true;
  }
}

function drawSample(entry: ScrubEntry, sample: VideoSample): boolean {
  const displayWidth = Math.max(2, Math.round(sample.displayWidth));
  const displayHeight = Math.max(2, Math.round(sample.displayHeight));
  const scale = Math.min(1, MAX_FRAME_EDGE_PX / Math.max(displayWidth, displayHeight));
  const widthPx = Math.max(2, Math.round((displayWidth * scale) / 2) * 2);
  const heightPx = Math.max(2, Math.round((displayHeight * scale) / 2) * 2);
  if (entry.canvas === null) {
    entry.canvas = document.createElement("canvas");
    entry.ctx = entry.canvas.getContext("2d");
  }
  const canvas = entry.canvas;
  const ctx = entry.ctx;
  if (ctx === null) return false;
  if (canvas.width !== widthPx || canvas.height !== heightPx) {
    canvas.width = widthPx;
    canvas.height = heightPx;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  sample.draw(ctx, 0, 0, widthPx, heightPx);
  return true;
}

async function sampleWithTimeout(
  sink: VideoSampleSink,
  seconds: number,
): Promise<{ readonly sample: VideoSample | null; readonly timedOut: boolean }> {
  let timer = 0;
  const timeout = new Promise<{ readonly sample: null; readonly timedOut: true }>((resolve) => {
    timer = window.setTimeout(() => resolve({ sample: null, timedOut: true }), SAMPLE_TIMEOUT_MS);
  });
  try {
    const result = await Promise.race([
      sink.getSample(seconds).then(
        (sample) => ({ sample, timedOut: false as const }),
        () => ({ sample: null, timedOut: false as const }),
      ),
      timeout,
    ]);
    return result;
  } finally {
    window.clearTimeout(timer);
  }
}

async function decodeAndDraw(
  entry: ScrubEntry,
  sink: VideoSampleSink,
  targetSec: number,
): Promise<"ok" | "miss" | "timeout"> {
  const { sample, timedOut } = await sampleWithTimeout(sink, targetSec);
  if (timedOut) return "timeout";
  if (sample === null) return "miss";
  try {
    if (!drawSample(entry, sample)) return "miss";
    entry.decodedSec = targetSec;
    entry.missedSec = null;
    entry.onReady?.();
    return "ok";
  } finally {
    sample.close();
  }
}

async function pump(entry: ScrubEntry): Promise<void> {
  const sink = entry.sink;
  if (entry.busy || !entry.ready || entry.failed || sink === null) return;
  entry.busy = true;
  try {
    while (
      !entry.failed &&
      entry.desiredSec !== null &&
      entry.desiredSec !== entry.decodedSec &&
      entry.desiredSec !== entry.missedSec
    ) {
      const targetSec = entry.desiredSec;
      const status = await decodeAndDraw(entry, sink, targetSec);
      if (status === "ok") continue;
      if (status === "timeout") {
        entry.failed = true;
        break;
      }
      entry.missedSec = targetSec;
    }
  } finally {
    entry.busy = false;
  }
}

function evictOldestSource(): void {
  if (entries.size < MAX_CACHED_SOURCES) return;
  const oldestKey = entries.keys().next().value;
  if (oldestKey === undefined) return;
  const oldest = entries.get(oldestKey);
  if (oldest !== undefined) disposeEntry(oldest);
  entries.delete(oldestKey);
}

function createScrubEntry(
  url: string,
  source: Blob | null | undefined,
  onReady: () => void,
): ScrubEntry {
  return {
    url,
    source: source ?? null,
    onReady,
    input: null,
    sink: null,
    canvas: null,
    ctx: null,
    desiredSec: null,
    decodedSec: null,
    missedSec: null,
    busy: false,
    ready: false,
    failed: false,
  };
}

/**
 * Exact, sharp paused/scrub previews via lazy WebCodecs decoding (Mediabunny VideoSampleSink).
 * Rapid pointer movement updates `desiredSec`; one decoder loop chases the latest timestamp so
 * intermediate frames are skipped instead of queued, and the last decoded full-res canvas stays
 * visible until the next frame lands (never a low-res poster or frozen video seek).
 */
export function requestScrubFrame(
  url: string,
  source: Blob | null | undefined,
  sourceSec: number,
  onReady: () => void,
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  let entry = entries.get(url);
  if (entry === undefined) {
    evictOldestSource();
    entry = createScrubEntry(url, source, onReady);
    entries.set(url, entry);
    void initEntry(entry);
  } else {
    entry.onReady = onReady;
    // Recover if an earlier call ran before the OPFS/File Blob finished hydrating.
    if (entry.source === null && source != null) {
      entry.source = source;
      entry.failed = false;
      entry.missedSec = null;
      void initEntry(entry);
    }
  }
  if (entry.failed) return null;
  entry.desiredSec = Math.max(0, sourceSec);
  if (entry.ready) void pump(entry);
  return entry.canvas !== null && entry.decodedSec !== null ? entry.canvas : null;
}

/** Releases decoder inputs/canvases (e.g. when switching projects). */
export function clearScrubFrameCache(): void {
  for (const entry of entries.values()) disposeEntry(entry);
  entries.clear();
}

/** Test/diagnostics helper: how many source decoders are cached. */
export function scrubFrameCacheSize(): number {
  return entries.size;
}
