import { extractFilmstripFrames, filmstripTimestamps } from "@muejam/media-engine/preview";
import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { notifyArtworkReady } from "./timeline-artwork-cache";

export const FILMSTRIP_FRAME_COUNT = 12;
const STRIP_MAX_EDGE_PX = 256;

interface StripEntry {
  readonly frames: (HTMLCanvasElement | null)[];
  readonly timestampsSec: readonly number[];
  failed: boolean;
}

const strips = new Map<string, StripEntry>();

async function loadStrip(
  entry: StripEntry,
  sourceBlob: Blob | undefined,
  durationSec: number,
): Promise<void> {
  if (sourceBlob === undefined || durationSec <= 0) {
    entry.failed = true;
    return;
  }
  try {
    const frames = await extractFilmstripFrames(
      sourceBlob,
      durationSec,
      FILMSTRIP_FRAME_COUNT,
      STRIP_MAX_EDGE_PX,
    );
    for (const frame of frames) {
      entry.frames[frame.index] = frame.canvas;
      notifyArtworkReady();
    }
  } catch {
    entry.failed = true;
  }
}

function ensureStrip(
  url: string,
  sourceBlob: Blob | undefined,
  sourceDurationFlicks: number,
): StripEntry | null {
  if (typeof document === "undefined" || sourceBlob === undefined) return null;
  const durationSec = Math.max(0, sourceDurationFlicks) / FLICKS_PER_SECOND;
  if (durationSec <= 0) return null;
  const existing = strips.get(url);
  if (existing !== undefined) return existing;
  const entry: StripEntry = {
    frames: Array.from({ length: FILMSTRIP_FRAME_COUNT }, () => null),
    timestampsSec: filmstripTimestamps(Math.max(durationSec, 0.01), FILMSTRIP_FRAME_COUNT),
    failed: false,
  };
  strips.set(url, entry);
  void loadStrip(entry, sourceBlob, durationSec);
  return entry;
}

/**
 * Lazily extracts real, evenly spaced frames across the clip duration (single GOP-aware pass via
 * Mediabunny CanvasSink in a lazy WebCodecs chunk). Never repeats one fixed poster across time.
 */
export function getFilmstripFrame(
  url: string,
  sourceBlob: Blob | undefined,
  sourceDurationFlicks: number,
  sourceFraction: number,
): HTMLCanvasElement | null {
  const entry = ensureStrip(url, sourceBlob, sourceDurationFlicks);
  if (entry === null || entry.failed) return null;
  const clamped = Math.min(1, Math.max(0, sourceFraction));
  const index = Math.min(
    FILMSTRIP_FRAME_COUNT - 1,
    Math.max(0, Math.floor(clamped * FILMSTRIP_FRAME_COUNT)),
  );
  return entry.frames[index] ?? null;
}

/** Clears cached strips and generated object data when a project is closed/switched. */
export function clearFilmstripCache(): void {
  strips.clear();
}
