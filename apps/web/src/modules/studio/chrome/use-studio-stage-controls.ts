"use client";

import { type RefObject, useEffect, useState } from "react";

/** Manages fullscreen preview state without duplicating the engine's StageHandleAuditor. */
export function useStudioStageControls(
  stageRef: RefObject<HTMLDivElement | null>,
  unavailableMessage: string,
  onAnnounce: (message: string) => void,
) {
  const [isFull, setIsFull] = useState(false);

  useEffect(() => {
    const sync = (): void => setIsFull(document.fullscreenElement === stageRef.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [stageRef]);

  async function toggleFull(): Promise<void> {
    const el = stageRef.current;
    if (el === null || typeof el.requestFullscreen !== "function") {
      onAnnounce(unavailableMessage);
      return;
    }
    try {
      if (document.fullscreenElement === el) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      onAnnounce(unavailableMessage);
    }
  }

  return { isFull, toggleFull };
}
