"use client";

import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { SkipLink } from "../../../components/patterns/skip-link";
import { getDictionary, type Locale } from "../../../lib/i18n";
import { CommandPalette } from "./command-palette";
import type { WorkspaceViewer } from "./session-guard";
import { getShellCopy } from "./shell-copy";
import { WorkspaceBottomNav } from "./workspace-bottom-nav";
import type { ResolvedWorkspaceNavItem } from "./workspace-nav";
import { WorkspaceSidebar } from "./workspace-sidebar";
import { WorkspaceTopbar } from "./workspace-topbar";

export interface WorkspaceShellProps {
  readonly locale: Locale;
  readonly viewer: WorkspaceViewer;
  readonly navItems: readonly ResolvedWorkspaceNavItem[];
  readonly children: ReactNode;
}

export function WorkspaceShell({ locale, viewer, navItems, children }: WorkspaceShellProps) {
  const pathname = usePathname() ?? `/${locale}/projects`;
  const dict = getDictionary(locale);
  const shellCopy = getShellCopy(locale);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.isComposing) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="flex min-h-dvh bg-paper text-ink" data-testid="workspace-shell">
      <SkipLink label={dict.common.skipToContent} />
      <WorkspaceSidebar
        locale={locale}
        pathname={pathname}
        navItems={navItems}
        shellCopy={shellCopy}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <WorkspaceTopbar
          locale={locale}
          pathname={pathname}
          viewer={viewer}
          shellCopy={shellCopy}
          onOpenPalette={() => setPaletteOpen(true)}
        />
        <main
          id="workspace-main"
          data-surface="app"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 pb-20 lg:px-6 lg:pb-8"
        >
          {children}
        </main>
      </div>
      <WorkspaceBottomNav
        locale={locale}
        pathname={pathname}
        viewer={viewer}
        navItems={navItems}
        shellCopy={shellCopy}
      />
      <CommandPalette
        open={paletteOpen}
        locale={locale}
        pathname={pathname}
        navItems={navItems}
        shellCopy={shellCopy}
        onOpenChange={setPaletteOpen}
      />
    </div>
  );
}
