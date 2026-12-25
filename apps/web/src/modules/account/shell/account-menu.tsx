"use client";

import { ChevronDown, User } from "lucide-react";
import { useState } from "react";
import { Menu, type MenuItem } from "../../../components/ui/menu";
import { getDictionary, type Locale } from "../../../lib/i18n";
import { performWorkspaceLogout } from "./logout-action";
import type { WorkspaceViewer } from "./session-guard";
import type { ShellCopy } from "./shell-copy";

export interface AccountMenuProps {
  readonly locale: Locale;
  readonly viewer: WorkspaceViewer;
  readonly shellCopy: ShellCopy;
}

export function AccountMenu({ locale, viewer, shellCopy }: AccountMenuProps) {
  const dict = getDictionary(locale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSignOut(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await performWorkspaceLogout(locale);
    if (!result.ok) {
      setBusy(false);
      setError(shellCopy.signOutError);
    }
  }

  const items: readonly MenuItem[] = [
    { id: "identity", label: viewer.email, disabled: true },
    {
      id: "sign-out",
      label: busy ? shellCopy.signOutBusy : dict.workspace.signOutLabel,
      disabled: busy,
      destructive: true,
      onSelect: () => {
        void handleSignOut();
      },
    },
  ];

  return (
    <div className="flex flex-col items-end gap-1">
      <Menu
        align="end"
        label={shellCopy.accountMenuLabel}
        items={items}
        trigger={
          <span className="inline-flex items-center gap-2">
            <User aria-hidden="true" className="size-4 shrink-0" />
            <span data-testid="edge-viewer" className="max-w-36 truncate">
              {viewer.displayName}
            </span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
          </span>
        }
      />
      {error !== null ? (
        <p role="status" aria-live="polite" className="text-label text-status-error-fg">
          {error}
        </p>
      ) : null}
    </div>
  );
}
