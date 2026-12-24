import { InspectorPanel, type InspectorPanelProps } from "../inspector/inspector-panel";
import type { StudioAspectId } from "../viewport/types";
import type { StudioInspectorTab } from "../viewport/use-studio-shell";
import { StudioInspectorCanvas } from "./studio-inspector-canvas";
import { InspectorTabs } from "./studio-inspector-tabs";
import type { StagePixelSize, StudioPreviewQuality } from "./studio-stage-geometry";

export interface StudioInspectorPanelProps extends InspectorPanelProps {
  readonly activeTab: StudioInspectorTab;
  readonly aspectId: StudioAspectId;
  readonly previewQuality: StudioPreviewQuality;
  readonly stageSize: StagePixelSize;
  readonly onTabChange: (tab: StudioInspectorTab) => void;
  readonly onAspectChange: (aspectId: StudioAspectId) => void;
  readonly onPreviewQualityChange: (quality: StudioPreviewQuality) => void;
}

export function StudioInspectorPanel(p: StudioInspectorPanelProps) {
  return (
    <div className="studio__panel studio-inspector">
      <header className="studio-inspector__head">
        <InspectorTabs activeTab={p.activeTab} onTabChange={p.onTabChange} />
      </header>
      <div className="studio-inspector__scroll">
        {p.activeTab === "clip" ? (
          <div
            id="inspector-panel-clip"
            role="tabpanel"
            aria-labelledby="inspector-tab-clip"
            className="studio-inspector__clip-body"
          >
            <InspectorPanel {...p} />
          </div>
        ) : (
          <StudioInspectorCanvas
            aspectId={p.aspectId}
            previewQuality={p.previewQuality}
            stageSize={p.stageSize}
            onAspectChange={p.onAspectChange}
            onPreviewQualityChange={p.onPreviewQualityChange}
          />
        )}
      </div>
    </div>
  );
}
