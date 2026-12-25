import { CircleAlert, CircleCheck, Info, TriangleAlert, WifiOff } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "../../lib/cx";
import { TONE_CLASSES, type Tone } from "./styles";

export interface NoticeProps {
  readonly tone?: Tone;
  readonly title?: ReactNode;
  readonly children?: ReactNode;
  readonly action?: ReactNode;
  readonly className?: string;
}

const NOTICE_ICONS = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  error: CircleAlert,
  offline: WifiOff,
} as const;

export function Notice({ tone = "info", title, children, action, className }: NoticeProps) {
  const Icon = NOTICE_ICONS[tone];
  const isUrgent = tone === "error" || tone === "warning";
  return (
    <div
      role={isUrgent ? "alert" : "status"}
      className={cx(
        "flex items-start gap-3 border-2 p-4 text-start",
        TONE_CLASSES[tone],
        className,
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 flex-1">
        {title ? <p className="text-body font-semibold">{title}</p> : null}
        {children ? <div className="text-small">{children}</div> : null}
        {action ? <div className="mt-3">{action}</div> : null}
      </div>
    </div>
  );
}
