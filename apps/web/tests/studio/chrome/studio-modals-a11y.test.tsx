import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { StudioCopyProvider } from "../../../src/modules/studio/chrome/copy";
import CreditsModal from "../../../src/modules/studio/modals/credits-modal";
import DiffModal from "../../../src/modules/studio/modals/diff-modal";
import ExportModal from "../../../src/modules/studio/modals/export-modal";
import { StudioModalBar } from "../../../src/modules/studio/modals/studio-modal-bar";
import TemplateSaveModal from "../../../src/modules/studio/modals/template-save-modal";
import YouTubePublishModal from "../../../src/modules/studio/modals/youtube-publish-modal";

describe("T-070 Studio modals accessibility contracts", () => {
  it("renders modal launcher triggers and native dialog modals with localized EN/AR titles", () => {
    const barHtml = renderToStaticMarkup(
      <StudioCopyProvider locale="ar">
        <StudioModalBar projectTitle="Demo" projectId="local-1" onAnnounce={vi.fn()} />
      </StudioCopyProvider>,
    );
    expect(barHtml).toContain("open-template-modal");
    expect(barHtml).toContain("open-youtube-modal");
    expect(barHtml).toContain("open-credits-modal");
    expect(barHtml).toContain("قالب");

    const exportHtml = renderToStaticMarkup(
      <StudioCopyProvider locale="en">
        <ExportModal open onAnnounce={vi.fn()} onClose={vi.fn()} />
      </StudioCopyProvider>,
    );
    expect(exportHtml).toContain("<dialog");
    expect(exportHtml).toContain("aria-labelledby=");
    expect(exportHtml).toContain("Normalize audio loudness (BS.1770-4)");

    const templateHtml = renderToStaticMarkup(
      <StudioCopyProvider locale="en">
        <TemplateSaveModal open projectTitle="Demo" onAnnounce={vi.fn()} onClose={vi.fn()} />
      </StudioCopyProvider>,
    );
    expect(templateHtml).toContain("Save as Template");

    const ytHtml = renderToStaticMarkup(
      <StudioCopyProvider locale="en">
        <YouTubePublishModal open projectTitle="Demo" projectId="p1" onClose={vi.fn()} />
      </StudioCopyProvider>,
    );
    expect(ytHtml).toContain("YouTube OAuth publishing is not configured");

    const creditsHtml = renderToStaticMarkup(
      <StudioCopyProvider locale="en">
        <CreditsModal open onClose={vi.fn()} />
      </StudioCopyProvider>,
    );
    expect(creditsHtml).toContain("zero credits");

    const diffHtml = renderToStaticMarkup(
      <StudioCopyProvider locale="en">
        <DiffModal open onClose={vi.fn()} />
      </StudioCopyProvider>,
    );
    expect(diffHtml).toContain("Visual Timeline Diff");
  });
});
