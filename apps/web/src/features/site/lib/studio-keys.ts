export type StudioShortcutAction = "toggle-play" | "pause" | "back" | "forward";

export interface StudioShortcutEvent {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  } | null;
}

/** Form fields always keep their native typing behaviour. */
const FORM_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

/** Controls that already handle Space themselves (buttons, links, sliders, tabs). */
const SPACE_ACTIVATION_SELECTOR = 'button, a[href], [role="slider"], [role="tab"], summary';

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
 * Resolve a keydown event to a studio transport action.
 * Returns null when shortcuts are off, a modifier is held, or focus sits in a
 * form field. Space additionally defers to controls that natively activate on Space.
 * This satisfies WCAG 2.1.4 (single-character shortcuts can be turned off and
 * never fire while typing).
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

export interface StudioShortcutHandlers {
  isPlaying: () => boolean;
  togglePlay: () => void;
  pause: () => void;
  seekBy: (deltaSec: number) => void;
}

export interface StudioShortcutContext {
  shortcutsOn: boolean;
  drawerOpen: boolean;
  ready: boolean;
  handlers: StudioShortcutHandlers;
}

function toShortcutEvent(event: KeyboardEvent): StudioShortcutEvent {
  return {
    key: event.key,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    altKey: event.altKey,
    target: event.target instanceof HTMLElement ? event.target : null,
  };
}

function runShortcutAction(
  event: KeyboardEvent,
  action: StudioShortcutAction,
  handlers: StudioShortcutHandlers,
): void {
  if (action === "pause") {
    if (!handlers.isPlaying()) return;
    event.preventDefault();
    handlers.pause();
    return;
  }
  event.preventDefault();
  if (action === "toggle-play") handlers.togglePlay();
  else handlers.seekBy(action === "back" ? -1 : 1);
}

/** Apply a single-key studio transport shortcut, respecting drawer and ready-state guards. */
export function handleStudioShortcut(event: KeyboardEvent, context: StudioShortcutContext): void {
  if (context.drawerOpen) return;
  const action = resolveStudioShortcut(toShortcutEvent(event), context.shortcutsOn);
  if (!action || !context.ready) return;
  runShortcutAction(event, action, context.handlers);
}
