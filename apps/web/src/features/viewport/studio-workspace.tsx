import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { Badge, Button, KeyboardIcon, LiveRegion, SkipLink, ThemeIcon } from "@muejam/ui";
import { useEffect, useMemo, useRef } from "react";
import { TimelinePanel } from "../timeline/timeline-panel";
import {
  createLocalSabPlaybackBridge,
  DEFAULT_BIN_ITEMS,
  DEFAULT_TIMELINE_MODEL,
} from "./default-bridge";
import { InspectorPanel } from "./inspector-panel";
import { MediaBinPanel } from "./media-bin-panel";
import type { StudioWorkspaceProps } from "./types";
import { useStudioShell } from "./use-studio-shell";
import { useStudioShortcuts } from "./use-studio-shortcuts";
import { ViewportPanel } from "./viewport-panel";

/**
 * Thin 4-zone OKLCH Studio Workspace (`<= 145` LOC).
 * Exposes `data-render-count` directly on its root element so browser E2E proves
 * `0` React re-renders/s during 60 fps SAB `Atomics` playback even in production builds.
 */
export function StudioWorkspace({
  projectTitle = "Untitled Project",
  model = DEFAULT_TIMELINE_MODEL,
  binItems = DEFAULT_BIN_ITEMS,
  bridge: externalBridge,
  onNavigateBilling,
}: StudioWorkspaceProps) {
  const ownBridge = useMemo(
    () =>
      externalBridge !== undefined ? null : createLocalSabPlaybackBridge(model.durationFlicks),
    [externalBridge, model.durationFlicks],
  );
  const bridge = externalBridge ?? ownBridge;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const renderCountRef = useRef(0);
  renderCountRef.current += 1;

  useEffect(() => {
    if (rootRef.current !== null) {
      rootRef.current.dataset.renderCount = String(renderCountRef.current);
    }
  });

  useEffect(() => {
    return () => {
      ownBridge?.dispose();
    };
  }, [ownBridge]);

  const shell = useStudioShell(binItems[0]?.id ?? null);
  useStudioShortcuts({
    enabled: shell.shortcutsOn,
    bridge,
    stepFlicks: FLICKS_PER_SECOND,
    durationFlicks: model.durationFlicks,
    onAnnounce: shell.announce,
  });

  if (bridge === null) return null;
  const selectedItem = binItems.find((item) => item.id === shell.selectedClipId) ?? null;

  return (
    <div
      ref={rootRef}
      id="studio-workspace"
      className="mj-studio-shell"
      data-theme={shell.theme}
      data-testid="studio-workspace"
      data-render-count="1"
    >
      <SkipLink href="#timeline-canvas" label="Skip to timeline" />
      <header className="mj-studio-bar">
        <div className="mj-studio-brand">
          <h1 className="mj-studio-title">Muejam Studio</h1>
          <Badge>{projectTitle}</Badge>
        </div>
        <span className="mj-studio-bar-spacer" />
        <Button
          aria-pressed={shell.shortcutsOn}
          aria-label="Toggle keyboard shortcuts"
          onClick={shell.toggleShortcuts}
        >
          <KeyboardIcon />
          {shell.shortcutsOn ? "Keys On" : "Keys Off"}
        </Button>
        <Button
          iconOnly
          aria-label={shell.theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          data-testid="theme-toggle"
          onClick={shell.toggleTheme}
        >
          <ThemeIcon />
        </Button>
        {onNavigateBilling !== undefined ? (
          <Button data-testid="go-billing" onClick={onNavigateBilling}>
            Account & Billing
          </Button>
        ) : null}
      </header>
      <MediaBinPanel
        activeTab={shell.activeBinTab}
        items={binItems}
        selectedClipId={shell.selectedClipId}
        fpsNum={model.fpsNum}
        fpsDen={model.fpsDen}
        onTabChange={shell.setActiveBinTab}
        onSelectClip={shell.setSelectedClipId}
      />
      <ViewportPanel
        aspectId={shell.aspectId}
        bridge={bridge}
        durationFlicks={model.durationFlicks}
        onAspectChange={shell.setAspectId}
        onAnnounce={shell.announce}
      />
      <InspectorPanel item={selectedItem} fpsNum={model.fpsNum} fpsDen={model.fpsDen} />
      <TimelinePanel
        model={model}
        clockReader={bridge.clockReader}
        selectedClipId={shell.selectedClipId}
        zoomPxPerSec={shell.zoomPxPerSec}
        theme={shell.theme}
        onZoomChange={shell.setZoomPxPerSec}
        onSeekFlicks={(f) => bridge.seekToFlicks(f)}
      />
      <LiveRegion message={shell.announcement} />
    </div>
  );
}
