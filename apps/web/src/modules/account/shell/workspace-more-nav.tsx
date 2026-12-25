import { cx } from "../../../lib/cx";
import { isNavItemActive, type ResolvedWorkspaceNavItem } from "./workspace-nav";
import { WorkspaceNavIcon } from "./workspace-nav-icon";

export function WorkspaceMoreNav({
  items,
  pathname,
  ariaLabel,
  onNavigate,
}: {
  readonly items: readonly ResolvedWorkspaceNavItem[];
  readonly pathname: string;
  readonly ariaLabel: string;
  readonly onNavigate: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <nav aria-label={ariaLabel} className="flex flex-col gap-1 border-b border-border-subtle pb-3">
      {items.map((item) => {
        const active = isNavItemActive(pathname, item.href);
        return (
          <a
            key={item.id}
            href={item.href}
            aria-current={active ? "page" : undefined}
            onClick={onNavigate}
            className={cx(
              "mj-focus-ring flex min-h-11 items-center gap-2.5 px-3 text-small font-semibold",
              active ? "bg-iris-soft text-iris" : "text-ink hover:bg-paper-deep",
            )}
          >
            <WorkspaceNavIcon id={item.id} />
            <span>{item.label}</span>
          </a>
        );
      })}
    </nav>
  );
}
