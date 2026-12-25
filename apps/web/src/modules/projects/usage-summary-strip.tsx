"use client";

import { useEffect, useState } from "react";
import { Skeleton } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { getUsageSummary, type UsageSummary } from "./projects-api";
import type { ProjectsCopy } from "./projects-copy";

export function UsageSummaryStrip({
  locale,
  copy,
}: {
  readonly locale: Locale;
  readonly copy: ProjectsCopy;
}) {
  const [state, setState] = useState<
    | { readonly kind: "loading" }
    | { readonly kind: "hidden" }
    | { readonly kind: "ready"; readonly summary: UsageSummary }
  >({ kind: "loading" });

  useEffect(() => {
    let active = true;
    void getUsageSummary().then((res) => {
      if (!active) return;
      if (res.kind === "ok") setState({ kind: "ready", summary: res.summary });
      else setState({ kind: "hidden" });
    });
    return () => {
      active = false;
    };
  }, []);

  if (state.kind === "hidden") return null;
  if (state.kind === "loading") {
    return <Skeleton className="h-16 w-full" />;
  }
  const fmt = new Intl.NumberFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-US");
  const { summary } = state;

  return (
    <section
      aria-label={copy.usageCreditsLabel}
      data-testid="usage-summary-strip"
      className="grid grid-cols-2 gap-3 border-2 border-border bg-paper-raised p-4 sm:grid-cols-4"
    >
      <div className="flex flex-col gap-0.5">
        <span className="text-label text-ink-muted">{copy.usagePlanLabel}</span>
        <span className="text-body font-bold uppercase text-ink">{summary.planTier}</span>
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="text-label text-ink-muted">{copy.usageCreditsLabel}</span>
        <span className="font-mono text-body font-bold text-ink tabular-nums">
          {fmt.format(summary.availableCredits)}
        </span>
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="text-label text-ink-muted">{copy.usageReservedLabel}</span>
        <span className="font-mono text-body font-bold text-ink tabular-nums">
          {fmt.format(summary.reservedCredits)}
        </span>
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="text-label text-ink-muted">{copy.usageFreeRunsLabel}</span>
        <span className="font-mono text-body font-bold text-ink tabular-nums">
          {fmt.format(summary.freeRunsUsedThisMonth)} / {fmt.format(summary.freeRunsLimit)}
        </span>
      </div>
    </section>
  );
}
