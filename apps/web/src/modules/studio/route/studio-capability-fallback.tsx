"use client";

import type { CapabilityRoutingDecision } from "@muejam/media-engine/capabilities";
import { Notice } from "../../../components/ui";
import type { Locale } from "../../../lib/locale";
import { getStudioCopy } from "../runtime-bridge/studio-copy";

export interface StudioCapabilityFallbackProps {
  readonly locale: Locale;
  readonly decision: CapabilityRoutingDecision | null;
  readonly crossOriginIsolated: boolean;
  readonly variant?: "blocking" | "banner";
}

export function StudioCapabilityFallback({
  locale,
  decision,
  crossOriginIsolated,
  variant = "blocking",
}: StudioCapabilityFallbackProps) {
  const copy = getStudioCopy(locale);
  const reasons = decision?.blockingReasons ?? [];

  if (variant === "banner") {
    return (
      <div data-testid="capability-fallback">
        <Notice tone="warning">
          <div className="flex flex-col gap-2">
            <strong className="font-semibold">{copy.capBannerTitle}</strong>
            <p className="text-sm">{copy.capBannerBody}</p>
            {reasons.length > 0 ? (
              <ul className="list-disc space-y-1 ps-5 text-sm">
                {reasons.map((reason) => (
                  <li key={reason}>{copy.blockingReasons[reason]}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </Notice>
      </div>
    );
  }

  return (
    <main
      data-surface="studio"
      data-document="studio"
      data-testid="capability-fallback"
      className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-6 px-4 py-12"
    >
      <Notice tone="error">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-bold text-ink">{copy.capBlockedTitle}</h1>
          <p className="text-sm text-ink-muted">{copy.capBlockedBody}</p>
          <p className="text-xs text-ink-muted">
            {crossOriginIsolated ? copy.capIsolationActive : copy.capIsolationInactive}
          </p>
        </div>
      </Notice>
      {reasons.length > 0 ? (
        <ul className="list-disc space-y-2 rounded-lg border border-border-subtle bg-paper-raised p-4 ps-8 text-sm text-ink">
          {reasons.map((reason) => (
            <li key={reason}>{copy.blockingReasons[reason]}</li>
          ))}
        </ul>
      ) : null}
      <nav aria-label={copy.navLabel} className="flex flex-wrap gap-4">
        <a
          data-testid="go-site"
          className="inline-flex min-h-11 items-center rounded-sm px-4 text-sm font-semibold text-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-focus"
          href={`/${locale}`}
        >
          {copy.backToSite}
        </a>
      </nav>
    </main>
  );
}
