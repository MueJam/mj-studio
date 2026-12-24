import { CborError, type CborReader } from "./cbor-codec";
import {
  parseAudioRole,
  parseColorSpace,
  readMapDispatch,
  readTransform,
  requireValue,
} from "./cbor-snapshot-primitives";
import type { TimelineItemView, TimelineMediaKind } from "./types";

interface PayloadAcc {
  type: string | null;
  role: string | null;
  speed: number | null;
  transform: TimelineItemView["transform"] | null;
  audioMuted: boolean | null;
  colorSpace: TimelineItemView["colorSpace"] | null;
  gainLinear: number | null;
  assetSha256: string | null;
  masterWidthPx: number | null;
  masterHeightPx: number | null;
  sourceInFlicks: number | null;
  hasEmbeddedAudio: boolean | null;
  sampleRateHz: number | null;
  text: string | null;
  fontFamily: string | null;
  fontSizePx: number | null;
}

function emptyPayload(): PayloadAcc {
  return {
    type: null,
    role: null,
    speed: null,
    transform: null,
    audioMuted: null,
    colorSpace: null,
    gainLinear: null,
    assetSha256: null,
    masterWidthPx: null,
    masterHeightPx: null,
    sourceInFlicks: null,
    hasEmbeddedAudio: null,
    sampleRateHz: null,
    text: null,
    fontFamily: null,
    fontSizePx: null,
  };
}

function buildVideoPayload(acc: PayloadAcc): Partial<TimelineItemView> {
  return {
    mediaKind: "video",
    assetId: requireValue(acc.assetSha256, "asset_sha256"),
    masterWidthPx: requireValue(acc.masterWidthPx, "master_width_px"),
    masterHeightPx: requireValue(acc.masterHeightPx, "master_height_px"),
    sourceInFlicks: requireValue(acc.sourceInFlicks, "source_in_flicks"),
    speedMultiplier: requireValue(acc.speed, "speed"),
    gainLinear: requireValue(acc.gainLinear, "gain_linear"),
    audioMuted: requireValue(acc.audioMuted, "audio_muted"),
    hasEmbeddedAudio: requireValue(acc.hasEmbeddedAudio, "has_embedded_audio"),
    colorSpace: requireValue(acc.colorSpace, "color_space"),
    transform: requireValue(acc.transform, "transform"),
  };
}

function buildAudioPayload(acc: PayloadAcc): Partial<TimelineItemView> {
  return {
    mediaKind: "audio",
    assetId: requireValue(acc.assetSha256, "asset_sha256"),
    sampleRateHz: requireValue(acc.sampleRateHz, "sample_rate_hz"),
    sourceInFlicks: requireValue(acc.sourceInFlicks, "source_in_flicks"),
    speedMultiplier: requireValue(acc.speed, "speed"),
    gainLinear: requireValue(acc.gainLinear, "gain_linear"),
    audioRole: parseAudioRole(requireValue(acc.role, "role")),
    hasEmbeddedAudio: true,
  };
}

function buildImagePayload(acc: PayloadAcc, type: "image" | "vector"): Partial<TimelineItemView> {
  const base: Partial<TimelineItemView> = {
    mediaKind: type,
    assetId: requireValue(acc.assetSha256, "asset_sha256"),
    masterWidthPx: requireValue(acc.masterWidthPx, "master_width_px"),
    masterHeightPx: requireValue(acc.masterHeightPx, "master_height_px"),
    transform: requireValue(acc.transform, "transform"),
    speedMultiplier: 1,
    hasEmbeddedAudio: false,
  };
  if (type === "vector") return base;
  return { ...base, colorSpace: requireValue(acc.colorSpace, "color_space") };
}

function buildCaptionPayload(acc: PayloadAcc): Partial<TimelineItemView> {
  return {
    mediaKind: "caption",
    captionText: requireValue(acc.text, "text"),
    captionFontFamily: requireValue(acc.fontFamily, "font_family"),
    captionFontSizePx: requireValue(acc.fontSizePx, "font_size_px"),
    transform: requireValue(acc.transform, "transform"),
    hasEmbeddedAudio: false,
  };
}

function payloadFields(r: CborReader, acc: PayloadAcc): Record<string, () => void> {
  return {
    type: () => {
      acc.type = r.readText();
    },
    role: () => {
      acc.role = r.readText();
    },
    speed: () => {
      acc.speed = r.readF64();
    },
    transform: () => {
      acc.transform = readTransform(r);
    },
    audio_muted: () => {
      acc.audioMuted = r.readBool();
    },
    color_space: () => {
      acc.colorSpace = parseColorSpace(r.readText());
    },
    gain_linear: () => {
      acc.gainLinear = r.readF64();
    },
    asset_sha256: () => {
      acc.assetSha256 = r.readText();
    },
    master_width_px: () => {
      acc.masterWidthPx = r.readUnsigned();
    },
    master_height_px: () => {
      acc.masterHeightPx = r.readUnsigned();
    },
    source_in_flicks: () => {
      acc.sourceInFlicks = r.readInteger();
    },
    has_embedded_audio: () => {
      acc.hasEmbeddedAudio = r.readBool();
    },
    sample_rate_hz: () => {
      acc.sampleRateHz = r.readUnsigned();
    },
    text: () => {
      acc.text = r.readText();
    },
    font_family: () => {
      acc.fontFamily = r.readText();
    },
    font_size_px: () => {
      acc.fontSizePx = r.readF32();
    },
  };
}

export function readPayload(r: CborReader): {
  readonly mediaKind: TimelineMediaKind;
  readonly fields: Partial<TimelineItemView>;
} {
  const acc = emptyPayload();
  readMapDispatch(r, payloadFields(r, acc));
  const type = requireValue(acc.type, "payload.type");
  if (type === "video") return { mediaKind: "video", fields: buildVideoPayload(acc) };
  if (type === "audio") return { mediaKind: "audio", fields: buildAudioPayload(acc) };
  if (type === "image" || type === "vector") {
    return { mediaKind: type, fields: buildImagePayload(acc, type) };
  }
  if (type === "caption") return { mediaKind: "caption", fields: buildCaptionPayload(acc) };
  throw new CborError(`Unsupported or unknown payload type "${type}".`);
}
