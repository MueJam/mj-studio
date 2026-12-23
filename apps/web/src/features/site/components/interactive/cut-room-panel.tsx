import { useEffect, useRef } from "react";
import type { AccentId, AspectId } from "../../data/demo";
import { DEMO_COPY } from "../../data/demo";
import type { RecipeId } from "../../data/recipes";
import type { DemoState } from "../../lib/demo-machine";
import CutRoomFrameStep from "./cut-room-step-frame";
import CutRoomStyleStep from "./cut-room-step-style";
import CutRoomTightenStep from "./cut-room-step-tighten";

interface Props {
  state: DemoState;
  step: number;
  onStepChange: (step: number) => void;
  onPropose: () => void;
  onApply: () => void;
  onDiscard: () => void;
  onRecipe: (id: RecipeId) => void;
  onAccent: (id: AccentId) => void;
  onAspect: (id: AspectId) => void;
}

export default function CutRoomPanel({
  state,
  step,
  onStepChange,
  onPropose,
  onApply,
  onDiscard,
  onRecipe,
  onAccent,
  onAspect,
}: Props) {
  const copy = DEMO_COPY;
  const currentStep = copy.steps[step] ?? copy.steps[0];
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const focusHeadingRef = useRef(false);
  const viewKey = `${currentStep.id}-${state.phase}`;
  const lastViewRef = useRef(viewKey);

  useEffect(() => {
    if (lastViewRef.current === viewKey) return;
    lastViewRef.current = viewKey;
    if (!focusHeadingRef.current) return;
    focusHeadingRef.current = false;
    headingRef.current?.focus();
  }, [viewKey]);

  const stepWithFocus = (next: number) => {
    focusHeadingRef.current = true;
    onStepChange(next);
  };
  const actWithFocus = (action: () => void) => {
    focusHeadingRef.current = true;
    action();
  };
  return (
    <aside className="cutroom__panel">
      {/* biome-ignore lint/a11y/useSemanticElements: a group of step buttons is not a form fieldset */}
      <div className="cutroom__steps" role="group" aria-label={copy.stepNavLabel}>
        {copy.steps.map((item, index) => (
          <button
            key={item.id}
            type="button"
            className="cutroom__step"
            aria-current={index === step ? "step" : undefined}
            onClick={() => onStepChange(index)}
          >
            <span className="cutroom__step-index" aria-hidden="true">
              {item.index}
            </span>
            <span className="cutroom__step-label">{item.label}</span>
          </button>
        ))}
      </div>

      <div className="cutroom__panel-scroll">
        <section key={viewKey} className="cutroom__panel-body" aria-label={currentStep.label}>
          {currentStep.id === "tighten" && (
            <CutRoomTightenStep
              state={state}
              headingRef={headingRef}
              onStepChange={stepWithFocus}
              onPropose={() => actWithFocus(onPropose)}
              onApply={() => actWithFocus(onApply)}
              onDiscard={() => actWithFocus(onDiscard)}
            />
          )}
          {currentStep.id === "style" && (
            <CutRoomStyleStep
              state={state}
              headingRef={headingRef}
              onStepChange={stepWithFocus}
              onRecipe={onRecipe}
              onAccent={onAccent}
            />
          )}
          {currentStep.id === "frame" && (
            <CutRoomFrameStep
              state={state}
              headingRef={headingRef}
              onStepChange={stepWithFocus}
              onAspect={onAspect}
            />
          )}
        </section>
      </div>
    </aside>
  );
}
