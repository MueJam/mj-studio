import { type BrandKit, validateBrandKit } from "@muejam/sdk";
import type { ReplaceTrackUpdate } from "../../timeline/kernel-types";
import type { TimelineViewModel } from "../../timeline/types";

/** Maps a validated Brand Kit onto a single atomic caption `replaceTracksBatch` update. */
export function buildBrandKitCaptionUpdates(
  model: TimelineViewModel,
  kit: BrandKit,
): readonly ReplaceTrackUpdate[] {
  if (!validateBrandKit(kit).ok) return [];
  const updates: ReplaceTrackUpdate[] = [];
  for (const track of model.tracks) {
    if (track.kind !== "caption" || track.locked === true || track.items.length === 0) continue;
    updates.push({
      trackId: track.trackId,
      trackKind: track.kind,
      items: track.items.map((item) =>
        item.kind === "clip"
          ? {
              ...item,
              captionFontFamily: kit.fonts.captionFamily,
              captionFontSizePx: kit.captionPreset.fontSizePx,
            }
          : item,
      ),
    });
  }
  return updates;
}
