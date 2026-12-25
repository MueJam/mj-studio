import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import { formatEgp, type Locale } from "../../lib/i18n";
import type { AdminCopy } from "./admin-copy";
import type { AdminPaymentSessionDto } from "./admin-payments-api";
import type { ReviewTarget } from "./admin-review-dialog";

function statusTone(status: AdminPaymentSessionDto["status"]): "success" | "warning" | "error" {
  if (status === "approved") return "success";
  if (status === "rejected") return "error";
  return "warning";
}

function statusLabel(status: AdminPaymentSessionDto["status"], copy: AdminCopy): string {
  if (status === "approved") return copy.statusApproved;
  if (status === "rejected") return copy.statusRejected;
  return copy.statusPending;
}

export function AdminSessionsTable({
  locale,
  copy,
  sessions,
  onSelectTarget,
}: {
  readonly locale: Locale;
  readonly copy: AdminCopy;
  readonly sessions: readonly AdminPaymentSessionDto[];
  readonly onSelectTarget: (target: ReviewTarget) => void;
}) {
  return (
    <Table data-testid="admin-payments-table">
      <TableCaption>{copy.tableCaption}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{copy.colDate}</TableHead>
          <TableHead>{copy.colPlan}</TableHead>
          <TableHead>{copy.colAmount}</TableHead>
          <TableHead>{copy.colNote}</TableHead>
          <TableHead>{copy.colStatus}</TableHead>
          <TableHead>{copy.colActions}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sessions.map((session) => (
          <TableRow key={session.id} data-testid={`admin-session-row-${session.id}`}>
            <TableCell className="font-mono">{session.createdAt.slice(0, 10)}</TableCell>
            <TableCell>
              {session.planTier} · {session.billingPeriod}
            </TableCell>
            <TableCell className="font-mono tabular-nums">
              {formatEgp(session.amountCents / 100, locale)}
            </TableCell>
            <TableCell>{session.referenceNote || "—"}</TableCell>
            <TableCell>
              <Badge tone={statusTone(session.status)}>{statusLabel(session.status, copy)}</Badge>
            </TableCell>
            <TableCell>
              {session.status === "pending" ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    data-testid={`admin-approve-${session.id}`}
                    onClick={() => onSelectTarget({ session, decision: "approve" })}
                  >
                    {copy.approveAction}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    data-testid={`admin-reject-${session.id}`}
                    onClick={() => onSelectTarget({ session, decision: "reject" })}
                  >
                    {copy.rejectAction}
                  </Button>
                </div>
              ) : (
                <span className="text-small text-ink-muted">
                  {session.reviewNote || copy.reviewedLabel}
                </span>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
