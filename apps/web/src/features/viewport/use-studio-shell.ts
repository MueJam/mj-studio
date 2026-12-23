import { useCallback, useState } from "react";
import type { ZoomPresetPxPerSec } from "../timeline/types";
import type { StudioAspectId, StudioBinTab, StudioTheme } from "./types";

/** Non-playback UI state ONLY (`<= 58` LOC). Zero `playhead`/`currentTime` in React state. */
export function useStudioShell(initialClipId: string | null) {
  const [selectedClipId, setSelectedClipId] = useState<string | null>(initialClipId);
  const [activeBinTab, setActiveBinTab] = useState<StudioBinTab>("media");
  const [aspectId, setAspectId] = useState<StudioAspectId>("16:9");
  const [zoomPxPerSec, setZoomPxPerSec] = useState<ZoomPresetPxPerSec>(96);
  const [shortcutsOn, setShortcutsOn] = useState<boolean>(true);
  const [theme, setTheme] = useState<StudioTheme>("light");
  const [announcement, setAnnouncement] = useState<string>("");

  const announce = useCallback((msg: string) => {
    setAnnouncement(msg);
  }, []);

  const toggleShortcuts = useCallback(() => {
    setShortcutsOn((prev) => {
      const next = !prev;
      setAnnouncement(next ? "Keyboard shortcuts enabled" : "Keyboard shortcuts disabled");
      return next;
    });
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: StudioTheme = prev === "dark" ? "light" : "dark";
      setAnnouncement(next === "dark" ? "Darkroom theme" : "Paper light theme");
      return next;
    });
  }, []);

  return {
    selectedClipId,
    setSelectedClipId,
    activeBinTab,
    setActiveBinTab,
    aspectId,
    setAspectId,
    zoomPxPerSec,
    setZoomPxPerSec,
    shortcutsOn,
    toggleShortcuts,
    theme,
    toggleTheme,
    announcement,
    announce,
  };
}
