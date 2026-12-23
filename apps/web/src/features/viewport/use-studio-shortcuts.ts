import { useEffect } from "react";
import { resolveStudioShortcut, runStudioShortcutAction, toShortcutEvent } from "./studio-keys";
import type { IStudioPlaybackBridge } from "./types";

export interface UseStudioShortcutsParams {
  readonly enabled: boolean;
  readonly bridge: IStudioPlaybackBridge | null;
  readonly stepFlicks: number;
  readonly durationFlicks: number;
  readonly onAnnounce: (msg: string) => void;
}

/** Thin hook (`<= 45` LOC) binding WCAG 2.1.4 keyboard transport shortcuts. */
export function useStudioShortcuts({
  enabled,
  bridge,
  stepFlicks,
  durationFlicks,
  onAnnounce,
}: UseStudioShortcutsParams): void {
  useEffect(() => {
    if (bridge === null) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      const action = resolveStudioShortcut(toShortcutEvent(event), enabled);
      if (action === null) return;
      runStudioShortcutAction(event, action, stepFlicks, {
        isPlaying: () => bridge.isPlaying(),
        togglePlay: () => bridge.togglePlay(),
        pause: () => bridge.pause(),
        stepByFlicks: (delta) => {
          const cur = bridge.clockReader.getPlayheadFlicks();
          bridge.seekToFlicks(Math.min(Math.max(0, cur + delta), durationFlicks));
        },
        announce: onAnnounce,
      });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, bridge, stepFlicks, durationFlicks, onAnnounce]);
}
