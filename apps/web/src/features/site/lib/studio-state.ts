import { STUDIO_TOOLS, STUDIO_ZOOMS, type StudioTool, type StudioZoomId } from "../data/studio";

export interface StudioUrlState {
  tool: StudioTool | null;
  zoom: StudioZoomId | null;
}

export function isStudioTool(value: unknown): value is StudioTool {
  return typeof value === "string" && (STUDIO_TOOLS as readonly string[]).includes(value);
}

export function isStudioZoom(value: unknown): value is StudioZoomId {
  return typeof value === "string" && STUDIO_ZOOMS.some((option) => option.id === value);
}

/** Read only allowlisted deep-link parameters; anything else falls back to defaults. */
export function parseStudioSearch(search: string): StudioUrlState {
  const params = new URLSearchParams(search);
  const tool = params.get("tool");
  const zoom = params.get("zoom");
  return {
    tool: isStudioTool(tool) ? tool : null,
    zoom: isStudioZoom(zoom) ? zoom : null,
  };
}

/** Normalised query string: defaults are omitted so /studio stays clean. */
export function buildStudioSearch(
  state: { tool: StudioTool; zoom: StudioZoomId },
  current = "",
): string {
  const params = new URLSearchParams(current);
  if (state.tool === "co-director") params.delete("tool");
  else params.set("tool", state.tool);
  if (state.zoom === "fit") params.delete("zoom");
  else params.set("zoom", state.zoom);
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function getStudioZoomOption(id: StudioZoomId) {
  return STUDIO_ZOOMS.find((option) => option.id === id) ?? STUDIO_ZOOMS[0];
}
