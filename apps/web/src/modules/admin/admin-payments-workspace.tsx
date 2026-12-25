"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { Notice } from "../../components/ui/notice";
import { Skeleton } from "../../components/ui/skeleton";
import type { Locale } from "../../lib/locale";
import { getAdminCopy } from "./admin-copy";
import {
  type AdminPaymentFilter,
  type AdminPaymentSessionDto,
  listAdminPayments,
  submitAdminPaymentReview,
} from "./admin-payments-api";
import {
  ADMIN_QUEUE_FILTERS,
  adminFilterLabel,
  adminListErrorMessage,
  adminReviewErrorMessage,
} from "./admin-queue-filters";
import { AdminReviewDialog, type ReviewTarget } from "./admin-review-dialog";
import { AdminSessionsTable } from "./admin-sessions-table";

export function AdminPaymentsWorkspace({ locale }: { readonly locale: Locale }) {
  const copy = getAdminCopy(locale);
  const [filter, setFilter] = useState<AdminPaymentFilter>("pending");
  const [sessions, setSessions] = useState<readonly AdminPaymentSessionDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<ReviewTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const loadQueue = useCallback(
    async (activeFilter: AdminPaymentFilter, preserveError = false) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqSeq = ++seqRef.current;
      if (!preserveError) setError(null);
      const res = await listAdminPayments(activeFilter, fetch, controller.signal);
      if (controller.signal.aborted || reqSeq !== seqRef.current) return;
      if (res.ok) {
        setSessions(res.sessions);
        return;
      }
      if (res.reason === "unauthorized") {
        window.location.assign(
          `/${locale}/sign-in?next=${encodeURIComponent(`/${locale}/admin/payments`)}`,
        );
        return;
      }
      setSessions([]);
      setError(adminListErrorMessage(res.reason, copy));
    },
    [copy, locale],
  );

  useEffect(() => {
    setSessions(null);
    void loadQueue(filter);
    return () => abortRef.current?.abort();
  }, [filter, loadQueue]);

  async function handleConfirm(note: string): Promise<void> {
    if (busy || target === null) return;
    setBusy(true);
    setDialogError(null);
    const res = await submitAdminPaymentReview({
      sessionId: target.session.id,
      decision: target.decision,
      reviewNote: note,
    });
    setBusy(false);
    if (res.ok) {
      setTarget(null);
      void loadQueue(filter);
      return;
    }
    if (res.reason === "conflict") {
      setTarget(null);
      setError(copy.conflictError);
      void loadQueue(filter, true);
      return;
    }
    setDialogError(adminReviewErrorMessage(res.reason, copy));
  }

  return (
    <div className="flex flex-col gap-6" data-testid="admin-payments-workspace">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b-2 border-border pb-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 font-bold text-ink">{copy.title}</h1>
          <p className="max-w-prose text-body text-ink-muted">{copy.lead}</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void loadQueue(filter)}>
          {copy.refreshLabel}
        </Button>
      </header>
      <fieldset className="flex flex-wrap gap-2" aria-label={copy.title}>
        {ADMIN_QUEUE_FILTERS.map((value) => (
          <button
            key={value}
            type="button"
            data-testid={`admin-filter-${value}`}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={`mj-focus-ring min-h-11 border-2 border-border px-4 text-small font-semibold ${filter === value ? "bg-iris text-on-iris" : "bg-paper-raised text-ink hover:bg-paper-deep"}`}
          >
            {adminFilterLabel(value, copy)}
          </button>
        ))}
      </fieldset>
      {error !== null ? (
        <div data-testid="admin-queue-error">
          <Notice tone="error">{error}</Notice>
        </div>
      ) : null}
      {sessions === null ? (
        <Skeleton className="h-48 w-full" />
      ) : sessions.length === 0 ? (
        <p className="text-body text-ink-muted" data-testid="admin-queue-empty">
          {copy.emptyQueue}
        </p>
      ) : (
        <AdminSessionsTable
          locale={locale}
          copy={copy}
          sessions={sessions}
          onSelectTarget={(next) => {
            setDialogError(null);
            setTarget(next);
          }}
        />
      )}
      <AdminReviewDialog
        locale={locale}
        copy={copy}
        target={target}
        busy={busy}
        error={dialogError}
        onCancel={() => setTarget(null)}
        onConfirm={(note) => void handleConfirm(note)}
      />
    </div>
  );
}
