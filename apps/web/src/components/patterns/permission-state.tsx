import { ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "../../lib/cx";
import { TONE_CLASSES } from "../ui/styles";

export interface PermissionStateProps {
  readonly title: ReactNode;
  readonly description: ReactNode;
  readonly action?: ReactNode;
  readonly headingLevel?: "h1" | "h2" | "h3";
  readonly className?: string;
}

export function PermissionState({
  title,
  description,
  action,
  headingLevel = "h1",
  className,
}: PermissionStateProps) {
  const Heading = headingLevel;
  return (
    <section
      role="alert"
      data-testid="permission-state"
      className={cx(
        "flex flex-col items-start gap-3 border-2 p-6 text-start",
        TONE_CLASSES.warning,
        className,
      )}
    >
      <ShieldAlert aria-hidden="true" className="size-6 shrink-0" />
      <div className="flex flex-col gap-1">
        <Heading className="text-h2 font-bold">{title}</Heading>
        <p className="max-w-prose text-body">{description}</p>
      </div>
      {action ? <div className="pt-1">{action}</div> : null}
    </section>
  );
}
