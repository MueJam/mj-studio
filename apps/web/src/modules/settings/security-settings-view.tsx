"use client";

import { LogOut } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import { Notice } from "../../components/ui/notice";
import { Skeleton } from "../../components/ui/skeleton";
import type { Locale } from "../../lib/locale";
import { performWorkspaceLogout } from "../account/shell/logout-action";
import { MfaEnrollmentPanel } from "./mfa-enrollment-panel";
import { PasswordChangeForm } from "./password-change-form";
import { fetchCurrentUser } from "./settings-api";
import { getSettingsCopy } from "./settings-copy";

export function SecuritySettingsView({ locale }: { readonly locale: Locale }) {
  const copy = getSettingsCopy(locale);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  useEffect(() => {
    void retryTick;
    let active = true;
    setLoading(true);
    setLoadError(false);
    void fetchCurrentUser().then((user) => {
      if (!active) return;
      if (user === null) setLoadError(true);
      else setMfaEnabled(user.mfaEnabled);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [retryTick]);

  async function handleSignOut(): Promise<void> {
    if (logoutBusy) return;
    setLogoutBusy(true);
    setLogoutError(null);
    const res = await performWorkspaceLogout(locale);
    if (!res.ok) {
      setLogoutBusy(false);
      setLogoutError(copy.signOutError);
    }
  }

  if (loading) return <Skeleton className="h-56 w-full" />;
  if (loadError) {
    return (
      <section className="flex flex-col gap-3" data-testid="security-settings-error">
        <Notice tone="error">{copy.loadError}</Notice>
        <div>
          <Button type="button" variant="secondary" onClick={() => setRetryTick((n) => n + 1)}>
            {copy.retry}
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-5" data-testid="security-settings-view">
      <header className="flex flex-col gap-1">
        <h1 className="text-h1 font-bold text-ink">{copy.securityTitle}</h1>
        <p className="text-body text-ink-muted">{copy.securitySubtitle}</p>
      </header>
      <PasswordChangeForm copy={copy} />
      <MfaEnrollmentPanel initialEnabled={mfaEnabled} copy={copy} />
      <div className="flex flex-col gap-3 border-2 border-border bg-paper-raised p-4">
        <h2 className="text-h3 font-semibold text-ink">{copy.sessionsTitle}</h2>
        <p className="text-small text-ink-muted">{copy.currentSessionNote}</p>
        <Notice tone="info">{copy.sessionsRevokeUnavailable}</Notice>
        {logoutError !== null ? <Notice tone="error">{logoutError}</Notice> : null}
        <div>
          <Button
            type="button"
            variant="danger"
            disabled={logoutBusy}
            data-testid="settings-sign-out"
            onClick={() => void handleSignOut()}
          >
            <span className="inline-flex items-center gap-2">
              <LogOut aria-hidden="true" className="size-4" />
              <span>{logoutBusy ? copy.signOutBusy : copy.signOutBtn}</span>
            </span>
          </Button>
        </div>
      </div>
    </section>
  );
}
