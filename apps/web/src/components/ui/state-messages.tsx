import { CircleAlert, Inbox, WifiOff } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "../../lib/cx";
import { TONE_CLASSES, type Tone } from "./styles";

interface StateMessageProps {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly body?: ReactNode;
  readonly action?: ReactNode;
  readonly icon?: ReactNode;
  readonly className?: string;
}

interface StateMessageBaseProps extends StateMessageProps {
  readonly tone: Tone;
  readonly defaultIcon: ReactNode;
  readonly role?: "status" | "alert";
}

function StateMessageBase({
  tone,
  title,
  description,
  body,
  action,
  icon,
  defaultIcon,
  role = "status",
  className,
}: StateMessageBaseProps) {
  return (
    <div
      role={role}
      className={cx(
        "flex flex-col items-start gap-3 border-2 p-5 text-start",
        TONE_CLASSES[tone],
        className,
      )}
    >
      <span aria-hidden="true" className="inline-flex size-6 items-center justify-center">
        {icon ?? defaultIcon}
      </span>
      <div className="flex flex-col gap-1">
        <h2 className="text-h3 font-semibold">{title}</h2>
        {(description ?? body) ? (
          <p className="max-w-prose text-body">{description ?? body}</p>
        ) : null}
      </div>
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}

export function EmptyState(props: StateMessageProps) {
  return (
    <StateMessageBase
      {...props}
      tone="info"
      defaultIcon={<Inbox className="size-6" />}
      role="status"
    />
  );
}

export function ErrorState(props: StateMessageProps) {
  return (
    <StateMessageBase
      {...props}
      tone="error"
      defaultIcon={<CircleAlert className="size-6" />}
      role="alert"
    />
  );
}

export function OfflineState(props: StateMessageProps) {
  return (
    <StateMessageBase
      {...props}
      tone="offline"
      defaultIcon={<WifiOff className="size-6" />}
      role="status"
    />
  );
}
