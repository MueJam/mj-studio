import { useEffect, useRef, useState } from "react";
import { DEMO_COPY, type DemoClipId, fillTemplate } from "../../data/demo";
import { isRecipeId, RECIPE_BY_ID } from "../../data/recipes";
import { createCutRoomActions } from "../../lib/cut-room-demo-actions";
import {
  advance,
  createInitialDemoState,
  type DemoState,
  getActiveCaption,
  getActivePlayback,
  getTimeline,
  setRecipe,
} from "../../lib/demo-machine";
import { syncClipVideos } from "../../lib/video-sync";
import CutRoomDemoView from "./cut-room-demo-view";

export default function CutRoomDemo() {
  const [state, setState] = useState<DemoState>(createInitialDemoState);
  const [step, setStep] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const videoRefs = useRef<Record<DemoClipId, HTMLVideoElement | null>>({
    bloom: null,
    tide: null,
    city: null,
  });
  const wasPlayingRef = useRef(false);

  const timeline = getTimeline(state);
  const active = getActivePlayback(state);

  /* URL recipe sync happens after hydration so the first client render matches SSR. */
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("recipe");
    if (isRecipeId(requested)) {
      setState((prev) => setRecipe(prev, requested));
      setAnnouncement(
        fillTemplate(DEMO_COPY.announcements.recipeFromLink, {
          recipe: RECIPE_BY_ID[requested]?.name ?? requested,
        }),
      );
    }
  }, []);

  /* One rAF clock advances the playhead across clips and dead-air slates. */
  useEffect(() => {
    if (!state.isPlaying) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const delta = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      setState((prev) => advance(prev, delta));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [state.isPlaying]);

  /* Announce reaching the end without interrupting normal pause actions. */
  useEffect(() => {
    const atEnd = state.playheadSec >= timeline.durationSec - 0.02;
    if (wasPlayingRef.current && !state.isPlaying && atEnd) {
      setAnnouncement(
        fillTemplate(DEMO_COPY.announcements.ended, {
          mode: DEMO_COPY.statusBadge[state.phase],
        }),
      );
    }
    wasPlayingRef.current = state.isPlaying;
  }, [state.isPlaying, state.playheadSec, state.phase, timeline.durationSec]);

  /* Keep the pre-mounted clip elements in sync with the clock. */
  useEffect(() => {
    syncClipVideos(videoRefs, active, state.isPlaying);
  }, [active, state.isPlaying]);
  const showCaptions = state.phase === "tightened" || step > 0;
  const caption = showCaptions ? getActiveCaption(state) : null;
  const actions = createCutRoomActions({ state, setState, step, setStep, setAnnouncement });

  return (
    <CutRoomDemoView
      state={state}
      step={step}
      active={active}
      timeline={timeline}
      caption={caption}
      showCaptions={showCaptions}
      videoRefs={videoRefs}
      actions={actions}
      announcement={announcement}
    />
  );
}
