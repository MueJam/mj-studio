"use client";

import { useState } from "react";
import { getAnalyticsClient } from "../../lib/analytics";
import type { Locale } from "../../lib/locale";
import { Button } from "../ui/button";
import { getConsentCopy } from "./consent-copy";
import { ConsentPreferencesDialog } from "./consent-preferences-dialog";
import { useAnalyticsConsent } from "./use-analytics-consent";

export interface ConsentBannerProps {
  readonly locale: Locale;
  readonly placement?: "bottom" | "top-corner";
}

export function ConsentBanner({ locale, placement = "bottom" }: ConsentBannerProps) {
  const copy = getConsentCopy(locale);
  const snapshot = useAnalyticsConsent();
  const [prefsOpen, setPrefsOpen] = useState(false);

  if (!snapshot.showBanner && !prefsOpen) return null;

  const positionCls =
    placement === "top-corner"
      ? "fixed start-4 top-14 z-40 w-[min(26rem,calc(100vw-2rem))] border-2 border-border"
      : "fixed inset-x-0 bottom-0 z-40 border-t-2 border-border";

  return (
    <>
      {snapshot.showBanner ? (
        <aside
          aria-label={copy.bannerLabel}
          data-testid="consent-banner"
          className={`${positionCls} bg-paper-raised text-ink`}
        >
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6">
            <div className="min-w-0 flex-1">
              <p className="m-0 text-small font-bold text-ink">{copy.bannerTitle}</p>
              <p className="m-0 text-small text-ink-muted">{copy.bannerBody}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
              <Button
                type="button"
                variant="secondary"
                data-testid="consent-decline"
                onClick={() => getAnalyticsClient().setConsent("denied", "banner", locale)}
              >
                {copy.declineLabel}
              </Button>
              <Button
                type="button"
                variant="secondary"
                data-testid="consent-accept"
                onClick={() => getAnalyticsClient().setConsent("granted", "banner", locale)}
              >
                {copy.acceptLabel}
              </Button>
              <Button
                type="button"
                variant="ghost"
                data-testid="consent-open-prefs"
                onClick={() => setPrefsOpen(true)}
              >
                {copy.preferencesLabel}
              </Button>
            </div>
          </div>
        </aside>
      ) : null}
      {prefsOpen ? (
        <ConsentPreferencesDialog locale={locale} open={prefsOpen} onOpenChange={setPrefsOpen} />
      ) : null}
    </>
  );
}
