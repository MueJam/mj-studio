import type { Dispatch, SetStateAction } from "react";
import {
  type AccentId,
  type AspectId,
  DEMO_COPY,
  fillTemplate,
  formatSeconds,
  getAccentCopy,
  getAspectCopy,
} from "../data/demo";
import { RECIPE_BY_ID, type RecipeId } from "../data/recipes";
import {
  applyTighten,
  CAPTION_COUNT,
  type DemoState,
  discardDiff,
  pause,
  play,
  proposeTighten,
  resetDemo,
  SAVED_DURATION_SEC,
  seek,
  setAccent,
  setAspect,
  setRecipe,
} from "../lib/demo-machine";
import { formatTimecode } from "../lib/format";

export function syncRecipeParam(recipeId: RecipeId | null): void {
  const url = new URL(window.location.href);
  if (recipeId) {
    url.searchParams.set("recipe", recipeId);
  } else {
    url.searchParams.delete("recipe");
  }
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

export interface CutRoomActionDeps {
  readonly state: DemoState;
  readonly setState: Dispatch<SetStateAction<DemoState>>;
  readonly step: number;
  readonly setStep: Dispatch<SetStateAction<number>>;
  readonly setAnnouncement: Dispatch<SetStateAction<string>>;
}

export function createCutRoomActions({
  state,
  setState,
  step,
  setStep,
  setAnnouncement,
}: CutRoomActionDeps) {
  const announceStep = (nextStep: number) => {
    const item = DEMO_COPY.steps[nextStep] ?? DEMO_COPY.steps[0];
    setAnnouncement(
      fillTemplate(DEMO_COPY.announcements.step, {
        step: nextStep + 1,
        label: item.label,
      }),
    );
  };

  const handleStepChange = (nextStep: number) => {
    if (nextStep === step) return;
    setStep(nextStep);
    announceStep(nextStep);
  };

  const handlePropose = () => {
    if (state.phase !== "raw") return;
    setState(proposeTighten(state));
    setAnnouncement(
      fillTemplate(DEMO_COPY.announcements.proposed, {
        seconds: formatSeconds(SAVED_DURATION_SEC),
        captions: CAPTION_COUNT,
      }),
    );
  };

  const handleApply = () => {
    if (state.phase !== "review") return;
    setState(applyTighten(state));
    setAnnouncement(
      fillTemplate(DEMO_COPY.announcements.applied, {
        seconds: formatSeconds(SAVED_DURATION_SEC),
      }),
    );
  };

  const handleDiscard = () => {
    if (state.phase !== "review") return;
    setState(discardDiff(state));
    setAnnouncement(DEMO_COPY.announcements.discarded);
  };

  const handleSeek = (seconds: number) => {
    setState((prev) => seek(prev, seconds));
  };

  const handleSeekBy = (deltaSec: number) => {
    setState((prev) => seek(prev, prev.playheadSec + deltaSec));
  };

  const handleTogglePlay = () => {
    if (state.isPlaying) {
      const next = pause(state);
      setState(next);
      setAnnouncement(
        fillTemplate(DEMO_COPY.announcements.pause, {
          time: formatTimecode(next.playheadSec),
        }),
      );
      return;
    }
    const next = play(state);
    setState(next);
    setAnnouncement(
      fillTemplate(DEMO_COPY.announcements.play, {
        mode: DEMO_COPY.statusBadge[next.phase],
      }),
    );
  };

  const handleRecipe = (recipeId: RecipeId) => {
    setState((prev) => setRecipe(prev, recipeId));
    setAnnouncement(
      fillTemplate(DEMO_COPY.announcements.recipe, {
        recipe: RECIPE_BY_ID[recipeId]?.name ?? recipeId,
      }),
    );
    syncRecipeParam(recipeId);
  };

  const handleAccent = (accentId: AccentId) => {
    setState((prev) => setAccent(prev, accentId));
    setAnnouncement(
      fillTemplate(DEMO_COPY.announcements.accent, {
        accent: getAccentCopy(accentId).label,
      }),
    );
  };

  const handleAspect = (aspectId: AspectId) => {
    setState((prev) => setAspect(prev, aspectId));
    setAnnouncement(
      fillTemplate(DEMO_COPY.announcements.aspect, {
        aspect: getAspectCopy(aspectId).label,
      }),
    );
  };

  const handleReset = () => {
    setState(resetDemo());
    setStep(0);
    setAnnouncement(DEMO_COPY.announcements.reset);
    syncRecipeParam(null);
  };
  return {
    handleStepChange,
    handlePropose,
    handleApply,
    handleDiscard,
    handleSeek,
    handleSeekBy,
    handleTogglePlay,
    handleRecipe,
    handleAccent,
    handleAspect,
    handleReset,
  };
}
