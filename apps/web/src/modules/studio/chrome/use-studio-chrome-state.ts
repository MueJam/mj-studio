"use client";

import { useCallback, useState } from "react";
import type {
  StudioAspectId,
  StudioBinTab,
  StudioTheme,
  StudioTimelineSize,
} from "../../../studio-runtime/stage/types";

export type StudioPreviewQuality = "full" | "half" | "quarter";
export type StudioInspectorTab = "canvas" | "clip";

export interface StudioChromeToast {
  readonly id: string;
  readonly message: string;
  readonly tone: "info" | "success" | "warning" | "error";
}

export function useStudioChromeState(initialMediaId: string | null) {
  const [activeBinTab, setActiveBinTab] = useState<StudioBinTab>("media");
  const [inspectorTab, setInspectorTab] = useState<StudioInspectorTab>("canvas");
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedMediaId, setSelectedMediaId] = useState<string | null>(initialMediaId);
  const [aspectId, setAspectId] = useState<StudioAspectId>("16:9");
  const [previewQuality, setPreviewQuality] = useState<StudioPreviewQuality>("half");
  const [theme, setTheme] = useState<StudioTheme>("light");
  const [zoomPxPerSec, setZoomPxPerSec] = useState(80);
  const [timelineSize, setTimelineSize] = useState<StudioTimelineSize>("comfort");
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [shortcutsOn, setShortcutsOn] = useState(true);
  const [announcement, setAnnouncement] = useState("");
  const [toast, setToast] = useState<StudioChromeToast | null>(null);

  const announce = useCallback((message: string) => {
    setAnnouncement(message);
    setToast({ id: String(Date.now()), message, tone: "info" });
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  }, []);

  const toggleShortcuts = useCallback(() => {
    setShortcutsOn((prev) => !prev);
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  return {
    activeBinTab,
    setActiveBinTab,
    inspectorTab,
    setInspectorTab,
    selectedClipId,
    setSelectedClipId,
    selectedMediaId,
    setSelectedMediaId,
    aspectId,
    setAspectId,
    previewQuality,
    setPreviewQuality,
    theme,
    toggleTheme,
    zoomPxPerSec,
    setZoomPxPerSec,
    timelineSize,
    setTimelineSize,
    snapEnabled,
    setSnapEnabled,
    shortcutsOn,
    toggleShortcuts,
    announcement,
    announce,
    toast,
    dismissToast,
  };
}
