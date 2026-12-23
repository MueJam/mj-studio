export type StudioShortcutAction = "toggle-play" | "pause" | "back" | "forward";

export interface StudioShortcutEvent {
  readonly key: string;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  readonly target?: {
    readonly tagName?: string;
    readonly isContentEditable?: boolean;
    readonly closest?: (selector: string) => unknown;
  } | null;
}

const FORM_SELECTOR = 'input, textarea, select, [contenteditable="true"]';
const SPACE_ACTIVATION_SELECTOR = 'button, a[href], [role="tab"], summary';

const KEY_ACTIONS: Readonly<Record<string, StudioShortcutAction>> = {
  " ": "toggle-play",
  Spacebar: "toggle-play",
  j: "back",
  J: "back",
  k: "pause",
  K: "pause",
  l: "forward",
  L: "forward",
};

function isFormTarget(target: StudioShortcutEvent["target"]): boolean {
  if (!target) return false;
  const tag = (target.tagName ?? "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return typeof target.closest === "function" && Boolean(target.closest(FORM_SELECTOR));
}

function isSpaceActivationTarget(target: StudioShortcutEvent["target"]): boolean {
  return (
    Boolean(target) &&
    typeof target?.closest === "function" &&
    Boolean(target.closest(SPACE_ACTIVATION_SELECTOR))
  );
}

/**
 * Resolves single-key transport shortcuts per WCAG 2.1.4.
 * Ignores modifiers, form inputs, `contenteditable`, and native Space controls.
 */
export function resolveStudioShortcut(
  event: StudioShortcutEvent,
  shortcutsEnabled: boolean,
): StudioShortcutAction | null {
  if (!shortcutsEnabled) return null;
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (isFormTarget(event.target)) return null;
  const action = KEY_ACTIONS[event.key];
  if (!action) return null;
  if (action === "toggle-play" && isSpaceActivationTarget(event.target)) return null;
  return action;
}

export function toShortcutEvent(event: KeyboardEvent): StudioShortcutEvent {
  return {
    key: event.key,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    altKey: event.altKey,
    target: event.target instanceof HTMLElement ? event.target : null,
  };
}

export interface TransportShortcutCallbacks {
  readonly isPlaying: () => boolean;
  readonly togglePlay: () => void;
  readonly pause: () => void;
  readonly stepByFlicks: (deltaFlicks: number) => void;
  readonly announce: (msg: string) => void;
}

/** Dispatches a resolved transport shortcut action and calls `preventDefault()`. */
export function runStudioShortcutAction(
  event: KeyboardEvent,
  action: StudioShortcutAction,
  stepFlicks: number,
  cb: TransportShortcutCallbacks,
): void {
  if (action === "pause") {
    if (!cb.isPlaying()) return;
    event.preventDefault();
    cb.pause();
    cb.announce("Paused");
    return;
  }
  event.preventDefault();
  if (action === "toggle-play") {
    cb.togglePlay();
    cb.announce(cb.isPlaying() ? "Playing" : "Paused");
    return;
  }
  cb.stepByFlicks(action === "back" ? -stepFlicks : stepFlicks);
  cb.announce(action === "back" ? "Stepped back 1 second" : "Stepped forward 1 second");
}
