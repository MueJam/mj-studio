import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import {
  createInitialSpikeState,
  formatSpikeTimecode,
  MAX_SPIKE_ZOOM,
  MIN_SPIKE_ZOOM,
  SPIKE_FRAME_FLICKS,
  scrubSpikePlayhead,
  selectSpikeClip,
  trimSpikeClipEdge,
  zoomSpikeTimeline,
} from "../../../src/modules/studio/touch-spike/touch-spike-model";

describe("T-069 touch-spike Flicks gesture model", () => {
  it("selects clips cleanly and ignores unknown IDs", () => {
    const initial = createInitialSpikeState();
    const selected = selectSpikeClip(initial, "clip-b");
    expect(selected.selectedClipId).toBe("clip-b");
    expect(selectSpikeClip(selected, "missing-id").selectedClipId).toBe("clip-b");
  });

  it("scrubs on locked LTR +x axis and clamps to [0, durationFlicks]", () => {
    const initial = createInitialSpikeState(16);
    const forward = scrubSpikePlayhead(initial, 96, 48);
    expect(forward.playheadFlicks).toBe(Math.round(2 * FLICKS_PER_SECOND));
    expect(scrubSpikePlayhead(initial, -500, 48).playheadFlicks).toBe(0);
    expect(scrubSpikePlayhead(initial, 50_000, 48).playheadFlicks).toBe(initial.durationFlicks);
  });

  it("trims start and end edges without negative start or sub-frame duration", () => {
    const initial = createInitialSpikeState(16);
    const trimmedStart = trimSpikeClipEdge(initial, "clip-a", "start", -FLICKS_PER_SECOND);
    expect(trimmedStart.clips[0]?.startFlicks).toBe(0);

    const collapsed = trimSpikeClipEdge(initial, "clip-a", "end", -100 * FLICKS_PER_SECOND);
    expect(collapsed.clips[0]?.durationFlicks).toBe(SPIKE_FRAME_FLICKS);

    const extended = trimSpikeClipEdge(initial, "clip-a", "end", 100 * FLICKS_PER_SECOND);
    expect(extended.clips[0]?.durationFlicks).toBe(initial.durationFlicks);
  });

  it("clamps zoom to [0.25x, 8x] and formats MM:SS:FF timecodes", () => {
    const initial = createInitialSpikeState();
    expect(zoomSpikeTimeline(initial, 0.01).zoom).toBe(MIN_SPIKE_ZOOM);
    expect(zoomSpikeTimeline(initial, 100).zoom).toBe(MAX_SPIKE_ZOOM);
    expect(formatSpikeTimecode(0)).toBe("00:00:00");
    expect(formatSpikeTimecode(65 * FLICKS_PER_SECOND)).toBe("01:05:00");
  });
});
