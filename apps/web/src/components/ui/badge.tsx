import type { ReactNode } from "react";
import { cx } from "../../lib/cx";
import { TONE_CLASSES, type Tone } from "./styles";

export interface BadgeProps {
  readonly tone?: Tone;
  readonly children: ReactNode;
  readonly className?: string;
}

export function Badge({ tone = "info", children, className }: BadgeProps) {
  return (
    <span
      className={cx(
        "inline-flex min-h-7 items-center border-2 px-2.5 py-0.5 text-label font-semibold uppercase tracking-wide",
        TONE_CLASSES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
