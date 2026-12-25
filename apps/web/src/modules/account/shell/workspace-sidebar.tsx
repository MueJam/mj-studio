"use client";

import { Clapperboard } from "lucide-react";
import { BrandLockup } from "../../../components/brand";
import { cx } from "../../../lib/cx";
import { getDictionary, type Locale } from "../../../lib/i18n";
import type { ShellCopy } from "./shell-copy";
import { isNavItemActive, type ResolvedWorkspaceNavItem } from "./workspace-nav";
import { WorkspaceNavIcon } from "./workspace-nav-icon";

export interface WorkspaceSidebarProps {
  readonly locale: Locale;
  readonly pathname: string;
  readonly navItems: readonly ResolvedWorkspaceNavItem[];
  readonly shellCopy: ShellCopy;
}

export function WorkspaceSidebar({ locale, pathname, navItems, shellCopy }: WorkspaceSidebarProps) {
  const dict = getDictionary(locale);
  return (
    <aside className="hidden w-64 shrink-0 flex-col border-e-2 border-border bg-paper-raised lg:flex">
      <div className="border-b-2 border-border px-4 py-3">
        <a
          href={`/${locale}/projects`}
          aria-label={dict.common.brand}
          className="mj-focus-ring inline-flex min-h-11 items-center"
        >
          <BrandLockup variant="color" size="sm" />
        </a>
      </div>

      <nav aria-label={shellCopy.sidebarNavLabel} className="flex flex-1 flex-col gap-1 px-3 py-4">
        {navItems.map((item) => {
          const active = isNavItemActive(pathname, item.href);
          return (
            <a
              key={item.id}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "mj-focus-ring flex min-h-11 items-center gap-2.5 border-s-4 px-3 text-small font-semibold transition-colors duration-150 motion-reduce:transition-none",
                active
                  ? "border-iris bg-iris-soft text-iris"
                  : "border-transparent text-ink hover:bg-paper-deep",
              )}
            >
              <WorkspaceNavIcon id={item.id} />
              <span className="truncate">{item.label}</span>
            </a>
          );
        })}
      </nav>

      <div className="border-t-2 border-border p-3">
        <a
          href={`/${locale}/studio`}
          data-testid="sidebar-open-studio"
          className="mj-focus-ring inline-flex min-h-11 w-full items-center justify-center gap-2 border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris transition-colors duration-150 hover:bg-iris-pressed motion-reduce:transition-none"
        >
          <Clapperboard aria-hidden="true" className="size-4 shrink-0" />
          <span>{dict.common.openStudio}</span>
        </a>
      </div>
    </aside>
  );
}
