import { useMemo } from "react";
import type { TimelineBookmark } from "../timeline/types";
import type { StudioMediaBinItem } from "../viewport/types";
import { buildTimelineArtworkMap } from "./timeline-panel-actions";

export interface UseTimelineRenderOptionsParams {
  readonly binItems: readonly StudioMediaBinItem[];
  readonly zoomPxPerSec: number;
  readonly scrollLeftPx: number;
  readonly selectedClipId: string | null;
  readonly snapEnabled: boolean;
  readonly bookmarks: readonly TimelineBookmark[];
}

/** Memoizes timeline artwork + render options so the Canvas engine never thrashes on React renders. */
export function useTimelineRenderOptions(p: UseTimelineRenderOptionsParams) {
  const artwork = useMemo(() => buildTimelineArtworkMap(p.binItems), [p.binItems]);
  return useMemo(
    () => ({
      zoomPxPerSec: p.zoomPxPerSec,
      scrollLeftPx: p.scrollLeftPx,
      selectedClipId: p.selectedClipId,
      selectedClipIds: p.selectedClipId === null ? [] : [p.selectedClipId],
      snapEnabled: p.snapEnabled,
      bookmarks: p.bookmarks,
      artwork,
    }),
    [artwork, p.bookmarks, p.scrollLeftPx, p.selectedClipId, p.snapEnabled, p.zoomPxPerSec],
  );
}
