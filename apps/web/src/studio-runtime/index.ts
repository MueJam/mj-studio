/**
 * Pure headless Studio runtime barrel (no React hooks, no JSX, no UI chrome).
 * Safe to import from client runtime bridges and pure unit tests without pulling
 * site/workspace bundles or React Server Component hook references.
 */

export type { StudioProjectDocument } from "./projects/project-migrations";
export {
  createEmptyProject,
  createSeedProject,
  summarizeProject,
} from "./projects/project-model";
export {
  OpfsProjectRepository,
  type ProjectRepository,
} from "./projects/project-storage";
export { createLocalSabPlaybackBridge } from "./stage/default-bridge";
export { StageHandleAuditor, type StageHandleSnapshot } from "./stage/stage-handle-auditor";
export { StudioEditorStore } from "./store/editor-store";
export type { EditorSnapshot } from "./store/editor-store-types";
export {
  createTimelineKernelPort,
  type KernelFactoryOptions,
} from "./timeline/kernel-factory";
export type { TimelineKernelPort } from "./timeline/kernel-types";
export type {
  TimelineItemView,
  TimelineTrackView,
  TimelineViewModel,
} from "./timeline/types";
export async function loadExportRuntimeModule() {
  return import("./export/export-runtime");
}
