import { DEMO_GAPS, fillTemplate, formatSeconds } from "./demo";

/*
 * Single source of truth for everything the /studio preview says.
 * The React shell and its pure helpers contain no user-facing English copy.
 */

export const STUDIO_TOOLS = ["media", "co-director", "inspector"] as const;
export type StudioTool = (typeof STUDIO_TOOLS)[number];

export const STUDIO_ZOOMS = [
  { id: "fit", label: "Fit", scale: 1 },
  { id: "1.5", label: "1.5×", scale: 1.5 },
  { id: "2", label: "2×", scale: 2 },
] as const;
export type StudioZoomId = (typeof STUDIO_ZOOMS)[number]["id"];

export interface StudioDiffItem {
  id: string;
  sign: string;
  tone: "remove" | "add";
  label: string;
  detail: string;
}

export const STUDIO_COPY = {
  documentTitle: "Studio preview — Muejam Studio",
  metaDescription:
    "Step into the Muejam Studio preview: a light editing workspace for the launch reel with a working rough cut, clip inspector, aspect controls and keyboard shortcuts.",
  brandName: "Muejam Studio",
  previewBadge: "Studio preview",
  projectName: "Launch reel",
  projectNote: "Sequence 01 · 3 clips",
  statusBadge: {
    raw: "Rough cut",
    review: "Proposed edit",
    tightened: "Tightened cut",
  },
  resetCta: "Start over",
  exportHref: "/early-access?plan=updates&from=studio",
  exportCta: "Get early access",
  shortcuts: {
    toggle: "Shortcuts",
    label: "Keyboard shortcuts",
    hintOn: "Single-key shortcuts are on. Turn off to type normally.",
    hintOff: "Shortcuts are off. Keys type normally again.",
    enabledAnnounce: "Keyboard shortcuts turned on.",
    disabledAnnounce: "Keyboard shortcuts turned off.",
  },
  monitor: { label: "Program", format: "1080p" },
  stage: {
    label: "Video preview",
    nowPlayingTemplate: "Now playing · {title}",
    gapEyebrow: "Dead air",
    gapSub: "A pause with nothing to say",
  },
  transport: {
    back: "Back 1 second",
    play: "Play preview",
    pause: "Pause preview",
    forward: "Forward 1 second",
    seek: "Timeline position",
    timeSeparator: " / ",
    shortcutHint: "Space plays · J steps back · K pauses · L steps forward",
  },
  timeline: {
    label: "Timeline",
    sceneLabel: "Main scene",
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
    zoomLabel: "Timeline zoom",
    summary: {
      prefix: "Timeline: ",
      clip: "{label}, {seconds} seconds",
      gap: "Dead air, {seconds} seconds, removable",
      separator: "; ",
      total: "Total {seconds} seconds.",
    },
  },
  panelLabel: "Workspace tools",
  tools: [
    { id: "media", label: "Media" },
    { id: "co-director", label: "Co-Director" },
    { id: "inspector", label: "Inspector" },
  ],
  toolsPanel: {
    title: "Tools",
  },
  drawer: {
    close: "Close panel",
  },
  media: {
    title: "Media",
    binLabel: "Project media",
    countTemplate: "{count} clips",
    filterLabel: "Filter clips",
    filterPlaceholder: "Filter clips…",
    filterEmptyTitle: "No clips match that name.",
    filterEmptyBody: "Try a different word or clear the filter.",
    clearFilter: "Clear filter",
    pausesLabel: "Dead air",
    pausesRemoved: "Both dead-air pauses were removed in the tightened cut.",
    selectedLabel: "Selected clip",
    gapRowTemplate: "Dead air · {seconds}s",
    gapNoteTemplate: "After {title}",
    inspectAnnounce: "Inspecting {title} at {time}.",
    details: {
      inLabel: "Source in",
      outLabel: "Source out",
      durationLabel: "Duration",
      shapeLabel: "Frame shape",
      timelineLabel: "On timeline",
    },
  },
  coDirector: {
    title: "Co-Director",
    raw: {
      title: "Tighten the rough cut.",
      body: "Two pauses sit in this rough cut. The Co-Director proposes each change first — nothing moves until you apply it.",
      statTemplate: "{clips} clips · {gaps} pauses · {seconds}s of dead air",
      cta: "Tighten the rough cut",
      note: "Takes about a second. No credits used in this preview.",
    },
    review: {
      title: "Review the proposal.",
      body: "Two pauses go. Three caption beats arrive. Every take stays in the sequence.",
      applyCta: "Apply edit",
      discardCta: "Discard",
      beforeLabel: "Before",
      afterLabel: "After",
      savedTemplate: "{seconds}s saved",
      ledgerLabel: "Before and after this edit",
      diffLabel: "Proposed changes",
    },
    tightened: {
      title: "Tighter cut applied.",
      body: "{seconds}s lighter, with every take intact. Caption beats are now in the sequence.",
      openInspector: "Open Inspector",
      note: "Every take stays editable. Start over resets the workspace.",
      diffLabel: "Applied changes",
    },
    diff: {
      removeLabel: "Trim dead air",
      removeDetail: "{gaps} pauses · {seconds}s shorter",
      addLabel: "Add {captions} caption beats",
      addDetail: "Clean, readable captions for every take",
      removeSign: "−",
      addSign: "+",
    },
    announcements: {
      proposed:
        "Edit proposed: {seconds} seconds shorter, with {captions} caption beats added. Review the changes, then apply or discard.",
      applied: "Rough cut applied. {seconds} seconds shorter. Every take is still editable.",
      discarded: "Changes discarded. Back to the rough cut.",
    },
  },
  inspector: {
    title: "Inspector",
    metaLabel: "Properties",
    sequenceLabel: "Sequence",
    statusLabel: "Status",
    durationLabel: "Duration",
    clipsLabel: "Clips",
    captionsLabel: "Caption beats",
    aspectLabel: "Frame shape",
    recipeLabel: "Recipe",
    accentLabel: "Caption accent",
    captionsHintPending:
      "Captions appear on the stage and timeline after you apply the Co-Director edit.",
    captionsHintApplied: "Caption accent updates the stage and timeline instantly.",
    deliveryLabel: "Delivery",
    exportLine: "1080p · MP4 · 0 watermark",
    exportCta: "Get early access to export",
    exportNote: "Exports open at launch. Nothing in this preview leaves your browser.",
    announcements: {
      aspect: "Frame shape set to {aspect}.",
      recipe: "Recipe set to {recipe}.",
      accent: "Caption accent set to {accent}.",
    },
  },
  states: {
    loading: {
      title: "Preparing workspace…",
      body: "Loading the viewer, timeline and Co-Director.",
    },
    empty: {
      title: "Nothing in the bin yet.",
      body: "Add at least one clip to start cutting. This preview ships with three sample films.",
      action: "Load sample clips",
    },
    error: {
      title: "The viewer could not load.",
      body: "The sample clips did not load in this browser. Check your connection and try again.",
      action: "Try again",
    },
  },
  announcements: {
    play: "Playing the preview: {mode}.",
    pause: "Paused at {time}.",
    ended: "Reached the end of the preview: {mode}.",
    reset: "Workspace reset to the rough cut.",
    zoom: "Timeline zoom set to {zoom}.",
    recovered: "Workspace ready.",
    loading: "Preparing the workspace.",
  },
  foot: {
    note: "Preview build · Accounts open at launch · Nothing uploads from this page.",
    navLabel: "Preview links",
    links: [
      { label: "Back to Muejam Studio", href: "/" },
      { label: "Join early access", href: "/early-access?plan=updates&from=studio" },
      { label: "Privacy", href: "/privacy" },
    ],
  },
} as const;

export function getStudioDiff(savedSec: number, captionCount: number): StudioDiffItem[] {
  const { diff } = STUDIO_COPY.coDirector;
  return [
    {
      id: "remove-gaps",
      sign: diff.removeSign,
      tone: "remove",
      label: diff.removeLabel,
      detail: fillTemplate(diff.removeDetail, {
        gaps: DEMO_GAPS.length,
        seconds: formatSeconds(savedSec),
      }),
    },
    {
      id: "add-captions",
      sign: diff.addSign,
      tone: "add",
      label: fillTemplate(diff.addLabel, { captions: captionCount }),
      detail: diff.addDetail,
    },
  ];
}
