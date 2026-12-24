import type { StudioMediaBinItem } from "../viewport/types";
import { CborWriter } from "./cbor-codec";
import { materializeClipItem, materializeTimelineModel } from "./materialize";
import type {
  TimelineItemView,
  TimelineTrackView,
  TimelineTransformView,
  TimelineViewModel,
} from "./types";

export const SNAPSHOT_SCHEMA_VERSION = 1;

function writeTransform(w: CborWriter, transform: TimelineTransformView): void {
  w.map([
    ["scale_x", () => w.f64(transform.scale.x)],
    ["scale_y", () => w.f64(transform.scale.y)],
    ["fit_mode", () => w.text(transform.fitMode)],
    ["opacity_norm", () => w.f64(transform.opacityNorm)],
    ["rotation_rad", () => w.f64(transform.rotationRad)],
    ["anchor_x_norm", () => w.f64(transform.anchorNorm.xNorm)],
    ["anchor_y_norm", () => w.f64(transform.anchorNorm.yNorm)],
    ["position_x_norm", () => w.f64(transform.positionNorm.xNorm)],
    ["position_y_norm", () => w.f64(transform.positionNorm.yNorm)],
  ]);
}

function writeVideoPayload(w: CborWriter, item: TimelineItemView): void {
  const transform = item.transform;
  if (transform === undefined) throw new Error("Video clip missing transform.");
  w.map([
    ["type", () => w.text("video")],
    ["speed", () => w.f64(item.speedMultiplier ?? 1)],
    ["transform", () => writeTransform(w, transform)],
    ["audio_muted", () => w.bool(item.audioMuted ?? false)],
    ["color_space", () => w.text(item.colorSpace ?? "rec709")],
    ["gain_linear", () => w.f64(item.gainLinear ?? 1)],
    ["asset_sha256", () => w.text(item.assetId ?? "")],
    ["master_width_px", () => w.unsigned(item.masterWidthPx ?? 1920)],
    ["master_height_px", () => w.unsigned(item.masterHeightPx ?? 1080)],
    ["source_in_flicks", () => w.signed(item.sourceInFlicks ?? 0)],
    ["has_embedded_audio", () => w.bool(item.hasEmbeddedAudio ?? true)],
  ]);
}

function writeImageOrVectorPayload(w: CborWriter, item: TimelineItemView): void {
  const transform = item.transform;
  if (transform === undefined) throw new Error("Image clip missing transform.");
  const isVector = item.mediaKind === "vector";
  const type = isVector ? "vector" : "image";
  w.map([
    ["type", () => w.text(type)],
    ["transform", () => writeTransform(w, transform)],
    ...(isVector ? [] : [["color_space", () => w.text(item.colorSpace ?? "rec709")] as const]),
    ["asset_sha256", () => w.text(item.assetId ?? "")],
    ["master_width_px", () => w.unsigned(item.masterWidthPx ?? 1920)],
    ["master_height_px", () => w.unsigned(item.masterHeightPx ?? 1080)],
  ]);
}

function writeAudioPayload(w: CborWriter, item: TimelineItemView): void {
  w.map([
    ["role", () => w.text(item.audioRole ?? "other")],
    ["type", () => w.text("audio")],
    ["speed", () => w.f64(item.speedMultiplier ?? 1)],
    ["gain_linear", () => w.f64(item.gainLinear ?? 1)],
    ["asset_sha256", () => w.text(item.assetId ?? "")],
    ["sample_rate_hz", () => w.unsigned(item.sampleRateHz ?? 48_000)],
    ["source_in_flicks", () => w.signed(item.sourceInFlicks ?? 0)],
  ]);
}

function writeCaptionPayload(w: CborWriter, item: TimelineItemView): void {
  const transform = item.transform;
  if (transform === undefined) throw new Error("Caption clip missing transform.");
  w.map([
    ["type", () => w.text("caption")],
    ["text", () => w.text(item.captionText ?? item.label)],
    ["transform", () => writeTransform(w, transform)],
    ["font_family", () => w.text(item.captionFontFamily ?? "Inter")],
    ["font_size_px", () => w.f32(item.captionFontSizePx ?? 48)],
  ]);
}

