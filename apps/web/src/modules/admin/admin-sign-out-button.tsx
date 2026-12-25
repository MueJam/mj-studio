"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/ui/button";
import type { Locale } from "../../lib/locale";
import { performWorkspaceLogout } from "../account/shell/logout-action";
import type { AdminCopy } from "./admin-copy";

export function AdminSignOutButton({
  locale,
  copy,
}: {
  readonly locale: Locale;
  readonly copy: AdminCopy;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSignOut(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await performWorkspaceLogout(locale);
    if (!res.ok) {
      setBusy(false);
      setError(copy.signOutError);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {error !== null ? (
        <span role="alert" className="text-label font-semibold text-status-error-fg">
          {error}
        </span>
      ) : null}
      <Button
        type="button"
        variant="secondary"
        disabled={busy}
        data-testid="admin-sign-out"
        onClick={() => void handleSignOut()}
      >
        <LogOut aria-hidden="true" className="size-4 shrink-0" />
        <span>{busy ? copy.signOutBusy : copy.signOutLabel}</span>
      </Button>
    </div>
  );
}
