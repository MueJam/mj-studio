"use client";

import { useEffect, useState } from "react";
import { Skeleton } from "../../components/ui/skeleton";
import { formatNumber, type Locale } from "../../lib/i18n";
import {
  BillingLedgerTable,
  BillingPaymentsTable,
  BillingQuotaBar,
  BillingSummaryCard,
} from "./billing-cards";
import { fetchJsonRecord } from "./settings-api";
import { getSettingsCopy } from "./settings-copy";

interface BillingSnapshot {
  readonly planName: string | null;
  readonly usedRuns: number | null;
  readonly limitRuns: number | null;
  readonly walletBalance: string | null;
  readonly payments: readonly Record<string, unknown>[] | null;
  readonly ledger: readonly Record<string, unknown>[] | null;
}

function settledValue(
  res: PromiseSettledResult<Record<string, unknown>> | undefined,
): Record<string, unknown> | null {
  return res?.status === "fulfilled" ? res.value : null;
}

function pickNum(obj: Record<string, unknown> | null, keys: readonly string[]): number | null {
  if (obj === null) return null;
  for (const k of keys) {
    if (typeof obj[k] === "number" && Number.isFinite(obj[k])) return obj[k];
  }
  return null;
}

function extractArray(
  obj: Record<string, unknown> | null,
  keys: readonly string[],
): readonly Record<string, unknown>[] | null {
  if (obj === null) return null;
  for (const k of keys) {
    if (Array.isArray(obj[k])) {
      return obj[k].filter(
        (x): x is Record<string, unknown> => Boolean(x) && typeof x === "object",
      );
    }
  }
  return [];
}

function buildBillingSnapshot(
  results: readonly PromiseSettledResult<Record<string, unknown>>[],
  locale: Locale,
): BillingSnapshot {
  const subWrap = settledValue(results[0]);
  const subObj =
    subWrap?.subscription && typeof subWrap.subscription === "object"
      ? (subWrap.subscription as Record<string, unknown>)
      : subWrap;
  const lim = settledValue(results[1]);
  const pay = settledValue(results[2]);
  const wal = settledValue(results[3]);
  const use = settledValue(results[4]);
  const hist = settledValue(results[5]);

  const planRaw = subObj?.planTier ?? lim?.planTier ?? use?.planTier;
  const planName = typeof planRaw === "string" && planRaw.trim().length > 0 ? planRaw : null;
  const walletNum = pickNum(wal, ["available", "availableCredits", "balance"]);
  return {
    planName,
    usedRuns:
      pickNum(use, ["freeRunsUsedThisMonth", "used"]) ?? pickNum(lim, ["freeRunsUsedThisMonth"]),
    limitRuns: pickNum(lim, ["freeRunsLimit", "limit"]) ?? pickNum(use, ["freeRunsLimit"]),
    walletBalance: walletNum !== null ? formatNumber(walletNum, locale) : null,
    payments: extractArray(pay, ["payments", "invoices"]),
    ledger: extractArray(hist, ["entries", "history"]),
  };
}

export function BillingOverviewView({ locale }: { readonly locale: Locale }) {
  const copy = getSettingsCopy(locale);
  const [data, setData] = useState<BillingSnapshot | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      fetchJsonRecord("/api/user/subscription"),
      fetchJsonRecord("/api/user/limits"),
      fetchJsonRecord("/api/user/payments"),
      fetchJsonRecord("/api/user/shared-wallet"),
      fetchJsonRecord("/api/usage"),
      fetchJsonRecord("/api/usage/history"),
    ]).then((results) => {
      if (!active) return;
      setData(buildBillingSnapshot(results, locale));
    });
    return () => {
      active = false;
    };
  }, [locale]);

  if (data === null) return <Skeleton className="h-56 w-full" />;

  return (
    <section className="flex flex-col gap-5" data-testid="billing-overview-view">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 font-bold text-ink">{copy.billingTitle}</h1>
          <p className="text-body text-ink-muted">{copy.billingSubtitle}</p>
        </div>
        <a
          href={`/${locale}/pricing`}
          data-testid="settings-upgrade-pricing"
          className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris hover:bg-iris-pressed"
        >
          {copy.upgradeCta}
        </a>
      </header>
      <div className="grid gap-3 sm:grid-cols-2">
        <BillingSummaryCard
          title={copy.planLabel}
          value={data.planName}
          unavailableText={copy.cardUnavailable}
        />
        <BillingSummaryCard
          title={copy.walletLabel}
          value={data.walletBalance}
          unavailableText={copy.cardUnavailable}
        />
      </div>
      <BillingQuotaBar
        locale={locale}
        label={copy.usageLabel}
        used={data.usedRuns}
        limit={data.limitRuns}
      />
      <div className="flex flex-col gap-2">
        <h2 className="text-h2 font-semibold text-ink">{copy.paymentsTitle}</h2>
        <BillingPaymentsTable locale={locale} copy={copy} rows={data.payments} />
      </div>
      <div className="flex flex-col gap-2">
        <h2 className="text-h2 font-semibold text-ink">{copy.ledgerTitle}</h2>
        <BillingLedgerTable locale={locale} copy={copy} rows={data.ledger} />
      </div>
    </section>
  );
}