function writePayload(w: CborWriter, item: TimelineItemView): void {
  if (item.mediaKind === "audio") writeAudioPayload(w, item);
  else if (item.mediaKind === "caption") writeCaptionPayload(w, item);
  else if (item.mediaKind === "image" || item.mediaKind === "vector") {
    writeImageOrVectorPayload(w, item);
  } else writeVideoPayload(w, item);
}

export function writeClipValue(w: CborWriter, item: TimelineItemView): void {
  w.map([
    ["kind", () => w.text("clip")],
    [
      "anchor",
      () => {
        const anchor = item.anchor;
        if (anchor === undefined) {
          w.null();
          return;
        }
        w.map([
          ["parent_clip_id", () => w.text(anchor.clipId)],
          ["source_pts_flicks", () => w.signed(anchor.sourcePtsFlicks)],
        ]);
      },
    ],
    ["clip_id", () => w.text(item.id)],
    ["payload", () => writePayload(w, item)],
    ["start_flicks", () => w.signed(item.startFlicks)],
    ["duration_flicks", () => w.signed(item.durationFlicks)],
  ]);
}

export function writeGapValue(w: CborWriter, item: TimelineItemView): void {
  w.map([
    ["kind", () => w.text("gap")],
    ["gap_id", () => w.text(item.id)],
    ["start_flicks", () => w.signed(item.startFlicks)],
    ["duration_flicks", () => w.signed(item.durationFlicks)],
  ]);
}

function writeTrackItem(w: CborWriter, item: TimelineItemView): void {
  if (item.kind === "gap") writeGapValue(w, item);
  else writeClipValue(w, item);
}

function writeTrack(w: CborWriter, track: TimelineTrackView): void {
  const items = [...track.items].sort((a, b) => {
    if (a.startFlicks !== b.startFlicks) return a.startFlicks - b.startFlicks;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  w.map([
    ["kind", () => w.text(track.kind)],
    ["name", () => w.text(track.label)],
    [
      "items",
      () => {
        w.arrayHeader(items.length);
        for (const item of items) writeTrackItem(w, item);
      },
    ],
    ["muted", () => w.bool(track.muted ?? false)],
    ["hidden", () => w.bool(track.hidden ?? false)],
    ["locked", () => w.bool(track.locked ?? false)],
    ["track_id", () => w.text(track.trackId)],
  ]);
}

function writeConfig(w: CborWriter, model: TimelineViewModel): void {
  w.map([
    ["fps_den", () => w.unsigned(model.fpsDen)],
    ["fps_num", () => w.unsigned(model.fpsNum)],
    ["width_px", () => w.unsigned(model.widthPx ?? 1920)],
    ["height_px", () => w.unsigned(model.heightPx ?? 1080)],
    ["color_space", () => w.text(model.colorSpace ?? "rec709")],
    ["audio_sample_rate_hz", () => w.unsigned(model.audioSampleRateHz ?? 48_000)],
  ]);
}

/**
 * Encodes a canonical RFC 8949 snapshot matching Rust `hash/snapshot_cbor.rs` and
 * `write_canonical_snapshot` (tracks sorted by `track_id`, items by `(start_flicks, item_id)`).
 */
export function encodeTimelineSnapshotCbor(
  model: TimelineViewModel,
  binItems: readonly StudioMediaBinItem[] = [],
): Uint8Array {
  const materialized = materializeTimelineModel(model, binItems);
  const tracks = [...materialized.tracks].sort((a, b) =>
    a.trackId < b.trackId ? -1 : a.trackId > b.trackId ? 1 : 0,
  );
  const w = new CborWriter();
  w.map([
    ["config", () => writeConfig(w, materialized)],
    [
      "tracks",
      () => {
        w.arrayHeader(tracks.length);
        for (const track of tracks) writeTrack(w, track);
      },
    ],
    ["schema_ver", () => w.unsigned(SNAPSHOT_SCHEMA_VERSION)],
  ]);
  return w.toBytes();
}

export function writeMaterializedClipValue(
  w: CborWriter,
  item: TimelineItemView,
  track: TimelineTrackView,
  binItems: readonly StudioMediaBinItem[],
): void {
  writeClipValue(w, materializeClipItem(item, track, binItems));
}
