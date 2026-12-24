import { type ComponentType, lazy } from "react";

export type StudioExtraPanelId =
  | "voice"
  | "director"
  | "ai-gen"
  | "motion"
  | "captions"
  | "transitions"
  | "thumbnail";

export interface StudioExtraPanelProps {
  readonly projectTitle: string;
  readonly onAnnounce: (message: string) => void;
  readonly onClose: () => void;
}

export interface StudioExtraPanelEntry {
  readonly id: StudioExtraPanelId;
  readonly label: string;
  readonly component: React.LazyExoticComponent<ComponentType<StudioExtraPanelProps>>;
}

export const STUDIO_EXTRA_PANELS: readonly StudioExtraPanelEntry[] = Object.freeze([
  { id: "voice", label: "Voice", component: lazy(() => import("./voice-studio-panel")) },
  { id: "director", label: "Director", component: lazy(() => import("./director-brain-panel")) },
  { id: "ai-gen", label: "AI Gen", component: lazy(() => import("./ai-generation-panel")) },
  { id: "motion", label: "Motion", component: lazy(() => import("./motion-packs-panel")) },
  {
    id: "captions",
    label: "Captions",
    component: lazy(() => import("./captions-templates-panel")),
  },
  {
    id: "transitions",
    label: "FX",
    component: lazy(() => import("./transitions-effects-panel")),
  },
  {
    id: "thumbnail",
    label: "Thumb",
    component: lazy(() => import("./thumbnail-studio-panel")),
  },
]);

export function findExtraPanel(id: StudioExtraPanelId): StudioExtraPanelEntry | undefined {
  return STUDIO_EXTRA_PANELS.find((entry) => entry.id === id);
}
