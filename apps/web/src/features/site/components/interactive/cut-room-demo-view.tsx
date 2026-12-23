import type { RefObject } from "react";
import { DEMO_COPY, type DemoCaptionSpec, type DemoClipId } from "../../data/demo";
import type { createCutRoomActions } from "../../lib/cut-room-demo-actions";
import type { ActivePlayback, DemoState, DemoTimeline } from "../../lib/demo-machine";
import CutRoomPanel from "./cut-room-panel";
import CutRoomSequence from "./cut-room-sequence";
import CutRoomStage from "./cut-room-stage";
import CutRoomTimeline from "./cut-room-timeline";
import { ResetIcon } from "./demo-icons";

export interface CutRoomDemoViewProps {
  readonly state: DemoState;
  readonly step: number;
  readonly active: ActivePlayback;
  readonly timeline: DemoTimeline;
  readonly caption: DemoCaptionSpec | null;
  readonly showCaptions: boolean;
  readonly videoRefs: RefObject<Record<DemoClipId, HTMLVideoElement | null>>;
  readonly actions: ReturnType<typeof createCutRoomActions>;
  readonly announcement: string;
}

export default function CutRoomDemoView(props: CutRoomDemoViewProps) {
  const { state, step, active, timeline, caption, showCaptions, videoRefs, actions, announcement } =
    props;
  return (
    <section
      className="cutroom"
      data-accent={state.accentId}
      data-phase={state.phase}
      data-step={step}
      data-recipe={state.recipeId}
      data-aspect={state.aspectId}
      aria-label={DEMO_COPY.regionLabel}
    >
      <div className="cutroom__top">
        <div className="cutroom__identity">
          <span className="cutroom__app">
            <span className="cutroom__app-mark" aria-hidden="true" />
            {DEMO_COPY.appLabel}
          </span>
          <span className="cutroom__divider" aria-hidden="true" />
          <span className="cutroom__project">{DEMO_COPY.projectName}</span>
          <span className="cutroom__project-note">{DEMO_COPY.projectNote}</span>
        </div>
        <div className="cutroom__status">
          <span className={`cutroom__badge cutroom__badge--${state.phase}`}>
            {DEMO_COPY.statusBadge[state.phase]}
          </span>
          <button type="button" className="cutroom__reset" onClick={actions.handleReset}>
            <ResetIcon size={15} />
            <span>{DEMO_COPY.frame.resetCta}</span>
          </button>
        </div>
      </div>

      <div className="cutroom__work">
        <CutRoomPanel
          state={state}
          step={step}
          onStepChange={actions.handleStepChange}
          onPropose={actions.handlePropose}
          onApply={actions.handleApply}
          onDiscard={actions.handleDiscard}
          onRecipe={actions.handleRecipe}
          onAccent={actions.handleAccent}
          onAspect={actions.handleAspect}
        />

        <div className="cutroom__viewer">
          <CutRoomStage
            state={state}
            step={step}
            active={active}
            caption={caption}
            showCaptions={showCaptions}
            videoRefs={videoRefs}
            onTogglePlay={actions.handleTogglePlay}
            onSeekBy={actions.handleSeekBy}
            onSeek={actions.handleSeek}
          />
        </div>

        <CutRoomSequence phase={state.phase} />

        <CutRoomTimeline
          state={state}
          active={active}
          timeline={timeline}
          step={step}
          onSeek={actions.handleSeek}
        />
      </div>

      <p className="cutroom__disclosure">{DEMO_COPY.demoDisclosure}</p>

      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </section>
  );
}
