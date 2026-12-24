export type TimelineKeyboardCommand =
  | { readonly kind: "playhead-step"; readonly deltaFrames: number }
  | { readonly kind: "nudge"; readonly deltaFrames: number }
  | { readonly kind: "seek-boundary"; readonly edge: "start" | "end" }
  | { readonly kind: "delete"; readonly lift: boolean }
  | { readonly kind: "split" }
  | { readonly kind: "duplicate" }
  | { readonly kind: "copy" }
  | { readonly kind: "cut" }
  | { readonly kind: "paste" }
  | { readonly kind: "undo" }
  | { readonly kind: "redo" }
  | { readonly kind: "bookmark" }
  | { readonly kind: "escape" }
  | { readonly kind: "snap" };

export interface TimelineKeyboardEvent {
  readonly key: string;
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
}

function resolveModifierCommand(event: TimelineKeyboardEvent): TimelineKeyboardCommand | null {
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey === true ? { kind: "redo" } : { kind: "undo" };
  if (key === "y") return { kind: "redo" };
  if (key === "d") return { kind: "duplicate" };
  if (key === "c") return { kind: "copy" };
  if (key === "x") return { kind: "cut" };
  if (key === "v") return { kind: "paste" };
  return null;
}

function resolveAltCommand(
  event: TimelineKeyboardEvent,
  selectedClipId: string | null,
): TimelineKeyboardCommand | null {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return null;
  if (selectedClipId === null) return null;
  const direction = event.key === "ArrowLeft" ? -1 : 1;
  return { kind: "nudge", deltaFrames: direction * (event.shiftKey === true ? 10 : 1) };
}

function resolveBareKey(event: TimelineKeyboardEvent): TimelineKeyboardCommand | null {
  switch (event.key) {
    case "ArrowLeft":
      return { kind: "playhead-step", deltaFrames: event.shiftKey === true ? -10 : -1 };
    case "ArrowRight":
      return { kind: "playhead-step", deltaFrames: event.shiftKey === true ? 10 : 1 };
    case "Home":
      return { kind: "seek-boundary", edge: "start" };
    case "End":
      return { kind: "seek-boundary", edge: "end" };
    case "Delete":
    case "Backspace":
      return { kind: "delete", lift: event.shiftKey === true };
    case "s":
    case "S":
      return { kind: "split" };
    case "b":
    case "B":
      return { kind: "bookmark" };
    case "n":
    case "N":
      return { kind: "snap" };
    default:
      return null;
  }
}

/**
 * Guard 4: bare ArrowLeft/ArrowRight remain playhead frame stepping;
 * Alt+Arrow nudges the selected clip by 1 frame (Alt+Shift = 10 frames).
 */
export function resolveTimelineKeyboard(
  event: TimelineKeyboardEvent,
  selectedClipId: string | null,
): TimelineKeyboardCommand | null {
  if (event.key === "Escape") return { kind: "escape" };
  if (event.ctrlKey === true || event.metaKey === true) return resolveModifierCommand(event);
  if (event.altKey === true) return resolveAltCommand(event, selectedClipId);
  return resolveBareKey(event);
}
