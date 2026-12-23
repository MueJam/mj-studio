import { DEMO_COPY } from "../../data/demo";
import type { DemoState } from "../../lib/demo-machine";

interface Props {
  readonly phase: DemoState["phase"];
  readonly metaText: string;
}

export default function CutRoomTimelineHead({ phase, metaText }: Props) {
  const copy = DEMO_COPY.timeline;
  return (
    <div className="cutroom__timeline-head">
      <div className="cutroom__timeline-left">
        <span className="cutroom__track-title">{copy.label}</span>
        {phase === "review" && (
          <div className="cutroom__legend">
            <span>
              <i className="cutroom__legend-mark cutroom__legend-mark--remove" aria-hidden="true">
                −
              </i>
              {copy.legendRemoved}
            </span>
            <span>
              <i className="cutroom__legend-mark cutroom__legend-mark--add" aria-hidden="true">
                +
              </i>
              {copy.legendAdded}
            </span>
          </div>
        )}
      </div>
      <span className="cutroom__scene-pill">{copy.sceneLabel}</span>
      <div className="cutroom__timeline-tools">
        <span className="cutroom__timeline-meta">{metaText}</span>
      </div>
    </div>
  );
}
