import { FLICKS_PER_SECOND } from "@muejam/sdk";

export type ExportPresetId =
  | "720p30"
  | "1080p30"
  | "1080p60"
  | "4k30"
  | "vertical-9x16"
  | "portrait-4x5"
  | "square-1x1"
  | "social-16x9";

export interface ExportAudioNormalization {
  readonly enabled: boolean;
  readonly targetLufs: number;
}

export type ExportContainer = "mp4" | "webm";

export type ExportVideoCodec = "avc" | "vp9";

export type ExportRangeMode = "full" | "range";

export type ExportRangeConfig =
  | { readonly mode: "full" }
  | {
      readonly mode: "range";
      readonly startFlicks: number;
      readonly endFlicks: number;
    };

export interface ExportPreset {
  readonly id: ExportPresetId;
  readonly label: string;
  readonly description: string;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly fps: number;
  readonly container: ExportContainer;
  readonly codec: ExportVideoCodec;
  readonly videoBitrateBps: number;
  readonly audioBitrateBps: number;
}

export interface ExportSettings {
  readonly presetId: ExportPresetId;
  readonly container: ExportContainer;
  readonly codec: ExportVideoCodec;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly fps: number;
  readonly videoBitrateBps: number;
  readonly audioBitrateBps: number;
  readonly range: ExportRangeConfig;
  readonly audioNormalization?: ExportAudioNormalization;
}

