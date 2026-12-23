import { Panel, PanelBody, PanelHeader } from "@muejam/ui";
import { formatSmpteTimecode } from "../timeline/time-format";
import type { StudioMediaBinItem } from "./types";

export interface InspectorPanelProps {
  readonly item: StudioMediaBinItem | null;
  readonly fpsNum: number;
  readonly fpsDen: number;
}

/** Right context Inspector shell (`<= 90` LOC). */
export function InspectorPanel({ item, fpsNum, fpsDen }: InspectorPanelProps) {
  return (
    <Panel ariaLabel="Inspector" className="mj-area-inspector">
      <PanelHeader title="Inspector" />
      <PanelBody>
        {item === null ? (
          <p className="mj-mono">Select a clip to inspect timing and fit properties.</p>
        ) : (
          <dl className="mj-kv-list">
            <dt>Clip</dt>
            <dd>{item.title}</dd>
            <dt>Kind</dt>
            <dd>{item.kind}</dd>
            <dt>Duration</dt>
            <dd>{formatSmpteTimecode(item.durationFlicks, fpsNum, fpsDen)}</dd>
            <dt>Flicks</dt>
            <dd>{String(item.durationFlicks)}</dd>
            <dt>Fit Mode</dt>
            <dd>{item.fitMode}</dd>
            <dt>Speed</dt>
            <dd>{`${item.speedMultiplier.toFixed(2)}x`}</dd>
          </dl>
        )}
      </PanelBody>
    </Panel>
  );
}
