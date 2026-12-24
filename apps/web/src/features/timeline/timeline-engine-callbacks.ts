import type { TimelineInteractionCallbacks } from "./types";

/** Forwards engine events to the latest React callback bag without recreating the engine. */
export function forwardEngineCallbacks(
  current: () => TimelineInteractionCallbacks,
): TimelineInteractionCallbacks {
  return {
    onSelectClip: (clipId) => current().onSelectClip(clipId),
    onSeekFlicks: (flicks) => current().onSeekFlicks(flicks),
    onMoveClip: (clipId, trackId, start) => current().onMoveClip(clipId, trackId, start),
    onTrimClip: (clipId, edge, start, duration, sourceIn) =>
      current().onTrimClip(clipId, edge, start, duration, sourceIn),
    onZoomAtPointer: (zoom, scrollLeftPx) => current().onZoomAtPointer?.(zoom, scrollLeftPx),
    onScrollChange: (scrollLeftPx) => current().onScrollChange?.(scrollLeftPx),
  };
}
