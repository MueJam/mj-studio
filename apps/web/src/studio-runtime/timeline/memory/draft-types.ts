import type { TimelineItemView, TimelineTrackView, TimelineViewModel } from "../types";

export type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

export type DraftItem = DeepMutable<TimelineItemView>;
export type DraftTrack = DeepMutable<TimelineTrackView>;
export type DraftModel = DeepMutable<TimelineViewModel>;

export function cloneItem(item: TimelineItemView | DraftItem): DraftItem {
  return JSON.parse(JSON.stringify(item)) as DraftItem;
}
