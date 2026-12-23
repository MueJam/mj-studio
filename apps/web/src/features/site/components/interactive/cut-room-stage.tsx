import type { RefObject } from "react";
import {
  DEMO_CLIPS,
  DEMO_COPY,
  type DemoCaptionSpec,
  type DemoClipId,
  fillTemplate,
  formatSeconds,
  getAspectCopy,
  getClipSpec,
} from "../../data/demo";
import type { ActivePlayback, DemoState } from "../../lib/demo-machine";
import { getTimelineDuration } from "../../lib/demo-machine";
import { formatTimecode } from "../../lib/format";
import CutRoomTransport from "./cut-room-transport";
import { DEMO_MEDIA } from "./demo-media";

interface Props {
  state: DemoState;
  step: number;
  active: ActivePlayback;
  caption: DemoCaptionSpec | null;
  showCaptions: boolean;
  videoRefs: RefObject<Record<DemoClipId, HTMLVideoElement | null>>;
  onTogglePlay: () => void;
  onSeekBy: (deltaSec: number) => void;
  onSeek: (seconds: number) => void;
}

function CaptionText({ text, highlight }: { text: string; highlight: string }) {
  const at = text.indexOf(highlight);
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark>{highlight}</mark>
      {text.slice(at + highlight.length)}
    </>
  );
}

export default function CutRoomStage({
  state,
  step,
  active,
  caption,
  showCaptions,
  videoRefs,
  onTogglePlay,
  onSeekBy,
  onSeek,
}: Props) {
  const copy = DEMO_COPY;
  const aspect = getAspectCopy(state.aspectId);
  const duration = getTimelineDuration(state);
  const activeClip = active.kind === "clip" ? getClipSpec(active.clipId) : null;
  const timeText = `${formatTimecode(state.playheadSec)}${copy.transport.timeSeparator}${formatTimecode(duration)}`;
  const showGuides = step === 2;

  return (
    <>
      <figure className="cutroom__stage" aria-label={copy.stage.label}>
        <div className="cutroom__monitor-bar" aria-hidden="true">
          <span className="cutroom__monitor-label">
            <span className="cutroom__monitor-dot" />
            {copy.monitorLabel}
          </span>
          <span className="cutroom__monitor-meta">
            {aspect.label} · {copy.monitorFormat}
          </span>
        </div>

        <div className="cutroom__stage-shell">
          <div className={`cutroom__ratio cutroom__ratio--${aspect.id.replace(":", "x")}`}>
            {DEMO_CLIPS.map((clip) => {
              const media = DEMO_MEDIA[clip.id];
              const isActive = active.kind === "clip" && active.clipId === clip.id;
              return (
                <video
                  key={clip.id}
                  ref={(element) => {
                    videoRefs.current[clip.id] = element;
                  }}
                  className={`cutroom__video${isActive ? " is-active" : ""}`}
                  poster={media.poster}
                  muted
                  playsInline
                  preload="metadata"
                  tabIndex={-1}
                  aria-hidden="true"
                  data-clip={clip.id}
                >
                  <source src={media.webm} type="video/webm" />
                </video>
              );
            })}

            <div className="cutroom__scrim" aria-hidden="true" />

            {active.kind === "gap" && (
              <div className="cutroom__gap">
                <span className="cutroom__gap-eyebrow">{copy.stage.gapEyebrow}</span>
                <span className="cutroom__gap-time">{formatSeconds(active.item.durationSec)}s</span>
                <span className="cutroom__gap-sub">{copy.stage.gapSub}</span>
              </div>
            )}

            {showCaptions && caption && (
              <p
                key={`${caption.clipId}-${state.recipeId}`}
                className={`cutroom__caption cutroom__caption--${state.recipeId}`}
              >
                <CaptionText text={caption.text} highlight={caption.highlightWord} />
              </p>
            )}

            {showGuides && (
              <div className="cutroom__guides" aria-hidden="true">
                <span className="cutroom__guides-label">{copy.stage.guidesLabel}</span>
              </div>
            )}

            <span className="cutroom__now">
              {fillTemplate(copy.stage.nowPlayingTemplate, {
                title: activeClip ? activeClip.title : copy.stage.gapEyebrow,
              })}
            </span>
          </div>
        </div>

        <figcaption className="visually-hidden">
          {activeClip ? activeClip.alt : `${copy.stage.gapEyebrow}. ${copy.stage.gapSub}.`}
        </figcaption>
      </figure>

      <CutRoomTransport
        state={state}
        duration={duration}
        timeText={timeText}
        onTogglePlay={onTogglePlay}
        onSeekBy={onSeekBy}
        onSeek={onSeek}
      />
    </>
  );
}
