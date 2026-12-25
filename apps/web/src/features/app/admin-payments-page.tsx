import { Button, Card, Field, Notice, PageHeader, Select } from "@muejam/ui";
import { useCallback, useEffect, useState } from "react";
import { getLocaleDirection, getMessages, useLocale } from "../i18n";
import { AdminPaymentsTable } from "./admin-payments-table";
import {
  type AdminPaymentSession,
  type AdminPaymentsPageProps,
  buildPaymentsUrl,
  buildReviewUrl,
  type PaymentDecision,
  type PaymentFilter,
} from "./admin-payments-types";

export type {
  AdminPaymentSession,
  AdminPaymentsPageProps,
  PaymentDecision,
  PaymentFilter,
  PaymentSessionStatus,
} from "./admin-payments-types";

export function AdminPaymentsPage({ locale, initialSessions = [] }: AdminPaymentsPageProps) {
  const ctx = useLocale();
  const activeLocale = locale ?? ctx.locale;
  const dir = getLocaleDirection(activeLocale);
  const t = getMessages(activeLocale).adminPayments;
  const [filter, setFilter] = useState<PaymentFilter>("manual_review");
  const [sessions, setSessions] = useState<readonly AdminPaymentSession[]>(initialSessions);
  const [notes, setNotes] = useState<Readonly<Record<string, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadSessions = useCallback(
    async (nextFilter: PaymentFilter): Promise<void> => {
      setError(null);
      try {
        const response = await fetch(buildPaymentsUrl(nextFilter), { credentials: "same-origin" });
        if (response.status === 403) {
          setError(t.forbiddenMessage);
          setSessions([]);
          return;
        }
        if (!response.ok) {
          setError(t.loadErrorMessage);
          return;
        }
        const data = (await response.json()) as { sessions?: AdminPaymentSession[] };
        setSessions(data.sessions ?? []);
      } catch {
        setError(t.loadErrorMessage);
      }
    },
    [t.forbiddenMessage, t.loadErrorMessage],
  );

  useEffect(() => {
    if (initialSessions.length > 0) return;
    void loadSessions(filter);
  }, [filter, initialSessions.length, loadSessions]);

  async function submitReview(sessionId: string, decision: PaymentDecision): Promise<void> {
    setError(null);
    setNotice(null);
    setBusyId(sessionId);
    try {
      const response = await fetch(buildReviewUrl(sessionId), {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision, reviewNote: notes[sessionId] ?? "" }),
      });
      if (response.status === 403) {
        setError(t.forbiddenMessage);
        return;
      }
      if (!response.ok) {
        setError(t.loadErrorMessage);
        return;
      }
      setNotice(t.reviewSuccessMessage);
      await loadSessions(filter);
    } catch {
      setError(t.loadErrorMessage);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div dir={dir} lang={activeLocale} className="mjs-app-page">
      <main id="main" tabIndex={-1} className="container">
        <PageHeader
          eyebrow={t.eyebrow}
          title={t.title}
          description={t.description}
          actions={
            <Button variant="default" onClick={() => void loadSessions(filter)}>
              {t.refreshLabel}
            </Button>
          }
        />
        {error !== null ? <Notice tone="error">{error}</Notice> : null}
        {notice !== null ? <Notice tone="success">{notice}</Notice> : null}
        <Card>
          <Field label={t.filterLabel} htmlFor="admin-payments-filter">
            <Select
              id="admin-payments-filter"
              value={filter}
              onChange={(event) => setFilter(event.target.value as PaymentFilter)}
            >
              <option value="all">{t.statusAll}</option>
              <option value="pending">{t.statusPending}</option>
              <option value="manual_review">{t.statusManualReview}</option>
              <option value="approved">{t.statusApproved}</option>
              <option value="rejected">{t.statusRejected}</option>
            </Select>
          </Field>
        </Card>
        <AdminPaymentsTable
          sessions={sessions}
          notes={notes}
          busyId={busyId}
          labels={t}
          onNoteChange={(id, value) => setNotes((prev) => ({ ...prev, [id]: value }))}
          onReview={(id, decision) => void submitReview(id, decision)}
        />
      </main>
    </div>
  );
}

export default AdminPaymentsPage;
