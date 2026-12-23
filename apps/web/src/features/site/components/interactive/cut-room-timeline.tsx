import type { MouseEvent } from "react";
import { DEMO_COPY, fillTemplate, formatSeconds, getClipSpec } from "../../data/demo";
import {
  buildClipNumbers,
  buildTimelineSummary,
  formatTimelineMeta,
} from "../../lib/cut-room-timeline";
import type { ActivePlayback, DemoState, DemoTimeline } from "../../lib/demo-machine";
import { formatPercent, formatTimecode } from "../../lib/format";
import CutRoomTimelineHead from "./cut-room-timeline-head";
import { CaptionBlock, isClipItem, RULER_STOPS } from "./cut-room-timeline-parts";
import { PlayheadCanvas } from "./playhead-canvas";

interface Props {
  state: DemoState;
  active: ActivePlayback;
  timeline: DemoTimeline;
  step: number;
  onSeek: (seconds: number) => void;
}

export default function CutRoomTimeline({ state, active, timeline, step, onSeek }: Props) {
  const copy = DEMO_COPY.timeline;
  const { items, durationSec } = timeline;

  const { clipNumber, clipCount } = buildClipNumbers(items);

  const captionsVisible = state.phase === "tightened" || state.phase === "review" || step > 0;
  const captionsGhost = state.phase === "review";
  const captionsPreview = state.phase === "raw" && step > 0;

  const activeClipId = active.kind === "clip" ? active.clipId : null;
  const playheadPercent = formatPercent(state.playheadSec, durationSec);
  const metaText = formatTimelineMeta(clipCount, durationSec);
  const summary = buildTimelineSummary(items, clipNumber, durationSec);

  const handleTracksClick = (event: MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    onSeek(ratio * durationSec);
  };

  return (
    <section className="cutroom__timeline" aria-label={copy.label} data-phase={state.phase}>
      <CutRoomTimelineHead phase={state.phase} metaText={metaText} />

      <div className="cutroom__timeline-body" dir="ltr">
        <div className="cutroom__track-labels" aria-hidden="true">
          <span />
          <span className="cutroom__track-label">
            <i>{copy.pictureTrack}</i>
            {copy.picture}
          </span>
          <span className="cutroom__track-label cutroom__track-label--captions">
            <i>{copy.captionsTrack}</i>
            {copy.captions}
          </span>
        </div>

        {/* biome-ignore lint/a11y/noStaticElementInteractions: click-to-seek shortcut; the transport range input is the keyboard seek control */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: click-to-seek shortcut; the transport range input is the keyboard seek control */}
        <div className="cutroom__tracks" onClick={handleTracksClick}>
          <div className="cutroom__ruler" aria-hidden="true">
            {RULER_STOPS.map((frac, index) => (
              <span
                key={frac}
                className="cutroom__tick"
                data-index={index}
                data-edge={
                  index === 0 ? "start" : index === RULER_STOPS.length - 1 ? "end" : undefined
                }
              >
                {formatTimecode(durationSec * frac)}
              </span>
            ))}
          </div>

          <div className="cutroom__track cutroom__track--picture">
            {items.map((item) => {
              if (item.kind === "gap") {
                return (
                  <div
                    key={item.id}
                    className={`cutroom__gap-block${state.phase === "review" ? " is-removing" : ""}`}
                    data-clip={item.id}
                  >
                    <span className="cutroom__gap-sign" aria-hidden="true">
                      −
                    </span>
                    <span className="cutroom__clip-label">
                      {fillTemplate(copy.gapTemplate, { seconds: formatSeconds(item.durationSec) })}
                    </span>
                  </div>
                );
              }

              const spec = getClipSpec(item.id);

              return (
                <div
                  key={item.id}
                  className={`cutroom__clip${activeClipId === item.id ? " is-current" : ""}`}
                  data-clip={item.id}
                >
                  <span className="cutroom__clip-label">
                    {fillTemplate(copy.clipTemplate, {
                      index: clipNumber.get(item.id) ?? "01",
                      title: spec.title,
                    })}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="cutroom__track cutroom__track--captions">
            {captionsVisible ? (
              items
                .filter(isClipItem)
                .map((item) => (
                  <CaptionBlock
                    key={item.id}
                    item={item}
                    index={clipNumber.get(item.id) ?? "01"}
                    ghost={captionsGhost}
                    preview={captionsPreview}
                  />
                ))
            ) : (
              <span className="cutroom__track-empty">{copy.emptyCaptions}</span>
            )}
          </div>

          <PlayheadCanvas percent={playheadPercent} />
        </div>
      </div>

      <p className="visually-hidden">{summary}</p>
    </section>
  );
}
