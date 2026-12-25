"use client";

import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { useEffect } from "react";
import type { IStudioPlaybackBridge } from "../../../studio-runtime/stage/types";
import type { TimelineController } from "../../../studio-runtime/store/timeline-controller";

export interface UseStudioShortcutsInput {
  readonly enabled: boolean;
  readonly bridge: IStudioPlaybackBridge;
  readonly controller: TimelineController;
  readonly durationFlicks: number;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function handleUndoShortcut(event: KeyboardEvent, controller: TimelineController): boolean {
  if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return false;
  event.preventDefault();
  if (event.shiftKey) controller.redo();
  else controller.undo();
  return true;
}

function handleTransportShortcut(
  event: KeyboardEvent,
  bridge: IStudioPlaybackBridge,
  durationFlicks: number,
): void {
  if (event.key === " ") {
    event.preventDefault();
    bridge.togglePlay();
    return;
  }
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  const delta = event.key === "ArrowRight" ? FLICKS_PER_SECOND : -FLICKS_PER_SECOND;
  const next = Math.max(
    0,
    Math.min(durationFlicks, bridge.clockReader.getPlayheadFlicks() + delta),
  );
  bridge.seekToFlicks(next);
}

/** Global keyboard shortcuts for playback and undo/redo (IME-safe, skips editable fields). */
export function useStudioShortcuts({
  enabled,
  bridge,
  controller,
  durationFlicks,
}: UseStudioShortcutsInput): void {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.isComposing || isEditableTarget(event.target)) return;
      if (handleUndoShortcut(event, controller)) return;
      handleTransportShortcut(event, bridge, durationFlicks);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [bridge, controller, durationFlicks, enabled]);
}
