import type { RecipeId } from "./recipes";

/*
 * Single source of truth for EVERYTHING CutRoom says or shows.
 * Components and the pure state machine contain no user-facing English copy.
 */

export const DEMO_ASPECT_IDS = ["16:9", "9:16", "1:1"] as const;
export type AspectId = (typeof DEMO_ASPECT_IDS)[number];

export const DEMO_ACCENT_IDS = ["iris", "amber", "sage", "paper"] as const;
export type AccentId = (typeof DEMO_ACCENT_IDS)[number];

export const DEMO_PHASES = ["raw", "review", "tightened"] as const;
export type DemoPhase = (typeof DEMO_PHASES)[number];

export const DEMO_STEP_IDS = ["tighten", "style", "frame"] as const;
export type DemoStepId = (typeof DEMO_STEP_IDS)[number];

export type DemoClipId = "bloom" | "tide" | "city";
export type DemoGapId = "gap-bloom" | "gap-tide";

export interface DemoClipSpec {
  id: DemoClipId;
  mediaKey: DemoClipId;
  title: string;
  alt: string;
  inSec: number;
  outSec: number;
  durationSec: number;
  objectPositions: Record<AspectId, string>;
}

export const DEMO_CLIPS: readonly DemoClipSpec[] = [
  {
    id: "bloom",
    mediaKey: "bloom",
    title: "Bloom",
    alt: "Animated film still: a woman in a garden of oversized flowers holds a white bird on her hand.",
    inSec: 0.4,
    outSec: 3.6,
    durationSec: 3.2,
    objectPositions: { "16:9": "50% 42%", "9:16": "50% 46%", "1:1": "50% 50%" },
  },
  {
    id: "tide",
    mediaKey: "tide",
    title: "Tide",
    alt: "Animated film still: a pale hand rises from a pink lake between blue mountains and a red sun.",
    inSec: 1.2,
    outSec: 5.0,
    durationSec: 3.8,
    objectPositions: { "16:9": "50% 56%", "9:16": "50% 46%", "1:1": "50% 52%" },
  },
  {
    id: "city",
    mediaKey: "city",
    title: "City Eyes",
    alt: "Animated film still: a girl with round glasses reflecting a neon city at night.",
    inSec: 0.3,
    outSec: 2.8,
    durationSec: 2.5,
    objectPositions: { "16:9": "50% 50%", "9:16": "50% 50%", "1:1": "50% 50%" },
  },
] as const;

export const DEMO_GAPS: readonly { id: DemoGapId; afterClipId: DemoClipId; durationSec: number }[] =
  [
    { id: "gap-bloom", afterClipId: "bloom", durationSec: 2.2 },
    { id: "gap-tide", afterClipId: "tide", durationSec: 1.8 },
  ] as const;

export interface DemoCaptionSpec {
  clipId: DemoClipId;
  text: string;
  highlightWord: string;
  insetStartSec: number;
  insetEndSec: number;
}

export const DEMO_CAPTIONS: readonly DemoCaptionSpec[] = [
  {
    clipId: "bloom",
    text: "Three short films. One rough cut.",
    highlightWord: "rough cut",
    insetStartSec: 0.18,
    insetEndSec: 0.16,
  },
  {
    clipId: "tide",
    text: "Cut the pause. Keep the pulse.",
    highlightWord: "pulse",
    insetStartSec: 0.18,
    insetEndSec: 0.16,
  },
  {
    clipId: "city",
    text: "Then let the story move.",
    highlightWord: "story",
    insetStartSec: 0.18,
    insetEndSec: 0.16,
  },
] as const;

export const DEMO_ASPECTS: readonly {
  id: AspectId;
  ratio: number;
  ratioCss: string;
  label: string;
  hint: string;
}[] = [
  { id: "16:9", ratio: 16 / 9, ratioCss: "16 / 9", label: "16:9", hint: "YouTube & desktop" },
  { id: "9:16", ratio: 9 / 16, ratioCss: "9 / 16", label: "9:16", hint: "Shorts & Reels" },
  { id: "1:1", ratio: 1, ratioCss: "1 / 1", label: "1:1", hint: "Feed & square" },
] as const;

