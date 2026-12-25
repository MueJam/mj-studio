import { type ComponentType, type LazyExoticComponent, lazy } from "react";
import type { StudioExtraPanelId } from "../chrome/copy";
import type { StudioExtraPanelProps } from "./extra-panel-shell";

export interface StudioExtraPanelEntry {
  readonly id: StudioExtraPanelId;
  readonly component: LazyExoticComponent<ComponentType<StudioExtraPanelProps>>;
}

export const STUDIO_EXTRA_PANELS: readonly StudioExtraPanelEntry[] = Object.freeze([
  { id: "voice", component: lazy(() => import("./voice-studio-panel")) },
  { id: "director", component: lazy(() => import("./director-brain-panel")) },
  { id: "ai-gen", component: lazy(() => import("./ai-generation-panel")) },
  { id: "motion", component: lazy(() => import("./motion-packs-panel")) },
  { id: "captions", component: lazy(() => import("./captions-templates-panel")) },
  { id: "transitions", component: lazy(() => import("./transitions-effects-panel")) },
  { id: "thumbnail", component: lazy(() => import("./thumbnail-studio-panel")) },
]);

export function findExtraPanel(id: StudioExtraPanelId): StudioExtraPanelEntry | undefined {
  return STUDIO_EXTRA_PANELS.find((entry) => entry.id === id);
}
