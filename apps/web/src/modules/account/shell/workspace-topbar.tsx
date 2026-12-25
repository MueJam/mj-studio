"use client";

import { Search } from "lucide-react";
import { Breadcrumbs } from "../../../components/patterns/breadcrumbs";
import { Button } from "../../../components/ui/button";
import { getDictionary, type Locale } from "../../../lib/i18n";
import { AccountMenu } from "./account-menu";
import type { WorkspaceViewer } from "./session-guard";
import type { ShellCopy } from "./shell-copy";
import { WorkspaceLocaleSwitcher } from "./workspace-locale-switcher";
import { resolveBreadcrumbs } from "./workspace-nav";

export interface WorkspaceTopbarProps {
  readonly locale: Locale;
  readonly pathname: string;
  readonly viewer: WorkspaceViewer;
  readonly shellCopy: ShellCopy;
  readonly onOpenPalette: () => void;
}

export function WorkspaceTopbar({
  locale,
  pathname,
  viewer,
  shellCopy,
  onOpenPalette,
}: WorkspaceTopbarProps) {
  const dict = getDictionary(locale);
  const crumbs = resolveBreadcrumbs(pathname, locale, shellCopy);

  return (
    <header className="border-b-2 border-border bg-paper-raised">
      <div className="flex min-h-14 items-center justify-between gap-3 px-4 py-2 lg:px-6">
        <Breadcrumbs label={shellCopy.breadcrumbsLabel} items={crumbs} className="min-w-0 flex-1" />

        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            data-testid="command-palette-trigger"
            aria-label={`${shellCopy.commandPaletteTrigger} ${shellCopy.commandPaletteShort}`}
            aria-keyshortcuts="Control+K Meta+K"
            onClick={onOpenPalette}
            className="px-3"
          >
            <span className="inline-flex items-center gap-2">
              <Search aria-hidden="true" className="size-4 shrink-0" />
              <span className="hidden sm:inline">{shellCopy.commandPaletteTrigger}</span>
              <kbd className="hidden font-mono text-label text-ink-muted md:inline">
                {shellCopy.commandPaletteShort}
              </kbd>
            </span>
          </Button>

          <div className="hidden items-center gap-2 lg:flex">
            <WorkspaceLocaleSwitcher
              locale={locale}
              label={dict.common.switchLocaleLabel}
              shortLabel={dict.common.switchLocaleShort}
            />
            <AccountMenu locale={locale} viewer={viewer} shellCopy={shellCopy} />
          </div>
        </div>
      </div>
    </header>
  );
}
