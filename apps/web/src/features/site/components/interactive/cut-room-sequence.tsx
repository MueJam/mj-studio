import {
  DEMO_CLIPS,
  DEMO_COPY,
  DEMO_GAPS,
  type DemoPhase,
  fillTemplate,
  formatSeconds,
} from "../../data/demo";
import { RAW_DURATION_SEC, TIGHTENED_DURATION_SEC } from "../../lib/demo-machine";
import { formatTimecode } from "../../lib/format";

interface Props {
  phase: DemoPhase;
}

export default function CutRoomSequence({ phase }: Props) {
  const { tighten, stage, timeline } = DEMO_COPY;
  const currentDuration = phase === "tightened" ? TIGHTENED_DURATION_SEC : RAW_DURATION_SEC;

  return (
    <aside className="cutroom__sequence" aria-label={timeline.sequenceLabel}>
      <header className="cutroom__sequence-head">
        <h3 className="cutroom__sequence-title">{timeline.sequenceLabel}</h3>
        <span className="cutroom__sequence-count">
          {fillTemplate(timeline.countTemplate, { clips: DEMO_CLIPS.length })}
        </span>
      </header>

      <div className="cutroom__inventory">
        <div className="cutroom__inv-head">
          <span>{tighten.inventoryLabel}</span>
          <span className="cutroom__inv-value">{formatTimecode(currentDuration)}</span>
        </div>
        <ol className="cutroom__inv-list">
          {DEMO_CLIPS.flatMap((clip, index) => {
            const gap = DEMO_GAPS.find((candidate) => candidate.afterClipId === clip.id);
            const rows = [
              <li key={clip.id} className="cutroom__inv-row">
                <span className="cutroom__inv-index" aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="cutroom__inv-name">{clip.title}</span>
                <span className="cutroom__inv-dur">{formatSeconds(clip.durationSec)}s</span>
              </li>,
            ];
            if (gap) {
              rows.push(
                <li
                  key={gap.id}
                  className={`cutroom__inv-row cutroom__inv-row--gap${phase === "tightened" ? " is-cut" : ""}`}
                >
                  <span className="cutroom__inv-index" aria-hidden="true">
                    −
                  </span>
                  <span className="cutroom__inv-name">{stage.gapEyebrow}</span>
                  <span className="cutroom__inv-dur">{formatSeconds(gap.durationSec)}s</span>
                </li>,
              );
            }
            return rows;
          })}
        </ol>
        <div className="cutroom__inv-foot">
          <span>{tighten.inventoryTargetLabel}</span>
          <strong>{formatTimecode(TIGHTENED_DURATION_SEC)}</strong>
        </div>
      </div>
    </aside>
  );
}
