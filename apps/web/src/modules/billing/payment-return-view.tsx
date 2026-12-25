"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { Notice } from "../../components/ui/notice";
import type { Locale } from "../../lib/locale";
import { fetchBillingSnapshot } from "./billing-api";
import { hasLivePaidSubscription } from "./billing-catalog";
import { getBillingCopy } from "./billing-copy";

export type PaymentReturnMode = "success" | "cancel";
type ReturnStatus = "checking" | "paid" | "failed" | "exhausted" | "cancelled";

const MAX_POLL_ATTEMPTS = 5;
const POLL_INTERVAL_MS = 1_200;

function deriveServerStatus(
  snapshot: Awaited<ReturnType<typeof fetchBillingSnapshot>>,
): ReturnStatus {
  const latestPayment = snapshot.payments?.[0];
  if (latestPayment !== undefined) {
    if (latestPayment.status === "paid" || latestPayment.status === "settled") return "paid";
    if (latestPayment.status === "failed" || latestPayment.status === "rejected") return "failed";
    // Keep polling when an active subscriber initiates a new top-up whose latest record is pending.
    return "checking";
  }
  if (hasLivePaidSubscription(snapshot.subscription)) return "paid";
  return "checking";
}

/**
 * Server-verified return page for `/billing/success` and `/billing/cancel`.
 * Intentionally accepts zero URL query parameters (`amount`, `price`, `status`).
 */
export function PaymentReturnView({
  locale,
  mode,
}: {
  readonly locale: Locale;
  readonly mode: PaymentReturnMode;
}) {
  const copy = getBillingCopy(locale);
  const [status, setStatus] = useState<ReturnStatus>(mode === "cancel" ? "cancelled" : "checking");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const clearScheduled = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const runPoll = useCallback(async (attempt: number) => {
    const controller = new AbortController();
    abortRef.current = controller;
    const snapshot = await fetchBillingSnapshot(fetch, controller.signal);
    if (controller.signal.aborted) return;
    const derived = deriveServerStatus(snapshot);
    if (derived !== "checking") {
      setStatus(derived);
      return;
    }
    if (attempt >= MAX_POLL_ATTEMPTS) {
      setStatus("exhausted");
      return;
    }
    timerRef.current = setTimeout(() => {
      void runPoll(attempt + 1);
    }, POLL_INTERVAL_MS);
  }, []);

  useEffect(() => {
    if (mode !== "success") return undefined;
    void runPoll(1);
    return clearScheduled;
  }, [clearScheduled, mode, runPoll]);

  const handleManualRefresh = () => {
    clearScheduled();
    setStatus("checking");
    void runPoll(1);
  };

  return (
    <div className="flex flex-col gap-6" data-testid={`payment-return-${mode}`}>
      <h1 className="text-h1 font-bold text-ink">
        {mode === "cancel" ? copy.returnCancelTitle : copy.returnSuccessTitle}
      </h1>

      {status === "cancelled" ? (
        <div data-testid="return-status-cancelled">
          <Notice tone="info">{copy.returnCancelBody}</Notice>
        </div>
      ) : null}
      {status === "checking" ? (
        <div data-testid="return-status-checking">
          <Notice tone="info" title={copy.returnPendingTitle}>
            {copy.returnPendingBody}
          </Notice>
        </div>
      ) : null}
      {status === "paid" ? (
        <div data-testid="return-status-paid">
          <Notice tone="success" title={copy.returnPaidTitle}>
            {copy.returnPaidBody}
          </Notice>
        </div>
      ) : null}
      {status === "failed" ? (
        <div data-testid="return-status-failed">
          <Notice tone="error" title={copy.returnFailedTitle}>
            {copy.returnFailedBody}
          </Notice>
        </div>
      ) : null}
      {status === "exhausted" ? (
        <div data-testid="return-status-exhausted">
          <Notice tone="warning" title={copy.returnExhaustedTitle}>
            {copy.returnExhaustedBody}
          </Notice>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        {status === "exhausted" ? (
          <Button type="button" variant="secondary" onClick={handleManualRefresh}>
            {copy.refreshStatusLabel}
          </Button>
        ) : null}
        <Link
          href={`/${locale}/billing`}
          className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris hover:bg-iris-pressed"
        >
          {copy.backToBilling}
        </Link>
      </div>
    </div>
  );
}
