import type { TimelineTrackView } from "../timeline/types";

function isGenericOverlayLabel(label: string): boolean {
  return label === "Overlay" || label === "Video 2";
}

export function computeTrackDisplayNames(
  tracks: readonly TimelineTrackView[],
): Map<string, string> {
  const names = new Map<string, string>();
  let overlayNum = 2;
  for (const track of tracks) {
    const legacyMain = track.kind === "main" && track.label === "Main";
    names.set(track.trackId, legacyMain ? "Video 1" : track.label);
  }
  for (const track of tracks) {
    if (track.kind !== "overlay") continue;
    if (isGenericOverlayLabel(track.label)) names.set(track.trackId, `Video ${overlayNum}`);
    overlayNum += 1;
  }
  return names;
}
