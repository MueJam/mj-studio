import { Badge } from "../../components/ui/badge";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import { formatEgp, formatNumber, type Locale } from "../../lib/i18n";
import type { BillingManualSessionRowDto, BillingPaymentRowDto } from "./billing-api";
import { type BillingCopy, planTierLabel } from "./billing-copy";

function statusTone(status: string): "success" | "warning" | "error" | "info" {
  if (status === "approved" || status === "paid" || status === "settled") return "success";
  if (status === "pending") return "warning";
  if (status === "rejected" || status === "failed") return "error";
  return "info";
}

function localizedStatus(status: string, copy: BillingCopy): string {
  switch (status) {
    case "pending":
      return copy.statusPending;
    case "approved":
      return copy.statusApproved;
    case "rejected":
      return copy.statusRejected;
    case "paid":
      return copy.statusPaid;
    case "failed":
      return copy.statusFailed;
    case "cancelled":
      return copy.statusCancelled;
    default:
      return status;
  }
}

export function BillingHistoryTables({
  locale,
  copy,
  payments,
  manualSessions,
}: {
  readonly locale: Locale;
  readonly copy: BillingCopy;
  readonly payments: readonly BillingPaymentRowDto[] | null;
  readonly manualSessions: readonly BillingManualSessionRowDto[] | null;
}) {
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3" aria-labelledby="billing-payments-heading">
        <h2 id="billing-payments-heading" className="text-h3 font-bold text-ink">
          {copy.historyPaymentsTitle}
        </h2>
        {payments === null ? (
          <p className="text-small text-ink-muted">{copy.cardUnavailable}</p>
        ) : payments.length === 0 ? (
          <p className="text-small text-ink-muted">{copy.emptyPayments}</p>
        ) : (
          <Table data-testid="billing-payments-table">
            <TableCaption>{copy.historyPaymentsTitle}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>{copy.colDate}</TableHead>
                <TableHead>{copy.colProvider}</TableHead>
                <TableHead>{copy.colAmount}</TableHead>
                <TableHead>{copy.colCredits}</TableHead>
                <TableHead>{copy.colStatus}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-mono">{row.createdAt.slice(0, 10)}</TableCell>
                  <TableCell>{row.provider}</TableCell>
                  <TableCell className="font-mono tabular-nums">
                    {row.amountCents !== null ? formatEgp(row.amountCents / 100, locale) : "—"}
                  </TableCell>
                  <TableCell className="font-mono tabular-nums">
                    {formatNumber(row.deltaCredits, locale)}
                  </TableCell>
                  <TableCell>
                    <Badge tone={statusTone(row.status)}>{localizedStatus(row.status, copy)}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="billing-manual-heading">
        <h2 id="billing-manual-heading" className="text-h3 font-bold text-ink">
          {copy.historyManualTitle}
        </h2>
        {manualSessions === null ? (
          <p className="text-small text-ink-muted">{copy.cardUnavailable}</p>
        ) : manualSessions.length === 0 ? (
          <p className="text-small text-ink-muted">{copy.emptyManual}</p>
        ) : (
          <Table data-testid="billing-manual-table">
            <TableCaption>{copy.historyManualTitle}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>{copy.colDate}</TableHead>
                <TableHead>{copy.colPlan}</TableHead>
                <TableHead>{copy.colAmount}</TableHead>
                <TableHead>{copy.colNote}</TableHead>
                <TableHead>{copy.colStatus}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {manualSessions.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-mono">{row.createdAt.slice(0, 10)}</TableCell>
                  <TableCell>
                    {planTierLabel(row.planTier, copy)} · {row.billingPeriod}
                  </TableCell>
                  <TableCell className="font-mono tabular-nums">
                    {formatEgp(row.amountCents / 100, locale)}
                  </TableCell>
                  <TableCell>{row.referenceNote || "—"}</TableCell>
                  <TableCell>
                    <Badge tone={statusTone(row.status)}>{localizedStatus(row.status, copy)}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