export const DEMO_ACCENTS: readonly { id: AccentId; label: string }[] = [
  { id: "iris", label: "Iris" },
  { id: "amber", label: "Amber" },
  { id: "sage", label: "Sage" },
  { id: "paper", label: "Paper" },
] as const;

/* ---------- Derived numbers (pure, reused by state machine and copy) ---------- */
export const DEMO_TOTAL_CLIP_SEC = round3(
  DEMO_CLIPS.reduce((total, clip) => total + clip.durationSec, 0),
);
export const DEMO_TOTAL_GAP_SEC = round3(
  DEMO_GAPS.reduce((total, gap) => total + gap.durationSec, 0),
);
export const DEMO_RAW_SEC = round3(DEMO_TOTAL_CLIP_SEC + DEMO_TOTAL_GAP_SEC);
export const DEMO_CAPTION_COUNT = DEMO_CAPTIONS.length;

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/* ---------- Copy ---------- */
export interface DiffItemCopy {
  id: string;
  sign: string;
  tone: "remove" | "add";
  label: string;
  detail: string;
}

export const DEMO_COPY = {
  regionLabel: "Interactive launch reel demo",
  appLabel: "CutRoom",
  projectName: "Launch reel",
  projectNote: "Three short films, cut into one sample reel",
  monitorLabel: "Program",
  monitorFormat: "1080p",
  statusBadge: {
    raw: "Rough cut",
    review: "Proposed edit",
    tightened: "Tightened cut",
  },
  stepNavLabel: "Demo steps",
  steps: [
    { id: "tighten", index: "01", label: "Tighten" },
    { id: "style", index: "02", label: "Style" },
    { id: "frame", index: "03", label: "Frame" },
  ],
  stage: {
    label: "Video preview",
    nowPlayingTemplate: "Now playing · {title}",
    gapEyebrow: "Dead air",
    gapSub: "A pause with nothing to say",
    guidesLabel: "Title safe",
  },
  transport: {
    back: "Back 1 second",
    play: "Play preview",
    pause: "Pause preview",
    forward: "Forward 1 second",
    seek: "Timeline position",
    timeSeparator: " / ",
  },
  timeline: {
    label: "Timeline",
    sceneLabel: "Main scene",
    sequenceLabel: "Sequence",
    countTemplate: "{clips} clips",
    picture: "Picture",
    captions: "Captions",
    pictureTrack: "V1",
    captionsTrack: "C1",
    metaTemplate: "{clips} clips · {duration}",
    clipTemplate: "{index} · {title}",
    gapTemplate: "Dead air · {seconds}s",
    captionTemplate: "CC {index}",
    legendRemoved: "Removed",
    legendAdded: "Added",
    emptyCaptions: "No captions yet",
    summary: {
      prefix: "Timeline: ",
      clip: "{label}, {seconds} seconds",
      gap: "Dead air, {seconds} seconds, removable",
      separator: "; ",
      total: "Total {seconds} seconds.",
    },
  },
  tighten: {
    title: "Let the rough cut breathe.",
    idleBody:
      "Three takes, two long pauses. Ask for a tighter cut and you will see every change before it lands — nothing moves until you apply it.",
    rawStat: "{clips} clips · {gaps} pauses · {seconds}s of dead air",
    inventoryLabel: "Rough cut inventory",
    inventoryTargetLabel: "After tighten",
    tightenCta: "Tighten the rough cut",
    tightenNote: "Takes about a second. No credits used on this demo.",
    reviewTitle: "Here's what we'd change.",
    reviewBody: "Two pauses go. Three caption beats arrive. Every take stays in the reel.",
    applyCta: "Apply edit",
    discardCta: "Discard",
    appliedTitle: "That's a tighter cut.",
    appliedBody: "{seconds}s lighter, with every take intact. Now give it a look.",
    nextCta: "Next: pick a look",
    backCta: "Back to Tighten",
  },
  style: {
    title: "Pick a look.",
    body: "Recipes bundle caption style, pacing and accent. Swap them at any time — captions update live on the preview.",
    recipesLabel: "Recipes",
    accentLabel: "Caption accent",
    nextCta: "Next: frame it",
    backCta: "Back",
  },
  frame: {
    title: "Ready for every screen.",
    body: "Switch the shape and the footage re-crops while captions stay inside the safe zone.",
    aspectLabel: "Frame shape",
    exportLine: "1080p · MP4 · 0 watermark",
    exportCta: "Get early access to export",
    exportNote: "Exports open at launch. Nothing from this demo leaves your browser.",
    resetCta: "Start over",
    backCta: "Back to Style",
  },
  diff: {
    removeLabel: "Trim dead air",
    removeDetail: "{gaps} pauses · {seconds}s shorter",
    addLabel: "Add {captions} caption beats",
    addDetail: "Clean, readable captions for every take",
    durationBeforeLabel: "Before",
    durationAfterLabel: "After",
    durationSavedLabel: "{seconds}s saved",
    ledgerLabel: "Before and after this edit",
  },
  announcements: {
    proposed:
      "Edit proposed: {seconds} seconds shorter, with {captions} caption beats added. Review the changes, then choose Apply edit or Discard.",
    applied:
      "Rough cut applied. {seconds} seconds shorter. Every take is still editable, and Start over resets the demo.",
    discarded: "Changes discarded. Back to the rough cut.",
    recipe: "Recipe set to {recipe}.",
    accent: "Caption accent set to {accent}.",
    aspect: "Frame shape set to {aspect}.",
    step: "Step {step} of 3: {label}.",
    play: "Playing the preview: {mode}.",
    pause: "Paused at {time}.",
    ended: "Reached the end of the preview: {mode}.",
    reset: "Demo reset to the rough cut.",
    recipeFromLink: "Recipe from your link applied: {recipe}.",
  },
  demoDisclosure:
    "A working preview, not the full editor. No signup, no upload, no card — the three clips and all edits stay in this browser.",
  exportHref: "/early-access?plan=updates&from=demo",
} as const;

