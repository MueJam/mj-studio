import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { useEffect, useMemo, useRef, useState } from "react";
import { findClipLocation } from "../timeline/timeline-queries";
import { CapabilityFallback, CapabilityWarnings } from "../viewport/capability-fallback";
import { createLocalSabPlaybackBridge, DEFAULT_BIN_ITEMS } from "../viewport/default-bridge";
import { type CapabilityProbeFn, useCapabilities } from "../viewport/use-capabilities";
import { useStudioShell } from "../viewport/use-studio-shell";
import { useStudioShortcuts } from "../viewport/use-studio-shortcuts";
import { StudioEditorStore } from "./editor-store";
import { canExtractAudioFromClip } from "./extract-audio-plan";
import { SiteStudioBar } from "./studio-bar";
import StudioChrome from "./studio-chrome";
import { createInspectorCallbacks } from "./studio-shell-actions";
import { StudioWorkspaceGrid } from "./studio-workspace-grid";
import { useEditorStore } from "./use-editor-store";
import { useMediaDrop } from "./use-media-drop";

export interface SiteStudioShellProps {
  readonly onNavigateBilling?: () => void;
  readonly capabilityProbe?: CapabilityProbeFn;
}

const countClips = (tracks: readonly { readonly items: readonly unknown[] }[]): number =>
  tracks.reduce((total, track) => total + track.items.length, 0);

const billingOption = (fn?: () => void) => (fn !== undefined ? { onNavigateBilling: fn } : {});

export function SiteStudioShell({ onNavigateBilling, capabilityProbe }: SiteStudioShellProps) {
  const store = useMemo(() => new StudioEditorStore(), []);
  const editor = useEditorStore(store);
  const timeline = editor.project.timeline;
  const duration = Math.max(FLICKS_PER_SECOND, timeline.durationFlicks);
  const bridge = useMemo(() => createLocalSabPlaybackBridge(duration), [duration]);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const renders = useRef(0);
  renders.current += 1;
  const caps = useCapabilities(capabilityProbe);
  const [dismissed, setDismissed] = useState(false);
  const shell = useStudioShell(DEFAULT_BIN_ITEMS[0]?.id ?? null);
  const items = editor.project.binItems;
  const loc = shell.selectedClipId ? findClipLocation(timeline, shell.selectedClipId) : null;
  const drop = useMediaDrop((files) => {
    shell.announce(`Importing ${files.length} ${files.length === 1 ? "file" : "files"}.`);
    void store.importFiles(files);
  });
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
  useEffect(() => () => bridge.dispose(), [bridge]);
  useEffect(() => () => store.dispose(), [store]);

  const billing = billingOption(onNavigateBilling);
  if (caps.status === "blocked") {
    return (
      <div
        ref={rootRef}
        className="studio"
        data-testid="studio-workspace"
        data-theme={shell.theme}
        data-render-count="1"
      >
        <CapabilityFallback
          decision={caps.decision}
          errorMessage={caps.errorMessage}
          {...billing}
        />
      </div>
    );
  }
  const inspector = createInspectorCallbacks(store, shell.setSelectedClipId, shell.announce);
  const warnings = dismissed ? [] : (caps.decision?.warnings ?? []);

  return (
    <div
      ref={rootRef}
      className="studio"
      data-testid="studio-workspace"
      data-theme={shell.theme}
      data-aspect={shell.aspectId}
      data-tool={shell.activeBinTab}
      data-shortcuts={shell.shortcutsOn ? "on" : "off"}
      data-save-state={editor.saveState}
      data-clip-count={countClips(timeline.tracks)}
      data-media-count={items.length}
      data-dragging={drop.dragging ? "true" : "false"}
      data-render-count="1"
      {...drop.handlers}
    >
      <div className="studio__window">
        <SiteStudioBar
          shortcutsOn={shell.shortcutsOn}
          theme={shell.theme}
          projectTitle={editor.project.title}
          projectNote={`Sequence 01 · ${items.length} clips`}
          onToggleShortcuts={shell.toggleShortcuts}
          onToggleTheme={shell.toggleTheme}
          {...billing}
        />
        <main className="studio__shell" id="studio-workspace">
          <StudioWorkspaceGrid
            editor={editor}
            store={store}
            bridge={bridge}
            track={loc?.track ?? null}
            item={loc?.item ?? null}
            selectedClipId={shell.selectedClipId}
            activeBinTab={shell.activeBinTab}
            aspectId={shell.aspectId}
            zoomPxPerSec={shell.zoomPxPerSec}
            durationFlicks={duration}
            shortcutsOn={shell.shortcutsOn}
            theme={shell.theme}
            canExtractAudio={canExtractAudioFromClip(timeline, shell.selectedClipId)}
            onSelectClip={shell.setSelectedClipId}
            onTabChange={shell.setActiveBinTab}
            onAspectChange={shell.setAspectId}
            onZoomChange={shell.setZoomPxPerSec}
            onAnnounce={shell.announce}
            inspector={inspector}
          />
          <StudioChrome dragging={drop.dragging} announcement={shell.announcement} />
        </main>
        <CapabilityWarnings warnings={warnings} onDismiss={() => setDismissed(true)} />
      </div>
    </div>
  );
}
