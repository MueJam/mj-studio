import type { RefObject } from "react";
import type { AspectId } from "../../data/demo";
import { DEMO_ASPECTS, DEMO_COPY } from "../../data/demo";
import type { DemoState } from "../../lib/demo-machine";
import { PanelHead } from "./cut-room-panel-parts";
import { ArrowIcon } from "./demo-icons";

interface Props {
  readonly state: DemoState;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly onStepChange: (step: number) => void;
  readonly onAspect: (id: AspectId) => void;
}

export default function CutRoomFrameStep({ state, headingRef, onStepChange, onAspect }: Props) {
  const copy = DEMO_COPY;
  const stepWithFocus = (next: number) => onStepChange(next);
  return (
    <>
      <PanelHead title={copy.frame.title} headingRef={headingRef} />
      <p className="cutroom__panel-text">{copy.frame.body}</p>

      <fieldset className="cutroom__fieldset">
        <legend className="cutroom__legend-label">{copy.frame.aspectLabel}</legend>
        <div className="cutroom__aspect-options">
          {DEMO_ASPECTS.map((aspect) => (
            <label key={aspect.id} className="cutroom__aspect-option">
              <input
                type="radio"
                name="cutroom-aspect"
                value={aspect.id}
                checked={state.aspectId === aspect.id}
                onChange={() => onAspect(aspect.id)}
              />
              <span className="cutroom__aspect-body">
                <span className="cutroom__aspect-icon" aria-hidden="true">
                  <span
                    className={`cutroom__aspect-shape cutroom__aspect-shape--${aspect.id.replace(":", "x")}`}
                  />
                </span>
                <span className="cutroom__aspect-label">{aspect.label}</span>
                <span className="cutroom__aspect-hint">{aspect.hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="cutroom__export">
        <span className="cutroom__export-line">{copy.frame.exportLine}</span>
        <a className="btn btn--primary btn--block" href={copy.exportHref}>
          {copy.frame.exportCta}
          <ArrowIcon />
        </a>
        <p className="cutroom__note">{copy.frame.exportNote}</p>
      </div>

      <div className="cutroom__actions">
        <button type="button" className="cutroom__text-btn" onClick={() => stepWithFocus(1)}>
          {copy.frame.backCta}
        </button>
      </div>
    </>
  );
}
