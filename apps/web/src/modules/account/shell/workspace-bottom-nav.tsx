"use client";

import { Clapperboard, LogOut, Menu as MenuIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../components/ui/button";
import { Sheet } from "../../../components/ui/dialog";
import { cx } from "../../../lib/cx";
import { getDictionary, type Locale } from "../../../lib/i18n";
import { performWorkspaceLogout } from "./logout-action";
import type { WorkspaceViewer } from "./session-guard";
import type { ShellCopy } from "./shell-copy";
import { WorkspaceLocaleSwitcher } from "./workspace-locale-switcher";
import { WorkspaceMoreNav } from "./workspace-more-nav";
import { isNavItemActive, type ResolvedWorkspaceNavItem } from "./workspace-nav";
import { WorkspaceNavIcon } from "./workspace-nav-icon";

export interface WorkspaceBottomNavProps {
  readonly locale: Locale;
  readonly pathname: string;
  readonly viewer: WorkspaceViewer;
  readonly navItems: readonly ResolvedWorkspaceNavItem[];
  readonly shellCopy: ShellCopy;
}

export function WorkspaceBottomNav({
  locale,
  pathname,
  viewer,
  navItems,
  shellCopy,
}: WorkspaceBottomNavProps) {
  const dict = getDictionary(locale);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const primary = navItems[0];

  async function handleLogout(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await performWorkspaceLogout(locale);
    if (!result.ok) {
      setBusy(false);
      setError(shellCopy.signOutError);
    }
  }

  return (
    <>
      <nav
        aria-label={shellCopy.bottomNavLabel}
        data-testid="workspace-bottom-nav"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t-2 border-border bg-paper-raised lg:hidden"
      >
        {primary ? (
          <a
            href={primary.href}
            aria-current={isNavItemActive(pathname, primary.href) ? "page" : undefined}
            className={cx(
              "mj-focus-ring flex min-h-14 flex-col items-center justify-center gap-0.5 text-label font-semibold",
              isNavItemActive(pathname, primary.href) ? "bg-iris-soft text-iris" : "text-ink",
            )}
          >
            <WorkspaceNavIcon id={primary.id} className="size-5" />
            <span>{primary.label}</span>
          </a>
        ) : null}
        <a
          href={`/${locale}/studio`}
          className="mj-focus-ring flex min-h-14 flex-col items-center justify-center gap-0.5 text-label font-semibold text-ink hover:bg-paper-deep"
        >
          <Clapperboard aria-hidden="true" className="size-5" />
          <span>{shellCopy.studioShort}</span>
        </a>
        <button
          type="button"
          data-testid="mobile-more-trigger"
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          onClick={() => setSheetOpen(true)}
          className="mj-focus-ring flex min-h-14 flex-col items-center justify-center gap-0.5 text-label font-semibold text-ink hover:bg-paper-deep"
        >
          <MenuIcon aria-hidden="true" className="size-5" />
          <span>{shellCopy.moreSheetLabel}</span>
        </button>
      </nav>
      <Sheet
        open={sheetOpen}
        side="bottom"
        title={shellCopy.moreSheetTitle}
        closeLabel={shellCopy.closeLabel}
        onOpenChange={setSheetOpen}
      >
        {sheetOpen ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-0.5 border-b border-border-subtle pb-3">
              <p className="text-body font-semibold text-ink">{viewer.displayName}</p>
              <p className="text-small text-ink-muted">{viewer.email}</p>
            </div>
            <WorkspaceMoreNav
              items={navItems.slice(1)}
              pathname={pathname}
              ariaLabel={shellCopy.sidebarNavLabel}
              onNavigate={() => setSheetOpen(false)}
            />
            <WorkspaceLocaleSwitcher
              locale={locale}
              label={dict.common.switchLocaleLabel}
              shortLabel={dict.common.switchLocaleShort}
              className="w-full justify-center"
            />
            {error !== null ? (
              <p role="status" aria-live="polite" className="text-small text-status-error-fg">
                {error}
              </p>
            ) : null}
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              onClick={() => void handleLogout()}
            >
              <span className="inline-flex items-center gap-2">
                <LogOut aria-hidden="true" className="size-4" />
                <span>{busy ? shellCopy.signOutBusy : dict.workspace.signOutLabel}</span>
              </span>
            </Button>
          </div>
        ) : null}
      </Sheet>
    </>
  );
}
