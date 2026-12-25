import { lazy, Suspense, useRef, useState } from "react";
import { findClipLocation } from "../timeline/timeline-queries";
import { CapabilityWarnings } from "../viewport/capability-fallback";
import { canExtractAudioFromClip } from "./extract-audio-plan";
import { StudioModalBar } from "./modals/studio-modal-bar";
import StudioChrome from "./studio-chrome";
import { StudioLocaleProvider } from "./studio-copy";
import { StudioRail } from "./studio-rail";
import { createInspectorCallbacks } from "./studio-shell-actions";
import type { StudioShellViewProps } from "./studio-shell-view-types";
import { resolvePreviewDimensions } from "./studio-stage-geometry";
import { StudioTopbar } from "./studio-topbar";
import { StudioWorkspaceGrid } from "./studio-workspace-grid";

const LazyDiffDrawer = lazy(() => import("../diff/diff-drawer"));

function optionalLocaleProp(locale: "en" | "ar" | undefined) {
  return locale !== undefined ? { locale } : {};
}

function optionalUploadProp(fn: ((itemId: string) => void) | undefined) {
  return fn !== undefined ? { onUploadToCloud: fn } : {};
}

export function StudioShellView(p: StudioShellViewProps) {
  const renderCountRef = useRef(0);
  renderCountRef.current += 1;
  const [diffOpen, setDiffOpen] = useState(false);
  const timeline = p.editor.project.timeline;
  const loc = p.shell.selectedClipId ? findClipLocation(timeline, p.shell.selectedClipId) : null;
  const stageSize = resolvePreviewDimensions(p.shell.aspectId, p.shell.previewQuality);
  const inspector = createInspectorCallbacks(p.store, p.shell.setSelectedClipId, p.shell.announce);
  const locale = p.locale ?? "en";
  return (
    <StudioLocaleProvider locale={locale}>
      <div
        ref={p.rootRef}
        className="studio"
        data-testid="studio-workspace"
        data-theme={p.shell.theme}
        data-aspect={p.shell.aspectId}
        data-tool={p.shell.activeBinTab}
        data-shortcuts={p.shell.shortcutsOn ? "on" : "off"}
        data-save-state={p.editor.saveState}
        data-clip-count={timeline.tracks.reduce((n, track) => n + track.items.length, 0)}
        data-media-count={p.editor.project.binItems.length}
        data-dragging={p.drop.dragging ? "true" : "false"}
        data-drawer={p.shell.drawer ?? "none"}
        data-render-count={String(renderCountRef.current)}
        {...p.drop.handlers}
      >
        <div className="studio__window">
          <div className="studio__app">
            <StudioRail
              activeTab={p.shell.activeBinTab}
              projectMenuOpen={p.projectMenuOpen}
              shortcutsOn={p.shell.shortcutsOn}
              theme={p.shell.theme}
              onSelectTab={p.onRailTab}
              onOpenProjects={() => p.onProjectMenuOpenChange(true)}
              onToggleShortcuts={p.shell.toggleShortcuts}
              onToggleTheme={p.shell.toggleTheme}
              {...p.billing}
            />
            <div className="studio__main">
              <StudioTopbar
                editor={p.editor}
                store={p.store}
                theme={p.shell.theme}
                drawer={p.shell.drawer}
                projectMenuOpen={p.projectMenuOpen}
                hasSelection={p.shell.selectedClipId !== null}
                onProjectMenuOpenChange={p.onProjectMenuOpenChange}
                onOpenDrawer={p.shell.setDrawer}
                onCloseDrawer={p.shell.closeDrawer}
                onToggleTheme={p.shell.toggleTheme}
                onClearSelection={() => p.shell.setSelectedClipId(null)}
                onAddOverlay={() => p.controller.addTrack("overlay")}
                onAddCaption={() => p.controller.addTrack("caption")}
                onAddBookmark={() => p.controller.addBookmark()}
                onCopyProject={p.onCopyProject}
                onDownloadProject={p.onDownloadProject}
                onOpenDiff={() => setDiffOpen(true)}
              />
              <main className="studio__shell" id="studio-workspace">
                <StudioWorkspaceGrid
                  editor={p.editor}
                  store={p.store}
                  bridge={p.bridge}
                  controller={p.controller}
                  actions={p.actions}
                  snapEnabled={p.shell.snapEnabled}
                  track={loc?.track ?? null}
                  item={loc?.item ?? null}
                  selectedClipId={p.shell.selectedClipId}
                  selectedMediaId={p.shell.selectedMediaId}
                  activeBinTab={p.shell.activeBinTab}
                  aspectId={p.shell.aspectId}
                  previewQuality={p.shell.previewQuality}
                  stageSize={stageSize}
                  inspectorTab={p.shell.inspectorTab}
                  drawer={p.shell.drawer}
                  timelineSize={p.shell.timelineSize}
                  zoomPxPerSec={p.shell.zoomPxPerSec}
                  shortcutsOn={p.shell.shortcutsOn}
                  theme={p.shell.theme}
                  {...optionalLocaleProp(p.locale)}
                  {...optionalUploadProp(p.onUploadToCloud)}
                  canExtractAudio={canExtractAudioFromClip(timeline, p.shell.selectedClipId)}
                  onSelectClip={p.shell.setSelectedClipId}
                  onSelectMedia={p.shell.setSelectedMediaId}
                  onImportFiles={p.onImportFiles}
                  onTabChange={p.shell.setActiveBinTab}
                  onInspectorTabChange={p.shell.setInspectorTab}
                  onAspectChange={p.shell.setAspectId}
                  onPreviewQualityChange={p.shell.setPreviewQuality}
                  onZoomChange={p.shell.setZoomPxPerSec}
                  onTimelineSizeChange={p.shell.setTimelineSize}
                  onCloseDrawer={p.shell.closeDrawer}
                  onAnnounce={p.shell.announce}
                  inspector={inspector}
                />
                <StudioChrome dragging={p.drop.dragging} announcement={p.shell.announcement} />
              </main>
            </div>
          </div>
          <StudioModalBar
            projectTitle={p.editor.project.title}
            projectId={p.editor.project.id}
            {...(p.billing.onNavigateBilling !== undefined
              ? { onNavigateBilling: p.billing.onNavigateBilling }
              : {})}
            onAnnounce={p.shell.announce}
          />
          <CapabilityWarnings warnings={p.warnings} onDismiss={p.onDismissWarnings} />
          {diffOpen ? (
            <Suspense fallback={null}>
              <LazyDiffDrawer
                model={timeline}
                currentRev={p.editor.timelineRev}
                onCommit={(plan, approval) => p.store.commitDiffPlanAction(plan, approval)}
                onSeekFlicks={(f) => p.bridge.seekToFlicks(f)}
                onClose={() => setDiffOpen(false)}
              />
            </Suspense>
          ) : null}
        </div>
      </div>
    </StudioLocaleProvider>
  );
}
