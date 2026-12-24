import { type DurationFlicks, durationFlicks, secondsToFlicks } from "./flicks";

export const TRANSITION_IDS = [
  "cross-dissolve",
  "slide-left",
  "slide-right",
  "zoom-in",
  "wipe-left",
  "glitch-cut",
] as const;

export type TransitionId = (typeof TRANSITION_IDS)[number];

export type TransitionCategory = "dissolve" | "slide" | "zoom" | "wipe" | "stylized";
export type TransitionEasing = "linear" | "easeIn" | "easeOut" | "easeInOut";

export interface TransitionDescriptor {
  readonly id: TransitionId;
  readonly kernelCode: number;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly category: TransitionCategory;
  readonly defaultDurationFlicks: DurationFlicks;
  readonly minDurationFlicks: DurationFlicks;
  readonly maxDurationFlicks: DurationFlicks;
  readonly defaultEasing: TransitionEasing;
}

function makeTransition(
  id: TransitionId,
  kernelCode: number,
  nameEn: string,
  nameAr: string,
  category: TransitionCategory,
  defaultSec: number,
  minSec: number,
  maxSec: number,
  defaultEasing: TransitionEasing,
): TransitionDescriptor {
  return Object.freeze({
    id,
    kernelCode,
    nameEn,
    nameAr,
    category,
    defaultDurationFlicks: durationFlicks(secondsToFlicks(defaultSec)),
    minDurationFlicks: durationFlicks(secondsToFlicks(minSec)),
    maxDurationFlicks: durationFlicks(secondsToFlicks(maxSec)),
    defaultEasing,
  });
}

/** Canonical transition registry aligned 1:1 with `muejam-kernel::TransitionKind` codes (`0..5`). */
export const TRANSITION_REGISTRY: readonly TransitionDescriptor[] = Object.freeze([
  makeTransition(
    "cross-dissolve",
    0,
    "Cross Dissolve",
    "تلاشي متقاطع",
    "dissolve",
    0.5,
    0.1,
    3.0,
    "easeInOut",
  ),
  makeTransition(
    "slide-left",
    1,
    "Slide Left",
    "انزلاق لليسار",
    "slide",
    0.4,
    0.15,
    2.0,
    "easeOut",
  ),
  makeTransition(
    "slide-right",
    2,
    "Slide Right",
    "انزلاق لليمين",
    "slide",
    0.4,
    0.15,
    2.0,
    "easeOut",
  ),
  makeTransition("zoom-in", 3, "Zoom In", "تكبير سريع", "zoom", 0.35, 0.1, 1.5, "easeInOut"),
  makeTransition("wipe-left", 4, "Wipe Left", "مسح لليسار", "wipe", 0.45, 0.15, 2.0, "linear"),
  makeTransition("glitch-cut", 5, "Glitch Cut", "قطع رقمي", "stylized", 0.25, 0.08, 1.0, "easeIn"),
]);

const TRANSITION_BY_ID: Readonly<Record<string, TransitionDescriptor>> = Object.freeze(
  Object.fromEntries(TRANSITION_REGISTRY.map((entry) => [entry.id, entry])),
);

/** Look up a built-in transition descriptor by id. */
export function getTransitionById(id: string): TransitionDescriptor | undefined {
  return Object.hasOwn(TRANSITION_BY_ID, id) ? TRANSITION_BY_ID[id] : undefined;
}

/**
 * Clamp a requested transition duration in Flicks into the transition's `[min, max]` bounds
 * and (when provided) strictly `<= clipDurationFlicks`.
 */
export function clampTransitionDurationFlicks(
  transitionId: TransitionId,
  requestedFlicks: number,
  clipDurationFlicks?: DurationFlicks,
): DurationFlicks {
  const descriptor = getTransitionById(transitionId);
  if (descriptor === undefined) {
    throw new RangeError(`Unknown transition id "${String(transitionId)}".`);
  }
  const base =
    Number.isFinite(requestedFlicks) && Number.isSafeInteger(requestedFlicks)
      ? requestedFlicks
      : descriptor.defaultDurationFlicks;

  const upperBound =
    clipDurationFlicks === undefined
      ? descriptor.maxDurationFlicks
      : Math.min(descriptor.maxDurationFlicks, clipDurationFlicks);
  const lowerBound = Math.min(descriptor.minDurationFlicks, upperBound);
  const clamped = Math.max(lowerBound, Math.min(upperBound, base));
  return durationFlicks(Math.max(1, clamped));
}
