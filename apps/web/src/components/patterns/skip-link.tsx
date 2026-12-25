import { cx } from "../../lib/cx";

export interface SkipLinkProps {
  readonly href?: string;
  readonly label: string;
  readonly className?: string;
}

export function SkipLink({ href = "#workspace-main", label, className }: SkipLinkProps) {
  return (
    <a
      href={href}
      data-testid="skip-link"
      className={cx(
        "sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:border-2 focus:border-border focus:bg-iris focus:px-4 focus:text-small focus:font-semibold focus:text-on-iris focus:outline-2 focus:outline-offset-2 focus:outline-focus",
        className,
      )}
    >
      {label}
    </a>
  );
}
