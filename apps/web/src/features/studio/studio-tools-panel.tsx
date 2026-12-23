import { formatSmpteTimecode } from "../timeline/time-format";
import type { StudioMediaBinItem } from "../viewport/types";

export interface SiteStudioToolsPanelProps {
  readonly selectedItem: StudioMediaBinItem | null;
  readonly fpsNum: number;
  readonly fpsDen: number;
}

export function SiteStudioToolsPanel({ selectedItem, fpsNum, fpsDen }: SiteStudioToolsPanelProps) {
  return (
    <div className="studio__panel studio__tools-panel">
      <div className="studio__tool-content">
        <header className="studio__panel-head">
          <h2 className="studio__panel-title">Inspector</h2>
          <span className="studio__panel-meta">T-030</span>
        </header>
        <div className="studio__panel-scroll">
          {selectedItem === null ? (
            <p className="studio__panel-text">
              Select a clip to inspect timing and fit properties.
            </p>
          ) : (
            <dl className="studio__facts">
              <div>
                <dt>Clip</dt>
                <dd>{selectedItem.title}</dd>
              </div>
              <div>
                <dt>Kind</dt>
                <dd>{selectedItem.kind}</dd>
              </div>
              <div>
                <dt>Duration</dt>
                <dd>{formatSmpteTimecode(selectedItem.durationFlicks, fpsNum, fpsDen)}</dd>
              </div>
              <div>
                <dt>Fit mode</dt>
                <dd>{selectedItem.fitMode}</dd>
              </div>
              <div>
                <dt>Speed</dt>
                <dd>{selectedItem.speedMultiplier.toFixed(2)}x</dd>
              </div>
            </dl>
          )}
          <section className="studio-note-block" aria-label="OpenCut parity roadmap">
            <h3 className="studio__group-title">Editor workspace</h3>
            <p className="studio__panel-note">
              Canvas timeline reads the SAB master clock at zero React re-renders per second. Media
              import, project persistence and cut commands build on this same engine bridge.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
