import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { StudioCopyProvider } from "../../../src/modules/studio/chrome/copy";
import { StudioTimelineBookmarks } from "../../../src/modules/studio/timeline/studio-timeline-bookmarks";
import { StudioTimelineHeaders } from "../../../src/modules/studio/timeline/studio-timeline-headers";
import { StudioTimelineResizer } from "../../../src/modules/studio/timeline/studio-timeline-resizer";
import { StudioTransportButton } from "../../../src/modules/studio/timeline/studio-transport-button";
import { createLocalSabPlaybackBridge } from "../../../src/studio-runtime/stage/default-bridge";
import type { TimelineController } from "../../../src/studio-runtime/store/timeline-controller";

const MOCK_CONTROLLER = {
  toggleMute: vi.fn(),
  toggleHidden: vi.fn(),
  toggleLock: vi.fn(),
  removeTrack: vi.fn(),
} as unknown as TimelineController;

describe("T-070 Studio timeline controls", () => {
  it("renders leaf transport, resizer presets, bookmarks, and localized track headers", () => {
    const bridge = createLocalSabPlaybackBridge(FLICKS_PER_SECOND * 10);
    try {
      const html = renderToStaticMarkup(
        <StudioCopyProvider locale="ar">
          <StudioTransportButton bridge={bridge} />
          <StudioTimelineResizer size="comfort" onChange={vi.fn()} />
          <StudioTimelineBookmarks
            bookmarks={[{ id: "b1", flicks: FLICKS_PER_SECOND, colorIndex: 0, label: "Intro" }]}
            onSeekFlicks={vi.fn()}
          />
          <StudioTimelineHeaders
            tracks={[
              { trackId: "t1", kind: "main", label: "Video 1", items: [] },
              { trackId: "t2", kind: "audio", label: "Audio 1", items: [] },
            ]}
            controller={MOCK_CONTROLLER}
          />
        </StudioCopyProvider>,
      );
      expect(html).toContain('data-testid="transport-play"');
      expect(html).toContain('data-playing="false"');
      expect(html).toContain('data-testid="timeline-resizer"');
      expect(html).toContain("Intro");
      expect(html).toContain("فيديو 1");
      expect(html).toContain("صوت 2");
    } finally {
      bridge.dispose();
    }
  });
});
