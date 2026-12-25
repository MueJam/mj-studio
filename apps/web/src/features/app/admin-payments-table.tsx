import { Card, EmptyState } from "@muejam/ui";
import type { AdminPaymentsMessages } from "../i18n";
import { PaymentRow } from "./admin-payments-row";
import type { AdminPaymentSession, PaymentDecision } from "./admin-payments-types";

export interface AdminPaymentsTableProps {
  readonly sessions: readonly AdminPaymentSession[];
  readonly notes: Readonly<Record<string, string>>;
  readonly busyId: string | null;
  readonly labels: AdminPaymentsMessages;
  readonly onNoteChange: (sessionId: string, value: string) => void;
  readonly onReview: (sessionId: string, decision: PaymentDecision) => void;
}

export function AdminPaymentsTable(p: AdminPaymentsTableProps) {
  return (
    <Card>
      {p.sessions.length === 0 ? (
        <EmptyState title={p.labels.emptyTitle} body={p.labels.emptyBody} />
      ) : (
        <div className="mjs-table-scroll">
          <table>
            <caption>{p.labels.tableCaption}</caption>
            <thead>
              <tr>
                <th scope="col">Session</th>
                <th scope="col">User</th>
                <th scope="col">Provider</th>
                <th scope="col">Amount</th>
                <th scope="col">Status</th>
                <th scope="col">{p.labels.noteLabel}</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {p.sessions.map((session) => (
                <PaymentRow
                  key={session.sessionId}
                  session={session}
                  note={p.notes[session.sessionId] ?? ""}
                  busy={p.busyId === session.sessionId}
                  labels={p.labels}
                  onNoteChange={p.onNoteChange}
                  onReview={p.onReview}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
