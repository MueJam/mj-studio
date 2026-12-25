import type { TrackKind } from "@muejam/sdk";
import type { TimelineItemView, TimelineTrackView } from "./types";

export interface ClipboardEntry {
  readonly trackId: string;
  readonly trackKind: TrackKind;
  readonly item: TimelineItemView;
}

export interface TimelineClipboardPayload {
  readonly entries: readonly ClipboardEntry[];
  readonly originFlicks: number;
}

let currentClipboard: TimelineClipboardPayload | null = null;

export function writeTimelineClipboard(
  entries: readonly ClipboardEntry[],
  originFlicks: number,
): TimelineClipboardPayload {
  const sorted = [...entries].sort((a, b) => a.item.startFlicks - b.item.startFlicks);
  currentClipboard = {
    entries: sorted,
    originFlicks: Math.max(0, Math.round(originFlicks)),
  };
  return currentClipboard;
}

export function readTimelineClipboard(): TimelineClipboardPayload | null {
  return currentClipboard;
}

export function clearTimelineClipboard(): void {
  currentClipboard = null;
}

export function buildClipboardEntry(
  track: TimelineTrackView,
  item: TimelineItemView,
): ClipboardEntry {
  return { trackId: track.trackId, trackKind: track.kind, item };
}

export function clipboardEntriesAsInsertOps(
  payload: TimelineClipboardPayload,
  pasteAtFlicks: number,
  idFactory: (baseId: string, index: number) => string,
  resolveTrack: (entry: ClipboardEntry, index: number) => string | null,
): readonly {
  readonly op: "insert_clip" | "insert_gap";
  readonly trackId: string;
  readonly trackKind?: TrackKind;
  readonly item: TimelineItemView;
}[] {
  const result: {
    op: "insert_clip" | "insert_gap";
    trackId: string;
    trackKind?: TrackKind;
    item: TimelineItemView;
  }[] = [];
  payload.entries.forEach((entry, index) => {
    const trackId = resolveTrack(entry, index);
    if (trackId === null) return;
    const relativeOffset = entry.item.startFlicks - payload.originFlicks;
    const startFlicks = Math.max(0, Math.round(pasteAtFlicks + relativeOffset));
    const item: TimelineItemView = {
      ...entry.item,
      id: idFactory(entry.item.id, index),
      startFlicks,
    };
    if (entry.item.kind === "gap") {
      result.push({ op: "insert_gap", trackId, item });
    } else {
      result.push({ op: "insert_clip", trackId, trackKind: entry.trackKind, item });
    }
  });
  return result;
}
