import { Badge, Button, TextInput } from "@muejam/ui";
import type { AdminPaymentsMessages } from "../i18n";
import type { AdminPaymentSession, PaymentDecision } from "./admin-payments-types";

export interface PaymentRowProps {
  readonly session: AdminPaymentSession;
  readonly note: string;
  readonly busy: boolean;
  readonly labels: AdminPaymentsMessages;
  readonly onNoteChange: (sessionId: string, value: string) => void;
  readonly onReview: (sessionId: string, decision: PaymentDecision) => void;
}

export function PaymentRow({
  session,
  note,
  busy,
  labels,
  onNoteChange,
  onReview,
}: PaymentRowProps) {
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