export type ExportConfigValidationResult =
  | {
      readonly ok: true;
      readonly startFlicks: number;
      readonly endFlicks: number;
      readonly durationFlicks: number;
      readonly durationSec: number;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

export const MIN_EXPORT_DIMENSION_PX = 16;
export const MAX_EXPORT_DIMENSION_PX = 7_680;
export const MIN_EXPORT_FPS = 1;
export const MAX_EXPORT_FPS = 120;
export const MIN_EXPORT_VIDEO_BITRATE_BPS = 250_000;
export const MAX_EXPORT_VIDEO_BITRATE_BPS = 150_000_000;
export const DEFAULT_TIMELINE_DURATION_FLICKS = 10 * FLICKS_PER_SECOND;

export const EXPORT_PRESETS: readonly ExportPreset[] = [
  {
    id: "720p30",
    label: "720p 30",
    description: "1280x720 · 30 fps · Fast draft MP4",
    widthPx: 1280,
    heightPx: 720,
    fps: 30,
    container: "mp4",
    codec: "avc",
    videoBitrateBps: 5_000_000,
    audioBitrateBps: 192_000,
  },
  {
    id: "1080p30",
    label: "1080p 30",
    description: "1920x1080 · 30 fps · H.264 MP4",
    widthPx: 1920,
    heightPx: 1080,
    fps: 30,
    container: "mp4",
    codec: "avc",
    videoBitrateBps: 8_000_000,
    audioBitrateBps: 192_000,
  },
  {
    id: "1080p60",
    label: "1080p 60",
    description: "1920x1080 · 60 fps · H.264 MP4",
    widthPx: 1920,
    heightPx: 1080,
    fps: 60,
    container: "mp4",
    codec: "avc",
    videoBitrateBps: 12_000_000,
    audioBitrateBps: 192_000,
  },
  {
    id: "4k30",
    label: "4K 30",
    description: "3840x2160 · 30 fps · H.264 MP4",
    widthPx: 3840,
    heightPx: 2160,
    fps: 30,
    container: "mp4",
    codec: "avc",
    videoBitrateBps: 25_000_000,
    audioBitrateBps: 256_000,
  },
  {
    id: "vertical-9x16",
    label: "Vertical 9:16",
    description: "1080x1920 · 30 fps · Reels / Shorts",
    widthPx: 1080,
    heightPx: 1920,
    fps: 30,
    container: "mp4",
    codec: "avc",
    videoBitrateBps: 8_000_000,
    audioBitrateBps: 192_000,
  },
  {
    id: "portrait-4x5",
    label: "Portrait 4:5",
    description: "1080x1350 · 30 fps · Instagram feed",
    widthPx: 1080,
    heightPx: 1350,
    fps: 30,
    container: "mp4",
    codec: "avc",
    videoBitrateBps: 7_000_000,
    audioBitrateBps: 192_000,
  },
  {
    id: "social-16x9",
    label: "Social 16:9",
    description: "1200x676 · 30 fps · X / LinkedIn",
    widthPx: 1200,
    heightPx: 676,
    fps: 30,
    container: "mp4",
    codec: "avc",
    videoBitrateBps: 5_000_000,
    audioBitrateBps: 192_000,
  },
  {
    id: "square-1x1",
    label: "Square 1:1",
    description: "1080x1080 · 30 fps · Social feed",
    widthPx: 1080,
    heightPx: 1080,
    fps: 30,
    container: "mp4",
    codec: "avc",
    videoBitrateBps: 6_000_000,
    audioBitrateBps: 192_000,
  },
];

export function getExportPreset(id: ExportPresetId): ExportPreset {
  const found = EXPORT_PRESETS.find((preset) => preset.id === id);
  return found ?? (EXPORT_PRESETS[0] as ExportPreset);
}

export function resolveCodecForContainer(container: ExportContainer): ExportVideoCodec {
  return container === "webm" ? "vp9" : "avc";
}

export function resolvePipelineModeForContainer(
  container: ExportContainer,
): "webcodecs-mp4" | "webcodecs-webm" {
  return container === "webm" ? "webcodecs-webm" : "webcodecs-mp4";
}

export function createExportSettingsFromPreset(presetId: ExportPresetId): ExportSettings {
  const preset = getExportPreset(presetId);
  return {
    presetId: preset.id,
    container: preset.container,
    codec: preset.codec,
    widthPx: preset.widthPx,
    heightPx: preset.heightPx,
    fps: preset.fps,
    videoBitrateBps: preset.videoBitrateBps,
    audioBitrateBps: preset.audioBitrateBps,
    range: { mode: "full" },
  };
}

function validateDimensionPx(label: string, value: number): string | null {
  if (!Number.isInteger(value)) return `${label} must be an integer.`;
  if (value < MIN_EXPORT_DIMENSION_PX || value > MAX_EXPORT_DIMENSION_PX) {
    return `${label} must be between ${MIN_EXPORT_DIMENSION_PX} and ${MAX_EXPORT_DIMENSION_PX} px.`;
  }
  if (value % 2 !== 0) return `${label} must be an even pixel value.`;
  return null;
}

function validateEncodingSpec(settings: ExportSettings): string | null {
  const widthErr = validateDimensionPx("Width", settings.widthPx);
  if (widthErr !== null) return widthErr;
  const heightErr = validateDimensionPx("Height", settings.heightPx);
  if (heightErr !== null) return heightErr;
  if (
    !Number.isFinite(settings.fps) ||
    settings.fps < MIN_EXPORT_FPS ||
    settings.fps > MAX_EXPORT_FPS
  ) {
    return `Frame rate must be between ${MIN_EXPORT_FPS} and ${MAX_EXPORT_FPS} fps.`;
  }
  if (
    !Number.isFinite(settings.videoBitrateBps) ||
    settings.videoBitrateBps < MIN_EXPORT_VIDEO_BITRATE_BPS ||
    settings.videoBitrateBps > MAX_EXPORT_VIDEO_BITRATE_BPS
  ) {
    return "Video bitrate must be between 0.25 Mbps and 150 Mbps.";
  }
  const expectedCodec = resolveCodecForContainer(settings.container);
  if (settings.codec !== expectedCodec) {
    return `Container ${settings.container.toUpperCase()} requires codec ${expectedCodec.toUpperCase()}.`;
  }
  return null;
}

export function validateExportRange(
  range: ExportRangeConfig,
  timelineDurationFlicks: number,
): ExportConfigValidationResult {
  if (!Number.isSafeInteger(timelineDurationFlicks) || timelineDurationFlicks <= 0) {
    return { ok: false, error: "Timeline must have a positive duration to export." };
  }
  const startFlicks = range.mode === "full" ? 0 : range.startFlicks;
  const endFlicks = range.mode === "full" ? timelineDurationFlicks : range.endFlicks;
  if (!Number.isSafeInteger(startFlicks) || !Number.isSafeInteger(endFlicks)) {
    return { ok: false, error: "Export range must use exact integer Flicks." };
  }
  if (startFlicks < 0) {
    return { ok: false, error: "Range start cannot be negative." };
  }
  if (endFlicks <= startFlicks) {
    return { ok: false, error: "Range end must be greater than range start." };
  }
  if (endFlicks > timelineDurationFlicks) {
    return { ok: false, error: "Range end cannot exceed timeline duration." };
  }
  const durationFlicks = endFlicks - startFlicks;
  return {
    ok: true,
    startFlicks,
    endFlicks,
    durationFlicks,
    durationSec: durationFlicks / FLICKS_PER_SECOND,
  };
}

export function validateExportSettings(
  settings: ExportSettings,
  timelineDurationFlicks: number,
): ExportConfigValidationResult {
  const specErr = validateEncodingSpec(settings);
  if (specErr !== null) return { ok: false, error: specErr };
  return validateExportRange(settings.range, timelineDurationFlicks);
}

export function buildExportFileName(title: string, container: ExportContainer): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `${slug || "muejam-export"}.${container}`;
}

export function formatFlicksAsTimecode(flicks: number): string {
  const safeFlicks = Number.isFinite(flicks) ? Math.max(0, flicks) : 0;
  const totalSec = safeFlicks / FLICKS_PER_SECOND;
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${seconds.toFixed(2).padStart(5, "0")}`;
}

export function parseSecondsToFlicks(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  const flicks = Math.round(parsed * FLICKS_PER_SECOND);
  return Number.isSafeInteger(flicks) ? flicks : null;
}
