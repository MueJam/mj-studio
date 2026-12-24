import { useCallback, useState } from "react";
import type { StudioPreviewQuality } from "../studio/studio-stage-geometry";
import type { ZoomPresetPxPerSec } from "../timeline/types";
import type { StudioAspectId, StudioBinTab } from "./types";
import { useStudioToggles } from "./use-studio-toggles";

export type StudioInspectorTab = "clip" | "canvas";
export type StudioDrawer = "library" | "inspector" | null;

/** Non-playback UI state ONLY (`<= 60` LOC). Zero `playhead`/`currentTime` in React state. */
export function useStudioShell(initialClipId: string | null) {
  const [selectedClipId, setSelectedClipId] = useState<string | null>(initialClipId);
  const [selectedMediaId, setSelectedMediaId] = useState<string | null>(initialClipId);
  const [activeBinTab, setActiveBinTab] = useState<StudioBinTab>("media");
  const [aspectId, setAspectId] = useState<StudioAspectId>("16:9");
  const [previewQuality, setPreviewQuality] = useState<StudioPreviewQuality>("720p");
  const [inspectorTab, setInspectorTab] = useState<StudioInspectorTab>("clip");
  const [zoomPxPerSec, setZoomPxPerSec] = useState<ZoomPresetPxPerSec>(96);
  const [announcement, setAnnouncement] = useState("");
  const [drawer, setDrawer] = useState<StudioDrawer>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const announce = useCallback((msg: string) => setAnnouncement(msg), []);
  const closeDrawer = useCallback(() => setDrawer(null), []);
  const prefs = useStudioToggles(announce);
  return {
    selectedClipId,
    setSelectedClipId,
    selectedMediaId,
    setSelectedMediaId,
    activeBinTab,
    setActiveBinTab,
    aspectId,
    setAspectId,
    previewQuality,
    setPreviewQuality,
    inspectorTab,
    setInspectorTab,
    zoomPxPerSec,
    setZoomPxPerSec,
    shortcutsOn: prefs.shortcutsOn,
    toggleShortcuts: prefs.toggleShortcuts,
    theme: prefs.theme,
    toggleTheme: prefs.toggleTheme,
    timelineSize: prefs.timelineSize,
    setTimelineSize: prefs.setTimelineSize,
    announcement,
    announce,
    drawer,
    setDrawer,
    closeDrawer,
    snapEnabled,
    setSnapEnabled,
  };
}
