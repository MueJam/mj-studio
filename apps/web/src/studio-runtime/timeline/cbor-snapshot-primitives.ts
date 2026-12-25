import { CborError, type CborReader } from "./cbor-codec";
import type {
  TimelineAnchorView,
  TimelineAudioRole,
  TimelineColorSpace,
  TimelineTrackView,
  TimelineTransformView,
} from "./types";

export interface ConfigAcc {
  fpsDen: number | null;
  fpsNum: number | null;
  widthPx: number | null;
  heightPx: number | null;
  colorSpace: TimelineColorSpace | null;
  audioSampleRateHz: number | null;
}

interface TransformAcc {
  scaleX: number | null;
  scaleY: number | null;
  fitMode: TimelineTransformView["fitMode"] | null;
  opacityNorm: number | null;
  rotationRad: number | null;
  anchorXNorm: number | null;
  anchorYNorm: number | null;
  positionXNorm: number | null;
  positionYNorm: number | null;
}

export function requireValue<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new CborError(`Missing required snapshot field: ${label}.`);
  }
  return value;
}

export function parseColorSpace(raw: string): TimelineColorSpace {
  if (raw === "rec709" || raw === "bt2020_pq" || raw === "bt2020_hlg") return raw;
  throw new CborError(`Invalid color_space "${raw}".`);
}

export function parseFitMode(raw: string): TimelineTransformView["fitMode"] {
  if (raw === "contain" || raw === "cover" || raw === "native") return raw;
  throw new CborError(`Invalid fit_mode "${raw}".`);
}

export function parseAudioRole(raw: string): TimelineAudioRole {
  if (raw === "voice" || raw === "music" || raw === "other") return raw;
  throw new CborError(`Invalid audio role "${raw}".`);
}

export function parseTrackKind(raw: string): TimelineTrackView["kind"] {
  if (raw === "main" || raw === "overlay" || raw === "audio" || raw === "caption") return raw;
  throw new CborError(`Invalid track kind "${raw}".`);
}

export function readMapDispatch(r: CborReader, handlers: Record<string, () => void>): void {
  r.readMap((key) => {
    const handler = handlers[key];
    if (handler === undefined) throw new CborError(`Unknown snapshot key "${key}".`);
    handler();
  });
}

export function readConfig(r: CborReader): ConfigAcc {
  const acc: ConfigAcc = {
    fpsDen: null,
    fpsNum: null,
    widthPx: null,
    heightPx: null,
    colorSpace: null,
    audioSampleRateHz: null,
  };
  readMapDispatch(r, {
    fps_den: () => {
      acc.fpsDen = r.readUnsigned();
    },
    fps_num: () => {
      acc.fpsNum = r.readUnsigned();
    },
    width_px: () => {
      acc.widthPx = r.readUnsigned();
    },
    height_px: () => {
      acc.heightPx = r.readUnsigned();
    },
    color_space: () => {
      acc.colorSpace = parseColorSpace(r.readText());
    },
    audio_sample_rate_hz: () => {
      acc.audioSampleRateHz = r.readUnsigned();
    },
  });
  return acc;
}

export function readTransform(r: CborReader): TimelineTransformView {
  const acc: TransformAcc = {
    scaleX: null,
    scaleY: null,
    fitMode: null,
    opacityNorm: null,
    rotationRad: null,
    anchorXNorm: null,
    anchorYNorm: null,
    positionXNorm: null,
    positionYNorm: null,
  };
  readMapDispatch(r, {
    scale_x: () => {
      acc.scaleX = r.readF64();
    },
    scale_y: () => {
      acc.scaleY = r.readF64();
    },
    fit_mode: () => {
      acc.fitMode = parseFitMode(r.readText());
    },
    opacity_norm: () => {
      acc.opacityNorm = r.readF64();
    },
    rotation_rad: () => {
      acc.rotationRad = r.readF64();
    },
    anchor_x_norm: () => {
      acc.anchorXNorm = r.readF64();
    },
    anchor_y_norm: () => {
      acc.anchorYNorm = r.readF64();
    },
    position_x_norm: () => {
      acc.positionXNorm = r.readF64();
    },
    position_y_norm: () => {
      acc.positionYNorm = r.readF64();
    },
  });
  return {
    scale: { x: requireValue(acc.scaleX, "scale_x"), y: requireValue(acc.scaleY, "scale_y") },
    fitMode: requireValue(acc.fitMode, "fit_mode"),
    opacityNorm: requireValue(acc.opacityNorm, "opacity_norm"),
    rotationRad: requireValue(acc.rotationRad, "rotation_rad"),
    anchorNorm: {
      xNorm: requireValue(acc.anchorXNorm, "anchor_x_norm"),
      yNorm: requireValue(acc.anchorYNorm, "anchor_y_norm"),
    },
    positionNorm: {
      xNorm: requireValue(acc.positionXNorm, "position_x_norm"),
      yNorm: requireValue(acc.positionYNorm, "position_y_norm"),
    },
  };
}

export function readAnchor(r: CborReader): TimelineAnchorView {
  const acc = { clipId: null as string | null, sourcePtsFlicks: null as number | null };
  readMapDispatch(r, {
    parent_clip_id: () => {
      acc.clipId = r.readText();
    },
    source_pts_flicks: () => {
      acc.sourcePtsFlicks = r.readInteger();
    },
  });
  return {
    clipId: requireValue(acc.clipId, "parent_clip_id"),
    sourcePtsFlicks: requireValue(acc.sourcePtsFlicks, "source_pts_flicks"),
  };
}
