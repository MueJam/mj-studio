import type { StudioProjectDocument } from "../../../studio-runtime/projects/project-migrations";
import type { StudioAspectId } from "../../../studio-runtime/stage/types";
import type { StudioPreviewQuality } from "./use-studio-chrome-state";

const BASE_DIMS: Readonly<Record<StudioAspectId, readonly [number, number]>> = {
  "16:9": [1920, 1080],
  "9:16": [1080, 1920],
  "1:1": [1080, 1080],
  "4:5": [1080, 1350],
};

const QUALITY_SCALE: Readonly<Record<StudioPreviewQuality, number>> = {
  full: 1,
  half: 0.5,
  quarter: 0.25,
};

export function resolveStageDims(
  aspect: StudioAspectId,
  quality: StudioPreviewQuality,
): { readonly widthPx: number; readonly heightPx: number } {
  const [w, h] = BASE_DIMS[aspect];
  const scale = QUALITY_SCALE[quality];
  return {
    widthPx: Math.round(w * scale),
    heightPx: Math.round(h * scale),
  };
}

export function downloadProjectJson(project: StudioProjectDocument): void {
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${project.id}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}
