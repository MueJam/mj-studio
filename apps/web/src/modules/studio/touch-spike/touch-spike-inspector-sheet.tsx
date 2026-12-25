"use client";

import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { Badge, Button, Sheet } from "../../../components/ui";
import { resolveClipLabel, type StudioCopy } from "../runtime-bridge/studio-copy";
import { formatSpikeTimecode, type SpikeClip } from "./touch-spike-model";

export interface TouchSpikeInspectorSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly copy: StudioCopy;
  readonly clip: SpikeClip;
  readonly webgpuAvailable: boolean;
  readonly webcodecsAvailable: boolean;
  readonly sabAvailable: boolean;
  readonly crossOriginIsolated: boolean;
  readonly onReset: () => void;
}

export function TouchSpikeInspectorSheet({
  open,
  onOpenChange,
  copy,
  clip,
  webgpuAvailable,
  webcodecsAvailable,
  sabAvailable,
  crossOriginIsolated,
  onReset,
}: TouchSpikeInspectorSheetProps) {
  const clipLabel = resolveClipLabel(copy, clip.id, clip.label);
  const statusItems = [
    { name: "WebGPU", ok: webgpuAvailable },
    { name: "WebCodecs", ok: webcodecsAvailable },
    { name: "SharedArrayBuffer", ok: sabAvailable },
  ] as const;

  return (
    <Sheet
      side="bottom"
      open={open}
      onOpenChange={onOpenChange}
      title={copy.inspectorTitle}
      description={clipLabel}
      closeLabel={copy.inspectorClose}
      trigger={<span data-testid="spike-inspector-trigger">{copy.inspectorOpen}</span>}
      footer={
        <Button type="button" variant="secondary" onClick={onReset} data-testid="spike-reset">
          {copy.resetSpike}
        </Button>
      }
    >
      <div className="flex flex-col gap-4 pb-2">
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-ink-muted">{copy.selectedClipLabel}</dt>
            <dd className="font-semibold text-ink">{clipLabel}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">{copy.clipDurationLabel}</dt>
            <dd className="font-mono font-semibold text-ink" data-testid="sheet-clip-duration">
              {formatSpikeTimecode(clip.durationFlicks)}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">{copy.clipStartLabel}</dt>
            <dd className="font-mono text-ink">{formatSpikeTimecode(clip.startFlicks)}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">{copy.clipEndLabel}</dt>
            <dd className="font-mono text-ink">
              {((clip.startFlicks + clip.durationFlicks) / FLICKS_PER_SECOND).toFixed(2)}s
            </dd>
          </div>
        </dl>
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold text-ink-muted ltr:uppercase ltr:tracking-wide">
            {copy.capStatusLabel}
          </p>
          <ul className="flex flex-wrap gap-2">
            {statusItems.map((item) => (
              <li key={item.name}>
                <Badge tone={item.ok ? "success" : "warning"}>
                  {item.name}: {item.ok ? copy.capSupported : copy.capUnavailable}
                </Badge>
              </li>
            ))}
            <li>
              <Badge tone={crossOriginIsolated ? "success" : "warning"}>
                {crossOriginIsolated ? copy.capIsolationActive : copy.capIsolationInactive}
              </Badge>
            </li>
          </ul>
        </div>
      </div>
    </Sheet>
  );
}
