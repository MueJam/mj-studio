import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Notice,
  PageHeader,
  Select,
  TextInput,
} from "@muejam/ui";
import { useCallback, useEffect, useState } from "react";
import {
  type AdminPaymentsMessages,
  getLocaleDirection,
  getMessages,
  type Locale,
  useLocale,
} from "../i18n";

export type PaymentSessionStatus = "pending" | "manual_review" | "approved" | "rejected";
export type PaymentFilter = "all" | PaymentSessionStatus;

export interface AdminPaymentSession {
  readonly sessionId: string;
  readonly userEmail: string;
  readonly provider: string;
  readonly amountEgp: number;
  readonly status: PaymentSessionStatus;
  readonly receiptRef?: string | null;
  readonly createdAt: string;
}

export interface AdminPaymentsPageProps {
  readonly locale?: Locale;
  readonly initialSessions?: readonly AdminPaymentSession[];
}

function buildPaymentsUrl(filter: PaymentFilter): string {
  return filter === "all"
    ? "/api/admin/payments"
    : `/api/admin/payments?status=${encodeURIComponent(filter)}`;
}

interface PaymentRowProps {
  readonly session: AdminPaymentSession;
  readonly note: string;
  readonly busy: boolean;
  readonly labels: AdminPaymentsMessages;
  readonly onNoteChange: (sessionId: string, value: string) => void;
  readonly onReview: (sessionId: string, decision: "approve" | "reject") => void;
}

function PaymentRow({ session, note, busy, labels, onNoteChange, onReview }: PaymentRowProps) {
  return (
    <tr>
      <td>{session.sessionId}</td>
      <td>{session.userEmail}</td>
      <td>{session.provider}</td>
      <td>{session.amountEgp} EGP</td>
      <td>
        <Badge>{session.status}</Badge>
      </td>
      <td>
        <TextInput
          aria-label={`${labels.noteLabel} ${session.sessionId}`}
          value={note}
          onChange={(event) => onNoteChange(session.sessionId, event.target.value)}
          placeholder={labels.noteLabel}
        />
      </td>
      <td>
        <div className="mjs-app__row">
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => onReview(session.sessionId, "approve")}
          >
            {labels.approveLabel}
          </Button>
          <Button
            variant="default"
            disabled={busy}
            onClick={() => onReview(session.sessionId, "reject")}
          >
            {labels.rejectLabel}
          </Button>
        </div>
      </td>
    </tr>
  );
}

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

  async function submitReview(sessionId: string, decision: "approve" | "reject"): Promise<void> {
    setError(null);
    setNotice(null);
    setBusyId(sessionId);
    try {
      const response = await fetch(`/api/admin/payments/${encodeURIComponent(sessionId)}/review`, {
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
        <Card>
          {sessions.length === 0 ? (
            <EmptyState title={t.emptyTitle} body={t.emptyBody} />
          ) : (
            <div className="mjs-table-scroll">
              <table>
                <caption>{t.tableCaption}</caption>
                <thead>
                  <tr>
                    <th scope="col">Session</th>
                    <th scope="col">User</th>
                    <th scope="col">Provider</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Status</th>
                    <th scope="col">{t.noteLabel}</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((session) => (
                    <PaymentRow
                      key={session.sessionId}
                      session={session}
                      note={notes[session.sessionId] ?? ""}
                      busy={busyId === session.sessionId}
                      labels={t}
                      onNoteChange={(id, value) => setNotes((prev) => ({ ...prev, [id]: value }))}
                      onReview={(id, decision) => void submitReview(id, decision)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}

export default AdminPaymentsPage;
