"use client";

import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { useEffect, useMemo, useRef } from "react";
import type { Locale } from "../../../lib/locale";
import type { StudioProjectDocument } from "../../../studio-runtime/projects/project-migrations";
import { createLocalSabPlaybackBridge } from "../../../studio-runtime/stage/default-bridge";
import { StudioEditorStore } from "../../../studio-runtime/store/editor-store";
import { createTimelineController } from "../../../studio-runtime/store/timeline-controller";
import { useEditorStore } from "../../../studio-runtime/store/use-editor-store";
import { getStudioCopy } from "./copy";
import { useStudioChromeState } from "./use-studio-chrome-state";
import { useStudioDropImport } from "./use-studio-drop-import";
import { useStudioShortcuts } from "./use-studio-shortcuts";

export function useStudioShellSession(
  locale: Locale,
  initialProject: StudioProjectDocument,
  onStoreReady?: (store: StudioEditorStore) => void,
) {
  const copy = getStudioCopy(locale);
  const store = useMemo(() => new StudioEditorStore({ initialProject }), [initialProject]);
  const editor = useEditorStore(store);
  const duration = Math.max(FLICKS_PER_SECOND, editor.project.timeline.durationFlicks);
  const initDurationRef = useRef(duration);
  const bridge = useMemo(() => createLocalSabPlaybackBridge(initDurationRef.current), []);
  const state = useStudioChromeState(editor.project.binItems[0]?.id ?? null);
  const drop = useStudioDropImport(store, copy.media.importingPrefix, state.announce);

  useEffect(() => onStoreReady?.(store), [onStoreReady, store]);
  useEffect(() => bridge.setDuration?.(duration), [bridge, duration]);
  useEffect(() => {
    document.body.dataset.theme = state.theme;
    return () => {
      document.body.dataset.theme = "light";
    };
  }, [state.theme]);
  useEffect(() => () => bridge.dispose(), [bridge]);

  const { announce, selectedClipId, setSelectedClipId, snapEnabled, setSnapEnabled } = state;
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
    [announce, bridge, selectedClipId, setSelectedClipId, setSnapEnabled, snapEnabled, store],
  );

  useStudioShortcuts({ enabled: state.shortcutsOn, bridge, controller, durationFlicks: duration });

  return { copy, store, editor, bridge, state, drop, controller };
}
