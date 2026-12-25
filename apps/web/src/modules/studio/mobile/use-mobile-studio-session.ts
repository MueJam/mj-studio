"use client";

import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Locale } from "../../../lib/locale";
import { createLocalSabPlaybackBridge } from "../../../studio-runtime/stage/default-bridge";
import type {
  StudioAspectId,
  StudioMediaBinItem,
  StudioTheme,
} from "../../../studio-runtime/stage/types";
import { StudioEditorStore } from "../../../studio-runtime/store/editor-store";
import { canExtractAudioFromClip } from "../../../studio-runtime/store/extract-audio-plan";
import { createTimelineController } from "../../../studio-runtime/store/timeline-controller";
import { useEditorStore } from "../../../studio-runtime/store/use-editor-store";
import { findClipLocation } from "../../../studio-runtime/timeline/timeline-queries";
import { useStudioShortcuts } from "../chrome/use-studio-shortcuts";
import type { StudioBridgeContextValue } from "../runtime-bridge/studio-bridge-provider";
import { useCloudProjectSync } from "../runtime-bridge/use-cloud-project-sync";
import { getMobileStudioCopy } from "./mobile-copy";
import type { MobileSheetId } from "./mobile-thumb-dock";

function useIsCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    setCoarse(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setCoarse(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return coarse;
}

export type MobileBridgeSnapshot = Pick<
  StudioBridgeContextValue,
  | "project"
  | "source"
  | "cloudRevision"
  | "rawBlocksJson"
  | "clipMediaRefs"
  | "crossOriginIsolated"
  | "capabilityDecision"
>;

export function useMobileStudioSession(locale: Locale, bridgeCtx: MobileBridgeSnapshot) {
  const copy = getMobileStudioCopy(locale);
  const store = useMemo(
    () => new StudioEditorStore({ initialProject: bridgeCtx.project }),
    [bridgeCtx.project],
  );
  const editor = useEditorStore(store);
  const duration = Math.max(FLICKS_PER_SECOND, editor.project.timeline.durationFlicks);
  const initDurationRef = useRef(duration);
  const bridge = useMemo(() => createLocalSabPlaybackBridge(initDurationRef.current), []);

  const sync = useCloudProjectSync({
    projectId: bridgeCtx.project.id,
    source: bridgeCtx.source,
    initialRevision: bridgeCtx.cloudRevision,
    initialRawBlocksJson: bridgeCtx.rawBlocksJson,
    initialClipMediaRefs: bridgeCtx.clipMediaRefs,
  });
  const saveNowRef = useRef(sync.saveNow);
  saveNowRef.current = sync.saveNow;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [selectedClipId, setSelectedClipId] = useState<string | null>(
    () =>
      editor.project.timeline.tracks.flatMap((t) => t.items).find((i) => i.kind === "clip")?.id ??
      null,
  );
  const [theme, setTheme] = useState<StudioTheme>("dark");
  const [aspectId, setAspectId] = useState<StudioAspectId>("16:9");
  const [previewQuality, setPreviewQuality] = useState<"full" | "half" | "quarter">("half");
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [gestureActive, setGestureActive] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [activeSheet, setActiveSheet] = useState<MobileSheetId | null>(null);
  const [mountedSheets, setMountedSheets] = useState<Readonly<Record<MobileSheetId, boolean>>>({
    inspector: false,
    tracks: false,
    media: false,
    export: false,
  });
  const openerRef = useRef<HTMLElement | null>(null);
  const coarsePointer = useIsCoarsePointer();

  const announce = useCallback((msg: string) => setAnnouncement(msg), []);

  useEffect(() => bridge.setDuration?.(duration), [bridge, duration]);
  useEffect(() => {
    document.body.dataset.theme = theme;
    return () => {
      document.body.dataset.theme = "dark";
    };
  }, [theme]);
  useEffect(() => () => bridge.dispose(), [bridge]);
  useEffect(() => {
    if (bridgeCtx.source !== "cloud") return undefined;
    const unsub = store.subscribe(() => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => void saveNowRef.current(store), 2_500);
    });
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      unsub();
    };
  }, [bridgeCtx.source, store]);

  const controller = useMemo(
    () =>
      createTimelineController({
        store,
        clockReader: bridge.clockReader,
        selectedClipId,
        onSelectClip: setSelectedClipId,
        onSeekFlicks: (f) => bridge.seekToFlicks(f),
        onAnnounce: announce,
        snapEnabled,
        setSnapEnabled,
      }),
    [announce, bridge, selectedClipId, snapEnabled, store],
  );

  useStudioShortcuts({
    enabled: !coarsePointer && !gestureActive,
    bridge,
    controller,
    durationFlicks: duration,
  });

  const selectedLoc =
    selectedClipId !== null ? findClipLocation(editor.project.timeline, selectedClipId) : null;
  const selectedTrack = selectedLoc?.track ?? null;
  const selectedItem = selectedLoc?.item ?? null;
  const canExtractAudio = canExtractAudioFromClip(editor.project.timeline, selectedClipId);

  const openSheet = useCallback((sheet: MobileSheetId) => {
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMountedSheets((prev) => (prev[sheet] ? prev : { ...prev, [sheet]: true }));
    setActiveSheet(sheet);
  }, []);

  const closeSheet = useCallback(() => {
    setActiveSheet(null);
    queueMicrotask(() => openerRef.current?.focus());
  }, []);

  const stepSec = useCallback(
    (deltaSec: number) => {
      const next = Math.max(
        0,
        Math.min(duration, bridge.clockReader.getPlayheadFlicks() + deltaSec * FLICKS_PER_SECOND),
      );
      bridge.seekToFlicks(next);
    },
    [bridge, duration],
  );

  const importFiles = useCallback(
    async (files: readonly File[]) => {
      if (files.length === 0) return;
      await store.importFiles(files);
    },
    [store],
  );

  const appendMedia = useCallback(
    (item: StudioMediaBinItem) => {
      void store.addBinItemToTimelineAction(item.id);
    },
    [store],
  );

  return {
    copy,
    bridgeCtx,
    store,
    editor,
    bridge,
    sync,
    controller,
    selectedClipId,
    setSelectedClipId,
    selectedTrack,
    selectedItem,
    canExtractAudio,
    theme,
    toggleTheme: () => setTheme((prev) => (prev === "dark" ? "light" : "dark")),
    aspectId,
    setAspectId,
    previewQuality,
    setPreviewQuality,
    coarsePointer,
    setGestureActive,
    announcement,
    announce,
    activeSheet,
    mountedSheets,
    openSheet,
    closeSheet,
    stepSec,
    importFiles,
    appendMedia,
  };
}
