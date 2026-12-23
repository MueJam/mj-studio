import type { RefObject } from "react";
import {
  DEMO_CLIPS,
  DEMO_COPY,
  DEMO_GAPS,
  fillTemplate,
  formatSeconds,
  getDiffItems,
} from "../../data/demo";
import { CAPTION_COUNT, type DemoState, SAVED_DURATION_SEC } from "../../lib/demo-machine";
import { DiffList, Ledger, PanelHead } from "./cut-room-panel-parts";
import { ArrowIcon, SparkIcon } from "./demo-icons";

interface Props {
  readonly state: DemoState;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly onStepChange: (step: number) => void;
  readonly onPropose: () => void;
  readonly onApply: () => void;
  readonly onDiscard: () => void;
}

export default function CutRoomTightenStep({
  state,
  headingRef,
  onStepChange,
  onPropose,
  onApply,
  onDiscard,
}: Props) {
  const copy = DEMO_COPY;
  const diffItems = getDiffItems(SAVED_DURATION_SEC, CAPTION_COUNT);
  const savedText = formatSeconds(SAVED_DURATION_SEC);
  const actWithFocus = (action: () => void) => action();
  const stepWithFocus = (next: number) => onStepChange(next);
  return (
    <>
      {state.phase === "raw" && (
        <>
          <PanelHead title={copy.tighten.title} headingRef={headingRef} />
          <p className="cutroom__panel-text">{copy.tighten.idleBody}</p>
          <p className="cutroom__stat">
            {fillTemplate(copy.tighten.rawStat, {
              clips: DEMO_CLIPS.length,
              gaps: DEMO_GAPS.length,
              seconds: savedText,
            })}
          </p>
          <div className="cutroom__actions">
            <button
              type="button"
              className="btn btn--primary btn--block"
              onClick={() => actWithFocus(onPropose)}
            >
              <SparkIcon />
              {copy.tighten.tightenCta}
            </button>
          </div>
          <p className="cutroom__note">{copy.tighten.tightenNote}</p>
        </>
      )}

      {state.phase === "review" && (
        <>
          <PanelHead title={copy.tighten.reviewTitle} headingRef={headingRef} />
          <p className="cutroom__panel-text">{copy.tighten.reviewBody}</p>
          <Ledger />
          <DiffList items={diffItems} />
          <div className="cutroom__actions">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => actWithFocus(onApply)}
            >
              {copy.tighten.applyCta}
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => actWithFocus(onDiscard)}
            >
              {copy.tighten.discardCta}
            </button>
          </div>
        </>
      )}

      {state.phase === "tightened" && (
        <>
          <PanelHead title={copy.tighten.appliedTitle} headingRef={headingRef} />
          <p className="cutroom__panel-text">
            {fillTemplate(copy.tighten.appliedBody, { seconds: savedText })}
          </p>
          <Ledger />
          <DiffList items={diffItems} applied />
          <div className="cutroom__actions">
            <button
              type="button"
              className="btn btn--primary btn--block"
              onClick={() => stepWithFocus(1)}
            >
              {copy.tighten.nextCta}
              <ArrowIcon />
            </button>
          </div>
        </>
      )}
    </>
  );
}
