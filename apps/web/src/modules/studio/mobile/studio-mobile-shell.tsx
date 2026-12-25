"use client";

import { memo, useRef } from "react";
import type { Locale } from "../../../lib/locale";
import { resolveStageDims } from "../chrome/studio-shell-utils";
import { StudioCapabilityFallback } from "../route/studio-capability-fallback";
import { useStudioBridge } from "../runtime-bridge/studio-bridge-provider";
import { MobileClipActionStrip } from "./mobile-clip-action-strip";
import { MobileSheetsHost } from "./mobile-sheets-host";
import { MobileStageView } from "./mobile-stage-view";
import { MobileStudioHeader } from "./mobile-studio-header";
import { MobileThumbDock } from "./mobile-thumb-dock";
import { MobileTouchTimeline } from "./mobile-touch-timeline";
import { type MobileBridgeSnapshot, useMobileStudioSession } from "./use-mobile-studio-session";

export interface StudioMobileShellProps {
  readonly locale: Locale;
  readonly onReloadCloud: () => void;
}

interface InnerProps extends StudioMobileShellProps, MobileBridgeSnapshot {}

const MobileStudioWorkspace = memo(function MobileStudioWorkspace(p: InnerProps) {
  const s = useMobileStudioSession(p.locale, p);
  const renderCountRef = useRef(0);
  renderCountRef.current += 1;
  const dims = resolveStageDims(s.aspectId, s.previewQuality);
  const hasCapWarning = (p.capabilityDecision?.blockingReasons.length ?? 0) > 0;
  const hasSel = s.selectedClipId !== null;

  return (
    <div
      data-surface="studio"
      data-theme={s.theme}
      data-testid="studio-mobile-shell"
      data-coarse-pointer={s.coarsePointer ? "true" : "false"}
      data-render-count={String(renderCountRef.current)}
      className="flex min-h-dvh w-full flex-col overflow-x-clip bg-paper text-ink"
    >
      <MobileStudioHeader
        locale={p.locale}
        copy={s.copy}
        title={s.editor.project.title}
        source={p.source}
        saveState={s.sync.saveState}
        revision={s.sync.revision}
        theme={s.theme}
        onToggleTheme={s.toggleTheme}
        onSaveCloud={() => void s.sync.saveNow(s.store)}
        onReloadCloud={p.onReloadCloud}
      />
      {hasCapWarning ? (
        <div className="px-3 pt-2">
          <StudioCapabilityFallback
            locale={p.locale}
            decision={p.capabilityDecision}
            crossOriginIsolated={p.crossOriginIsolated}
            variant="banner"
          />
        </div>
      ) : null}
      <main className="flex flex-1 flex-col">
        <MobileStageView
          copy={s.copy}
          aspectId={s.aspectId}
          stageWidthPx={dims.widthPx}
          stageHeightPx={dims.heightPx}
          bridge={s.bridge}
          model={s.editor.project.timeline}
          binItems={s.editor.project.binItems}
          selectedTrack={s.selectedTrack}
          selectedItem={s.selectedItem}
          onCommitTransform={(id, next) => void s.store.setClipTransformValuesAction(id, next)}
          onAnnounce={s.announce}
        />
        <MobileTouchTimeline
          copy={s.copy}
          bridge={s.bridge}
          model={s.editor.project.timeline}
          controller={s.controller}
          selectedClipId={s.selectedClipId}
          theme={s.theme}
          onSelectClip={s.setSelectedClipId}
          onGestureActiveChange={s.setGestureActive}
        />
      </main>
      <MobileClipActionStrip
        copy={s.copy}
        hasSelection={hasSel}
        canExtractAudio={s.canExtractAudio}
        onCopy={s.controller.copy}
        onPaste={s.controller.paste}
        onDuplicate={s.controller.duplicate}
        onDelete={s.controller.remove}
        onExtractAudio={s.controller.extractAudio}
      />
      <MobileThumbDock
        copy={s.copy}
        bridge={s.bridge}
        canUndo={s.editor.canUndo}
        canRedo={s.editor.canRedo}
        hasSelection={hasSel}
        onStepSec={s.stepSec}
        onSplit={s.controller.split}
        onUndo={s.controller.undo}
        onRedo={s.controller.redo}
        onOpenSheet={s.openSheet}
      />
      <MobileSheetsHost session={s} />
      <output aria-live="polite" className="sr-only">
        {s.announcement}
      </output>
    </div>
  );
});

export function StudioMobileShell({ locale, onReloadCloud }: StudioMobileShellProps) {
  const b = useStudioBridge();
  return (
    <MobileStudioWorkspace
      locale={locale}
      onReloadCloud={onReloadCloud}
      project={b.project}
      source={b.source}
      cloudRevision={b.cloudRevision}
      rawBlocksJson={b.rawBlocksJson}
      clipMediaRefs={b.clipMediaRefs}
      crossOriginIsolated={b.crossOriginIsolated}
      capabilityDecision={b.capabilityDecision}
    />
  );
}
