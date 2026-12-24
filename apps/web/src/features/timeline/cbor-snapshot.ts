import type { TrackKind } from "@muejam/sdk";
import type { StudioMediaBinItem } from "../viewport/types";
import { CborWriter } from "./cbor-codec";
import { decodeTimelineSnapshotCbor } from "./cbor-snapshot-read";
import { encodeTimelineSnapshotCbor, writeClipValue, writeGapValue } from "./cbor-snapshot-write";
import type { ReplaceTrackUpdate } from "./kernel-types";
import { materializeClipItem } from "./materialize";
import type { TimelineItemView, TimelineTrackView, TimelineViewModel } from "./types";

export { decodeTimelineSnapshotCbor, encodeTimelineSnapshotCbor };

export interface InsertClipOpView {
  readonly op: "insert_clip";
  readonly trackId: string;
  readonly trackKind: TrackKind;
  readonly item: TimelineItemView;
}

export interface InsertGapOpView {
  readonly op: "insert_gap";
  readonly trackId: string;
  readonly item: TimelineItemView;
}

export type InsertOpsView = InsertClipOpView | InsertGapOpView;

function minimalTrack(trackId: string, kind: TrackKind): TimelineTrackView {
  return { trackId, kind, label: trackId, items: [] };
}

/** Encodes canonical KernelOp CBOR (`ops_cbor`) for atomic multi-clip paste operations. */
export function encodeInsertOpsCbor(
  ops: readonly InsertOpsView[],
  binItems: readonly StudioMediaBinItem[] = [],
): Uint8Array {
  const writer = new CborWriter();
  writer.arrayHeader(ops.length);
  for (const op of ops) {
    if (op.op === "insert_clip") {
      const materialized = materializeClipItem(
        op.item,
        minimalTrack(op.trackId, op.trackKind),
        binItems,
      );
      writer.map([
        ["op", () => writer.text("insert_clip")],
        ["clip", () => writeClipValue(writer, materialized)],
        ["track_id", () => writer.text(op.trackId)],
      ]);
    } else {
      writer.map([
        ["op", () => writer.text("insert_gap")],
        ["gap", () => writeGapValue(writer, op.item)],
        ["track_id", () => writer.text(op.trackId)],
      ]);
    }
  }
  return writer.toBytes();
}

export function encodeClipTimelineSnapshot(
  model: TimelineViewModel,
  binItems: readonly StudioMediaBinItem[] = [],
): Uint8Array {
  return encodeTimelineSnapshotCbor(model, binItems);
}

/** Encodes a canonical `replace_tracks_batch` KernelOp for atomic multi-track layout edits. */
export function encodeReplaceTracksBatchCbor(
  updates: readonly ReplaceTrackUpdate[],
  binItems: readonly StudioMediaBinItem[] = [],
): Uint8Array {
  const writer = new CborWriter();
  writer.arrayHeader(1);
  writer.map([
    ["op", () => writer.text("replace_tracks_batch")],
    [
      "updates",
      () => {
        writer.arrayHeader(updates.length);
        for (const update of updates) {
          const track = minimalTrack(update.trackId, update.trackKind);
          writer.map([
            [
              "items",
              () => {
                writer.arrayHeader(update.items.length);
                for (const item of update.items) {
                  if (item.kind === "gap") writeGapValue(writer, item);
                  else writeClipValue(writer, materializeClipItem(item, track, binItems));
                }
              },
            ],
            ["track_id", () => writer.text(update.trackId)],
          ]);
        }
      },
    ],
  ]);
  return writer.toBytes();
}
