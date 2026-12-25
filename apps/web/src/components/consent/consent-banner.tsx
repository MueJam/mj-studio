"use client";

import { lazy, Suspense, useState } from "react";
import { getAnalyticsClient } from "../../lib/analytics";
import { cx } from "../../lib/cx";
import type { Locale } from "../../lib/locale";
import { BUTTON_BASE, BUTTON_PADDING, BUTTON_VARIANTS } from "../ui/styles";
import { getConsentCopy } from "./consent-copy";
import { useAnalyticsConsent } from "./use-analytics-consent";

const ConsentPreferencesDialog = lazy(() =>
  import("./consent-preferences-dialog").then((m) => ({ default: m.ConsentPreferencesDialog })),
);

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
              <button
                type="button"
                data-testid="consent-decline"
                className={cx(BUTTON_BASE, BUTTON_PADDING, BUTTON_VARIANTS.secondary)}
                onClick={() => getAnalyticsClient().setConsent("denied", "banner", locale)}
              >
                {copy.declineLabel}
              </button>
              <button
                type="button"
                data-testid="consent-accept"
                className={cx(BUTTON_BASE, BUTTON_PADDING, BUTTON_VARIANTS.secondary)}
                onClick={() => getAnalyticsClient().setConsent("granted", "banner", locale)}
              >
                {copy.acceptLabel}
              </button>
              <button
                type="button"
                data-testid="consent-open-prefs"
                className={cx(BUTTON_BASE, BUTTON_PADDING, BUTTON_VARIANTS.ghost)}
                onClick={() => setPrefsOpen(true)}
              >
                {copy.preferencesLabel}
              </button>
            </div>
          </div>
        </aside>
      ) : null}
      {prefsOpen ? (
        <Suspense fallback={null}>
          <ConsentPreferencesDialog locale={locale} open={prefsOpen} onOpenChange={setPrefsOpen} />
        </Suspense>
      ) : null}
    </>
  );
}
