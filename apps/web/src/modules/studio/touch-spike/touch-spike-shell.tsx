"use client";

import { useState } from "react";
import { Badge, Notice } from "../../../components/ui";
import type { Locale } from "../../../lib/locale";
import { useStudioBridge } from "../runtime-bridge/studio-bridge-provider";
import { getStudioCopy } from "../runtime-bridge/studio-copy";
import { TouchSpikeInspectorSheet } from "./touch-spike-inspector-sheet";
import {
  createInitialSpikeState,
  formatSpikeTimecode,
  selectSpikeClip,
  setSpikePlayheadSec,
  trimSpikeClipEdge,
  zoomSpikeTimeline,
} from "./touch-spike-model";
import { TouchSpikeTimeline } from "./touch-spike-timeline";

export interface TouchSpikeShellProps {
  readonly locale: Locale;
}

export function TouchSpikeShell({ locale }: TouchSpikeShellProps) {
  const copy = getStudioCopy(locale);
  const bridge = useStudioBridge();
  const [state, setState] = useState(() => createInitialSpikeState());
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const selected = state.clips.find((c) => c.id === state.selectedClipId) ?? state.clips[0];
  const webgpuOk = bridge.capabilityReport?.webgpu.supported === true;
  const webcodecsOk = bridge.capabilityReport?.mediaGlobals.hasVideoFrame === true;
  const blocking = bridge.capabilityDecision?.blockingReasons ?? [];

  return (
    <div
      className="flex min-h-dvh flex-col bg-paper text-ink"
      data-render-count={String(bridge.renderCountRef.current)}
    >
      <header className="border-b border-border-subtle bg-paper-raised">
        <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-base font-bold text-ink">{bridge.project.title}</span>
            <span data-testid="studio-source-badge">
              <Badge tone="info">
                {copy.sourceLabel}: {bridge.source}
              </Badge>
            </span>
          </div>
          <nav aria-label={copy.navLabel} className="flex items-center gap-2">
            <a
              data-testid="go-site"
              className="inline-flex min-h-11 items-center rounded-sm px-3 text-sm font-semibold text-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-focus"
              href={`/${locale}`}
            >
              {copy.backToSite}
            </a>
          </nav>
        </div>
      </header>

      <main
        data-surface="studio"
        data-document="studio"
        className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 px-4 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
      >
        {blocking.length > 0 ? (
          <div data-testid="capability-banner">
            <Notice tone="warning">
              <div className="flex flex-col gap-1">
                <strong className="font-semibold">{copy.capBannerTitle}</strong>
                <p className="text-sm">{copy.capBannerBody}</p>
                <ul className="flex flex-wrap gap-1 pt-1">
                  {blocking.map((code) => (
                    <li key={code}>
                      <Badge tone="warning">{code}</Badge>
                    </li>
                  ))}
                </ul>
              </div>
            </Notice>
          </div>
        ) : null}

        <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-night-raised p-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-xl font-bold text-ink">{copy.spikeHeading}</h1>
            <p className="text-sm text-ink-muted">{copy.spikeLead}</p>
          </div>
          <div className="flex items-center gap-3 font-mono text-sm">
            <span className="text-ink-muted">{copy.clipDurationLabel}:</span>
            <output data-testid="spike-clip-duration">
              {selected !== undefined ? formatSpikeTimecode(selected.durationFlicks) : "00:00:00"}
            </output>
          </div>
        </section>

        <TouchSpikeTimeline
          copy={copy}
          state={state}
          onSelectClip={(id) => setState((prev) => selectSpikeClip(prev, id))}
          onScrubSec={(sec) => setState((prev) => setSpikePlayheadSec(prev, sec))}
          onTrimEdge={(edge, delta) =>
            setState((prev) => trimSpikeClipEdge(prev, prev.selectedClipId, edge, delta))
          }
          onZoom={(factor) => setState((prev) => zoomSpikeTimeline(prev, factor))}
        />

        {selected !== undefined ? (
          <div className="flex justify-end">
            <TouchSpikeInspectorSheet
              open={inspectorOpen}
              onOpenChange={setInspectorOpen}
              copy={copy}
              clip={selected}
              webgpuAvailable={webgpuOk}
              webcodecsAvailable={webcodecsOk}
              sabAvailable={bridge.hasSharedArrayBuffer}
              crossOriginIsolated={bridge.crossOriginIsolated}
              onReset={() => setState(createInitialSpikeState())}
            />
          </div>
        ) : null}
      </main>
    </div>
  );
}
