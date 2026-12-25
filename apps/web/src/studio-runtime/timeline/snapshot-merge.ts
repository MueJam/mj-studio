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

function trackPriority(kind: TimelineTrackView["kind"]): number {
  if (kind === "overlay") return 0;
  if (kind === "main") return 1;
  if (kind === "audio") return 2;
  return 3;
}

/** Keeps the user's track order stable across kernel round-trips; new tracks slot by kind. */
function orderDecodedTracks(
  decoded: TimelineViewModel,
  previous: TimelineViewModel,
): TimelineTrackView[] {
  const byId = new Map(decoded.tracks.map((track) => [track.trackId, track]));
  const ordered: TimelineTrackView[] = [];
  for (const track of previous.tracks) {
    const kept = byId.get(track.trackId);
    if (kept !== undefined) {
      ordered.push(kept);
      byId.delete(track.trackId);
    }
  }
  const extras = [...byId.values()].sort((a, b) => trackPriority(a.kind) - trackPriority(b.kind));
  for (const extra of extras) {
    let insertAt = 0;
    for (let index = 0; index < ordered.length; index += 1) {
      const candidate = ordered[index];
      if (candidate !== undefined && trackPriority(candidate.kind) <= trackPriority(extra.kind)) {
        insertAt = index + 1;
      }
    }
    ordered.splice(insertAt, 0, extra);
  }
  return ordered;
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
  const tracks = orderDecodedTracks(decoded, previous).map((track) =>
    mergeTrack(track, items, hints),
  );
  let duration = decoded.durationFlicks;
  for (const track of tracks) {
    for (const item of track.items) {
      duration = Math.max(duration, item.startFlicks + item.durationFlicks);
    }
  }
  return { ...decoded, durationFlicks: duration, tracks };
}
