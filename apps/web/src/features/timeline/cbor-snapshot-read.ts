import { CborError, CborReader } from "./cbor-codec";
import { readPayload } from "./cbor-snapshot-payload";
import {
  type ConfigAcc,
  parseTrackKind,
  readAnchor,
  readConfig,
  readMapDispatch,
  requireValue,
} from "./cbor-snapshot-primitives";
import type {
  TimelineAnchorView,
  TimelineItemView,
  TimelineTrackView,
  TimelineViewModel,
} from "./types";

interface ItemAcc {
  kind: string | null;
  itemId: string | null;
  anchor: TimelineAnchorView | undefined;
  payload: { mediaKind: TimelineItemView["mediaKind"]; fields: Partial<TimelineItemView> } | null;
  startFlicks: number | null;
  durationFlicks: number | null;
}

interface TrackAcc {
  trackId: string | null;
  kind: TimelineTrackView["kind"] | null;
  label: string | null;
  items: TimelineItemView[];
  muted: boolean;
  locked: boolean;
  hidden: boolean;
}

interface SnapshotAcc {
  schemaVersion: number | null;
  config: ConfigAcc | null;
  tracks: TimelineTrackView[];
}

function emptyItem(): ItemAcc {
  return {
    kind: null,
    itemId: null,
    anchor: undefined,
    payload: null,
    startFlicks: null,
    durationFlicks: null,
  };
}

function readAnchorField(r: CborReader, acc: ItemAcc): void {
  if (r.peekNull()) {
    r.readNull();
    acc.anchor = undefined;
    return;
  }
  acc.anchor = readAnchor(r);
}

function readItem(r: CborReader): TimelineItemView {
  const acc = emptyItem();
  readMapDispatch(r, {
    kind: () => {
      acc.kind = r.readText();
    },
    gap_id: () => {
      acc.itemId = r.readText();
    },
    clip_id: () => {
      acc.itemId = r.readText();
    },
    anchor: () => {
      readAnchorField(r, acc);
    },
    payload: () => {
      acc.payload = readPayload(r);
    },
    start_flicks: () => {
      acc.startFlicks = r.readInteger();
    },
    duration_flicks: () => {
      acc.durationFlicks = r.readInteger();
    },
  });
  const id = requireValue(acc.itemId, "item id");
  const start = requireValue(acc.startFlicks, "start_flicks");
  const duration = requireValue(acc.durationFlicks, "duration_flicks");
  if (acc.kind === "gap") {
    return { id, kind: "gap", label: "Gap", startFlicks: start, durationFlicks: duration };
  }
  if (acc.kind !== "clip" || acc.payload === null) throw new CborError("Invalid clip item.");
  return {
    id,
    kind: "clip",
    label: acc.payload.fields.captionText ?? id,
    startFlicks: start,
    durationFlicks: duration,
    ...(acc.anchor !== undefined ? { anchor: acc.anchor } : {}),
    ...acc.payload.fields,
  };
}

function readItems(r: CborReader): TimelineItemView[] {
  const count = r.readArrayHeader();
  if (count > 10_000) throw new CborError("Snapshot item count exceeds limit.");
  const items: TimelineItemView[] = [];
  for (let index = 0; index < count; index += 1) items.push(readItem(r));
  return items;
}

function readTrack(r: CborReader): TimelineTrackView {
  const acc: TrackAcc = {
    trackId: null,
    kind: null,
    label: null,
    items: [],
    muted: false,
    locked: false,
    hidden: false,
  };
  readMapDispatch(r, {
    kind: () => {
      acc.kind = parseTrackKind(r.readText());
    },
    name: () => {
      acc.label = r.readText();
    },
    items: () => {
      acc.items = readItems(r);
    },
    muted: () => {
      acc.muted = r.readBool();
    },
    locked: () => {
      acc.locked = r.readBool();
    },
    hidden: () => {
      acc.hidden = r.readBool();
    },
    track_id: () => {
      acc.trackId = r.readText();
    },
  });
  return {
    trackId: requireValue(acc.trackId, "track_id"),
    kind: requireValue(acc.kind, "kind"),
    label: requireValue(acc.label, "name"),
    items: acc.items,
    muted: acc.muted,
    locked: acc.locked,
    hidden: acc.hidden,
  };
}

function readTracks(r: CborReader): TimelineTrackView[] {
  const count = r.readArrayHeader();
  if (count > 64) throw new CborError("Snapshot track count exceeds limit.");
  const tracks: TimelineTrackView[] = [];
  for (let index = 0; index < count; index += 1) tracks.push(readTrack(r));
  return tracks;
}

function maxEndFlicks(tracks: readonly TimelineTrackView[]): number {
  let durationFlicks = 0;
  for (const track of tracks) {
    for (const item of track.items) {
      durationFlicks = Math.max(durationFlicks, item.startFlicks + item.durationFlicks);
    }
  }
  return durationFlicks;
}

/** Decodes canonical snapshot CBOR emitted by `WasmTimelineKernel.canonical_snapshot_cbor()`. */
export function decodeTimelineSnapshotCbor(bytes: Uint8Array): TimelineViewModel {
  const reader = new CborReader(bytes);
  const acc: SnapshotAcc = { schemaVersion: null, config: null, tracks: [] };
  readMapDispatch(reader, {
    schema_ver: () => {
      acc.schemaVersion = reader.readUnsigned();
    },
    config: () => {
      acc.config = readConfig(reader);
    },
    tracks: () => {
      acc.tracks = readTracks(reader);
    },
  });
  reader.ensureEof();
  if (acc.schemaVersion === null || acc.schemaVersion === 0) {
    throw new CborError("Missing schema_ver.");
  }
  const cfg = requireValue(acc.config, "config");
  return {
    durationFlicks: maxEndFlicks(acc.tracks),
    fpsNum: requireValue(cfg.fpsNum, "fps_num"),
    fpsDen: requireValue(cfg.fpsDen, "fps_den"),
    widthPx: requireValue(cfg.widthPx, "width_px"),
    heightPx: requireValue(cfg.heightPx, "height_px"),
    colorSpace: requireValue(cfg.colorSpace, "color_space"),
    audioSampleRateHz: requireValue(cfg.audioSampleRateHz, "audio_sample_rate_hz"),
    tracks: acc.tracks,
  };
}
