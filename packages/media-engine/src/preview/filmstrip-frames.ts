export interface FilmstripFrameCanvas {
  readonly index: number;
  readonly timestampSec: number;
  readonly canvas: HTMLCanvasElement;
}

export const DEFAULT_FILMSTRIP_FRAME_COUNT = 12;
export const DEFAULT_FILMSTRIP_MAX_EDGE_PX = 256;

/** Evenly spaced, centered timestamps so every tile samples a distinct point in time. */
export function filmstripTimestamps(
  durationSec: number,
  count = DEFAULT_FILMSTRIP_FRAME_COUNT,
): number[] {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 1;
  const safeCount = Math.max(1, Math.round(count));
  return Array.from(
    { length: safeCount },
    (_, index) => ((index + 0.5) / safeCount) * safeDuration,
  );
}

/**
 * Single-pass, GOP-aware timeline filmstrip extraction with Mediabunny `CanvasSink`
 * (lazy WebCodecs chunk, pooled VRAM, rotation-aware, aspect-preserving frames).
 */
export async function extractFilmstripFrames(
  source: Blob,
  durationSec: number,
  count = DEFAULT_FILMSTRIP_FRAME_COUNT,
  maxEdgePx = DEFAULT_FILMSTRIP_MAX_EDGE_PX,
): Promise<FilmstripFrameCanvas[]> {
  if (typeof document === "undefined") return [];
  const mediabunny = await import("mediabunny");
  const input = new mediabunny.Input({
    formats: mediabunny.ALL_FORMATS,
    source: new mediabunny.BlobSource(source),
  });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (track === null) return [];
    const [displayWidth, displayHeight] = await Promise.all([
      track.getDisplayWidth(),
      track.getDisplayHeight(),
    ]);
    const scale = Math.min(1, maxEdgePx / Math.max(1, displayWidth, displayHeight));
    const width = Math.max(2, Math.round((displayWidth * scale) / 2) * 2);
    const height = Math.max(2, Math.round((displayHeight * scale) / 2) * 2);
    const sink = new mediabunny.CanvasSink(track, {
      width,
      height,
      fit: "fill",
      poolSize: 2,
    });
    const timestamps = filmstripTimestamps(durationSec, count);
    const frames: FilmstripFrameCanvas[] = [];
    let index = 0;
    for await (const wrapped of sink.canvasesAtTimestamps(timestamps)) {
      if (wrapped !== null) {
        // Copy out of the sink's ring buffer so timeline canvases keep stable frame pixels.
        const canvas = document.createElement("canvas");
        canvas.width = wrapped.canvas.width;
        canvas.height = wrapped.canvas.height;
        const ctx = canvas.getContext("2d");
        if (ctx !== null) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "medium";
          ctx.drawImage(wrapped.canvas, 0, 0);
          frames.push({ index, timestampSec: wrapped.timestamp, canvas });
        }
      }
      index += 1;
    }
    return frames;
  } finally {
    input.dispose();
  }
}