export function fillTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    vars[key] === undefined ? "" : String(vars[key]),
  );
}

export function formatSeconds(seconds: number): string {
  return seconds.toFixed(1);
}

export function getDiffItems(savedSec: number, captionCount: number): DiffItemCopy[] {
  const { diff } = DEMO_COPY;
  return [
    {
      id: "remove-gaps",
      sign: "−",
      tone: "remove",
      label: diff.removeLabel,
      detail: fillTemplate(diff.removeDetail, {
        gaps: DEMO_GAPS.length,
        seconds: formatSeconds(savedSec),
      }),
    },
    {
      id: "add-captions",
      sign: "+",
      tone: "add",
      label: fillTemplate(diff.addLabel, { captions: captionCount }),
      detail: diff.addDetail,
    },
  ];
}

export function getStepCopy(stepId: DemoStepId) {
  return DEMO_COPY.steps.find((step) => step.id === stepId) ?? DEMO_COPY.steps[0];
}

export function getAspectCopy(aspectId: AspectId) {
  const fallback = DEMO_ASPECTS[0];
  const found = DEMO_ASPECTS.find((aspect) => aspect.id === aspectId) ?? fallback;
  if (!found) throw new Error(`Unknown aspect: ${aspectId}`);
  return found;
}

export function getAccentCopy(accentId: AccentId) {
  const fallback = DEMO_ACCENTS[0];
  const found = DEMO_ACCENTS.find((accent) => accent.id === accentId) ?? fallback;
  if (!found) throw new Error(`Unknown accent: ${accentId}`);
  return found;
}

export function getClipSpec(clipId: DemoClipId): DemoClipSpec {
  const clip = DEMO_CLIPS.find((item) => item.id === clipId);
  if (!clip) throw new Error(`Unknown clip: ${clipId}`);
  return clip;
}

export function getGapSpec(gapId: DemoGapId) {
  const gap = DEMO_GAPS.find((item) => item.id === gapId);
  if (!gap) throw new Error(`Unknown gap: ${gapId}`);
  return gap;
}

export function getCaptionSpec(clipId: DemoClipId): DemoCaptionSpec {
  const caption = DEMO_CAPTIONS.find((item) => item.clipId === clipId);
  if (!caption) throw new Error(`Unknown caption clip: ${clipId}`);
  return caption;
}

export function getDemoIdList(): {
  recipes: RecipeId[];
  aspects: AspectId[];
  accents: AccentId[];
} {
  return {
    recipes: ["founder-explainer", "fast-shorts", "editorial"],
    aspects: [...DEMO_ASPECT_IDS],
    accents: [...DEMO_ACCENT_IDS],
  };
}
