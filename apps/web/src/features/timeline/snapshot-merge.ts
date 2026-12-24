import type { TimelineItemView, TimelineTrackView, TimelineViewModel } from "./types";

type ItemHints = Readonly<Record<string, Partial<TimelineItemView>>>;

function applyHints(item: TimelineItemView, hints: ItemHints | undefined): TimelineItemView {
  const hint = hints?.[item.id];
  return hint === undefined ? item : { ...item, ...hint, id: item.id };
}

function mergeItem(
  decoded: TimelineItemView,
  previous: ReadonlyMap<string, TimelineItemView>,
  hints: ItemHints | undefined,
): TimelineItemView {
  const prior = previous.get(decoded.id);
  const base = applyHints(decoded, hints);
  if (prior === undefined) return base;
  return {
    ...base,
    label: prior.label,
    ...(prior.sourceId !== undefined ? { sourceId: prior.sourceId } : {}),
    ...(prior.peaks !== undefined ? { peaks: prior.peaks } : {}),
  };
}

function mergeTrack(
  decoded: TimelineTrackView,
  previousItems: ReadonlyMap<string, TimelineItemView>,
  hints: ItemHints | undefined,
): TimelineTrackView {
  return {
    ...decoded,
    items: decoded.items.map((item) => mergeItem(item, previousItems, hints)),
  };
}

/** Preserves runtime display metadata (labels, source links, waveform peaks) lost in kernel CBOR. */
export function mergeDecodedTimeline(
  decoded: TimelineViewModel,
  previous: TimelineViewModel,
  hints?: ItemHints,
): TimelineViewModel {
  const items = new Map<string, TimelineItemView>();
  for (const track of previous.tracks) {
    for (const item of track.items) items.set(item.id, item);
  }
  const tracks = decoded.tracks.map((track) => mergeTrack(track, items, hints));
  let duration = decoded.durationFlicks;
  for (const track of tracks) {
    for (const item of track.items) {
      duration = Math.max(duration, item.startFlicks + item.durationFlicks);
    }
  }
  return { ...decoded, durationFlicks: duration, tracks };
}
