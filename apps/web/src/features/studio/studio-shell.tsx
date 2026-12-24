import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { useEffect, useMemo, useRef } from "react";
import ProjectsToolbar from "../projects/projects-toolbar";
import { createLocalSabPlaybackBridge, DEFAULT_BIN_ITEMS } from "../viewport/default-bridge";
import { useStudioShell } from "../viewport/use-studio-shell";
import { useStudioShortcuts } from "../viewport/use-studio-shortcuts";
import { StudioEditorStore } from "./editor-store";
import { SiteStudioBar } from "./studio-bar";
import StudioChrome from "./studio-chrome";
import StudioMediaColumn from "./studio-media-column";
import { SiteStudioStagePanel } from "./studio-stage-panel";
import { SiteStudioTimelinePanel } from "./studio-timeline-panel";
import { SiteStudioToolsPanel } from "./studio-tools-panel";
import { useEditorStore } from "./use-editor-store";
import { useMediaDrop } from "./use-media-drop";

export interface SiteStudioShellProps {
  readonly onNavigateBilling?: () => void;
}

export function SiteStudioShell({ onNavigateBilling }: SiteStudioShellProps) {
  const store = useMemo(() => new StudioEditorStore(), []);
  const editor = useEditorStore(store);
  const timeline = editor.project.timeline;
  const timelineDuration = Math.max(FLICKS_PER_SECOND, timeline.durationFlicks);
  const ownBridge = useMemo(
    () => createLocalSabPlaybackBridge(timelineDuration),
    [timelineDuration],
  );
  const bridge = ownBridge;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const renderCountRef = useRef(0);
  renderCountRef.current += 1;

  const shell = useStudioShell(DEFAULT_BIN_ITEMS[0]?.id ?? null);
  const items = editor.project.binItems;
  const selectedItem = items.find((item) => item.id === shell.selectedClipId) ?? null;
  const clipCount = timeline.tracks.reduce((count, track) => count + track.items.length, 0);
  const drop = useMediaDrop((files) => {
    shell.announce(`Importing ${files.length} ${files.length === 1 ? "file" : "files"}.`);
    void store.importFiles(files);
  });

  useStudioShortcuts({
    enabled: shell.shortcutsOn,
    bridge,
    stepFlicks: FLICKS_PER_SECOND,
    durationFlicks: timelineDuration,
    onAnnounce: shell.announce,
  });

  useEffect(() => {
    if (rootRef.current !== null) {
      rootRef.current.dataset.renderCount = String(renderCountRef.current);
    }
  });
  useEffect(() => () => ownBridge.dispose(), [ownBridge]);
  useEffect(() => () => store.dispose(), [store]);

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
      data-clip-count={clipCount}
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
          {...(onNavigateBilling !== undefined ? { onNavigateBilling } : {})}
        />
        <main className="studio__shell" id="studio-workspace">
          <div className="studio__workspace">
            <div className="studio__tools-col">
              <ProjectsToolbar snapshot={editor} store={store} />
              <SiteStudioToolsPanel
                selectedItem={selectedItem}
                fpsNum={timeline.fpsNum}
                fpsDen={timeline.fpsDen}
              />
            </div>
            <div className="studio__stage-col">
              <SiteStudioStagePanel
                aspectId={shell.aspectId}
                bridge={bridge}
                durationFlicks={timelineDuration}
                shortcutsOn={shell.shortcutsOn}
                onAspectChange={shell.setAspectId}
                onAnnounce={shell.announce}
              />
            </div>
            <div className="studio__media-col">
              <StudioMediaColumn
                editor={editor}
                store={store}
                selectedClipId={shell.selectedClipId}
                activeTab={shell.activeBinTab}
                onTabChange={shell.setActiveBinTab}
                onSelectClip={shell.setSelectedClipId}
                onAnnounce={shell.announce}
              />
            </div>
            <div className="studio__timeline-col">
              <SiteStudioTimelinePanel
                editor={editor}
                store={store}
                clockReader={bridge.clockReader}
                selectedClipId={shell.selectedClipId}
                onSelectClip={shell.setSelectedClipId}
                zoomPxPerSec={shell.zoomPxPerSec}
                theme={shell.theme}
                onZoomChange={shell.setZoomPxPerSec}
                onSeekFlicks={(flicks) => bridge.seekToFlicks(flicks)}
                onDropMedia={(itemId, startFlicks) => {
                  void store.addBinItemToTimelineAction(itemId, startFlicks).then((ok) => {
                    shell.announce(
                      ok ? "Added clip to timeline." : "Could not add clip to timeline.",
                    );
                  });
                }}
                onAnnounce={shell.announce}
              />
            </div>
          </div>
        </main>
      </div>
      <StudioChrome dragging={drop.dragging} announcement={shell.announcement} />
    </div>
  );
}
