"use client";

import { type ReactNode, useId } from "react";
import { cx } from "../../lib/cx";

export interface ProgressProps {
  readonly label: ReactNode;
  readonly value?: number | null;
  readonly max?: number;
  readonly valueLabel?: ReactNode;
  readonly className?: string;
}

function resolveProgress(
  value: number | null,
  max: number,
): {
  readonly clamped: number | undefined;
  readonly percent: number | null;
  readonly safeMax: number;
} {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 100;
  if (value === null || !Number.isFinite(value)) {
    return { clamped: undefined, percent: null, safeMax };
  }
  const clamped = Math.min(Math.max(value, 0), safeMax);
  return { clamped, percent: Math.round((clamped / safeMax) * 100), safeMax };
}

export function Progress({ label, value = null, max = 100, valueLabel, className }: ProgressProps) {
  const labelId = useId();
  const { clamped, percent, safeMax } = resolveProgress(value, max);
  const display = valueLabel ?? (percent !== null ? `${percent}%` : null);
  const valueText =
    typeof valueLabel === "string" ? valueLabel : percent !== null ? `${percent}%` : undefined;
  return (
    <div className={cx("flex w-full flex-col gap-1.5", className)}>
      <div className="flex items-center justify-between gap-2 text-small text-ink">
        <span id={labelId} className="font-semibold">
          {label}
        </span>
        {display !== null ? <span className="font-mono">{display}</span> : null}
      </div>
      <progress
        className="mj-progress h-2.5 w-full overflow-hidden border-2 border-border bg-paper-deep"
        value={clamped}
        max={safeMax}
        aria-labelledby={labelId}
        aria-valuetext={valueText}
      />
    </div>
  );
}
