export const FOCUS_RING = "mj-focus-ring";

export const BUTTON_BASE =
  "mj-focus-ring inline-flex min-h-11 items-center justify-center gap-2 border-2 text-base font-semibold transition-colors duration-150 motion-reduce:transition-none disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-paper-deep disabled:text-ink-muted";

export const BUTTON_PADDING = "px-5";

export const BUTTON_VARIANTS = {
  primary: "border-border bg-iris text-on-iris hover:bg-iris-pressed",
  secondary: "border-border bg-paper-raised text-ink hover:bg-paper-deep",
  ghost: "border-transparent bg-transparent text-ink hover:bg-paper-deep",
  danger:
    "border-status-error-border bg-status-error-bg text-status-error-fg hover:border-status-error-fg",
} as const;

export const CONTROL_BASE =
  "mj-control mj-focus-ring w-full px-3 py-2 text-start transition-colors duration-150 motion-reduce:transition-none";

export const TONE_CLASSES = {
  info: "border-status-info-border bg-status-info-bg text-status-info-fg",
  success: "border-status-success-border bg-status-success-bg text-status-success-fg",
  warning: "border-status-warning-border bg-status-warning-bg text-status-warning-fg",
  error: "border-status-error-border bg-status-error-bg text-status-error-fg",
  offline: "border-status-offline-border bg-status-offline-bg text-status-offline-fg",
} as const;

export type Tone = keyof typeof TONE_CLASSES;
