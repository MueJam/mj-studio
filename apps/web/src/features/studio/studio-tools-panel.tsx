import { InspectorPanel, type InspectorPanelProps } from "../inspector/inspector-panel";

export type SiteStudioToolsPanelProps = InspectorPanelProps;

export function SiteStudioToolsPanel(props: SiteStudioToolsPanelProps) {
  return (
    <div className="studio__panel studio__tools-panel">
      <div className="studio__tool-content">
        <header className="studio__panel-head">
          <h2 className="studio__panel-title">Inspector</h2>
        </header>
        <div className="studio__panel-scroll">
          <InspectorPanel {...props} />
        </div>
      </div>
    </div>
  );
}
