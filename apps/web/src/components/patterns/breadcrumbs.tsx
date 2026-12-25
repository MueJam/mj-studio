import { ChevronRight } from "lucide-react";
import { cx } from "../../lib/cx";

export interface BreadcrumbItem {
  readonly label: string;
  readonly href?: string;
}

export interface BreadcrumbsProps {
  readonly label: string;
  readonly items: readonly BreadcrumbItem[];
  readonly className?: string;
}

function BreadcrumbEntry({
  item,
  index,
  isLast,
}: {
  readonly item: BreadcrumbItem;
  readonly index: number;
  readonly isLast: boolean;
}) {
  const showLink = !isLast && item.href !== undefined;
  return (
    <li className="flex min-w-0 items-center gap-1">
      {index > 0 ? (
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-ink-muted rtl:-scale-x-100"
        />
      ) : null}
      {showLink ? (
        <a
          href={item.href}
          className="inline-flex min-h-11 items-center truncate px-1 text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {item.label}
        </a>
      ) : (
        <span
          aria-current={isLast ? "page" : undefined}
          className={cx("truncate", isLast ? "font-semibold text-ink" : "text-ink-muted")}
        >
          {item.label}
        </span>
      )}
    </li>
  );
}

export function Breadcrumbs({ label, items, className }: BreadcrumbsProps) {
  if (items.length === 0) return null;
  return (
    <nav aria-label={label} data-testid="breadcrumbs" className={cx("min-w-0", className)}>
      <ol className="flex flex-wrap items-center gap-1 text-small">
        {items.map((item, index) => (
          <BreadcrumbEntry
            key={`${item.label}-${index}`}
            item={item}
            index={index}
            isLast={index === items.length - 1}
          />
        ))}
      </ol>
    </nav>
  );
}
