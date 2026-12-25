import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { StudioProjectDocument } from "../projects/project-migrations";
import { createLocalSabPlaybackBridge, DEFAULT_BIN_ITEMS } from "../viewport/default-bridge";
import type { StudioBinTab, StudioMediaBinItem } from "../viewport/types";
import { type CapabilityProbeFn, useCapabilities } from "../viewport/use-capabilities";
import { useStudioShell } from "../viewport/use-studio-shell";
import { useStudioShortcuts } from "../viewport/use-studio-shortcuts";
import { StudioEditorStore } from "./editor-store";
import { useEscapeClose } from "./studio-popover";
import { StudioShellBlocked } from "./studio-shell-blocked";
import { applyImportOutcome, summarizeImportOutcome } from "./studio-shell-import";
import { StudioShellView } from "./studio-shell-view";
import { createTimelineController, toolbarActionsFromController } from "./timeline-controller";
import { useEditorStore } from "./use-editor-store";
import { useMediaDrop } from "./use-media-drop";
import { useProjectFileActions } from "./use-project-file-actions";

export interface SiteStudioShellProps {
  readonly initialProject?: StudioProjectDocument;
  readonly locale?: "en" | "ar";
  readonly onNavigateBilling?: () => void;
  readonly onUploadToCloud?: (item: StudioMediaBinItem, store: StudioEditorStore) => void;
  readonly onStoreReady?: (store: StudioEditorStore) => void;
  readonly capabilityProbe?: CapabilityProbeFn;
}

const billingOption = (fn?: () => void) => (fn !== undefined ? { onNavigateBilling: fn } : {});
export function SiteStudioShell({
  initialProject,
  locale,
  onNavigateBilling,
  onUploadToCloud,
  onStoreReady,
  capabilityProbe,
}: SiteStudioShellProps) {
  const store = useMemo(
    () => new StudioEditorStore(initialProject !== undefined ? { initialProject } : {}),
    [initialProject],
  );
  useEffect(() => {
    onStoreReady?.(store);
  }, [onStoreReady, store]);
  const editor = useEditorStore(store);
  const timeline = editor.project.timeline;
  const duration = Math.max(FLICKS_PER_SECOND, timeline.durationFlicks);
  const initialDurationRef = useRef(duration);
  const bridge = useMemo(() => createLocalSabPlaybackBridge(initialDurationRef.current), []);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const renders = useRef(0);
  renders.current += 1;
  const caps = useCapabilities(capabilityProbe);
  const [dismissed, setDismissed] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const shell = useStudioShell(DEFAULT_BIN_ITEMS[0]?.id ?? null);
  useEscapeClose(shell.drawer !== null, shell.closeDrawer);
  const bridgeRef = useRef(bridge);
  bridgeRef.current = bridge;
  const {
    announce: announceImport,
    setActiveBinTab,
    setSelectedClipId,
    setSelectedMediaId,
  } = shell;
  const handleImportFiles = useCallback(
    async (files: readonly File[]): Promise<void> => {
      if (files.length === 0) return;
      const snapshotBefore = store.getSnapshot();
      announceImport(`Importing ${files.length} ${files.length === 1 ? "file" : "files"}…`);
      await store.importFiles(files);
      const snapshotAfter = store.getSnapshot();
      const outcome = summarizeImportOutcome(snapshotBefore, snapshotAfter);
      announceImport(
        applyImportOutcome(outcome, snapshotAfter, {
          setActiveBinTab,
          setSelectedMediaId,
          setSelectedClipId,
          bridge: bridgeRef.current,
        }),
      );
    },
    [announceImport, setActiveBinTab, setSelectedClipId, setSelectedMediaId, store],
  );
  const drop = useMediaDrop((files) => {
    void handleImportFiles(files);
  });
  const seekToFlicks = useCallback((flicks: number) => bridge.seekToFlicks(flicks), [bridge]);
  const controller = useMemo(
    () =>
      createTimelineController({
        store,
        clockReader: bridge.clockReader,
        selectedClipId: shell.selectedClipId,
        onSelectClip: shell.setSelectedClipId,
        onSeekFlicks: seekToFlicks,
        onAnnounce: shell.announce,
        snapEnabled: shell.snapEnabled,
        setSnapEnabled: shell.setSnapEnabled,
      }),
    [
      bridge,
      seekToFlicks,
      shell.announce,
      shell.selectedClipId,
      shell.setSelectedClipId,
      shell.setSnapEnabled,
      shell.snapEnabled,
      store,
    ],
  );
  const actions = useMemo(() => toolbarActionsFromController(controller), [controller]);
  const { handleCopyProject, handleDownloadProject } = useProjectFileActions(store, shell.announce);
  useStudioShortcuts({
    enabled: shell.shortcutsOn,
    bridge,
    stepFlicks: FLICKS_PER_SECOND,
    durationFlicks: duration,
    onAnnounce: shell.announce,
  });
  useEffect(() => {
    if (rootRef.current) rootRef.current.dataset.renderCount = String(renders.current);
  });
  useEffect(() => {
    bridge.setDuration?.(duration);
  }, [bridge, duration]);
  useEffect(() => () => bridge.dispose(), [bridge]);
  useEffect(() => () => store.dispose(), [store]);
  const handleRailTab = useCallback(
    (tab: StudioBinTab) => {
      shell.setActiveBinTab(tab);
      shell.setDrawer("library");
    },
    [shell.setActiveBinTab, shell.setDrawer],
  );
  const billing = billingOption(onNavigateBilling);
  if (caps.status === "blocked") {
    const blocked = {
      rootRef,
      theme: shell.theme,
      decision: caps.decision,
      errorMessage: caps.errorMessage,
      billing,
    };
    return <StudioShellBlocked {...blocked} />;
  }
  return (
    <StudioShellView
      rootRef={rootRef}
      shell={shell}
      editor={editor}
      store={store}
      bridge={bridge}
      controller={controller}
      actions={actions}
      drop={drop}
      projectMenuOpen={projectMenuOpen}
      warnings={dismissed ? [] : (caps.decision?.warnings ?? [])}
      billing={billing}
      {...(locale !== undefined ? { locale } : {})}
      {...(onUploadToCloud !== undefined
        ? {
            onUploadToCloud: (itemId: string) => {
              const found = store.getSnapshot().project.binItems.find((b) => b.id === itemId);
              if (found !== undefined) onUploadToCloud(found, store);
            },
          }
        : {})}
      onProjectMenuOpenChange={setProjectMenuOpen}
      onRailTab={handleRailTab}
      onImportFiles={(files) => void handleImportFiles(files)}
      onCopyProject={handleCopyProject}
      onDownloadProject={handleDownloadProject}
      onDismissWarnings={() => setDismissed(true)}
    />
  );
}
