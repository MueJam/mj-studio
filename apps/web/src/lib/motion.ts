export const MOTION_DURATION_FAST_MS = 120;
export const MOTION_DURATION_BASE_MS = 180;
export const MOTION_DURATION_SLOW_MS = 280;

export const MOTION_EASE_STANDARD_CSS = "cubic-bezier(0.2, 0, 0, 1)";
export const MOTION_EASE_EMPHASIZED_CSS = "cubic-bezier(0.2, 0.8, 0.2, 1)";

export const MOTION_TOKENS = {
  durationFast: "var(--motion-duration-fast)",
  durationBase: "var(--motion-duration-base)",
  durationSlow: "var(--motion-duration-slow)",
  easeStandard: "var(--ease-standard)",
  easeEmphasized: "var(--ease-emphasized)",
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function motionDurationMs(kind: "fast" | "base" | "slow", reduced = false): number {
  if (reduced) return 0;
  if (kind === "fast") return MOTION_DURATION_FAST_MS;
  if (kind === "slow") return MOTION_DURATION_SLOW_MS;
  return MOTION_DURATION_BASE_MS;
}
