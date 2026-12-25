import { Badge } from "../../components/ui/badge";
import { Progress } from "../../components/ui/progress";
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
import type { SettingsCopy } from "./settings-copy";

export function BillingSummaryCard({
  title,
  value,
  unavailableText,
}: {
  readonly title: string;
  readonly value: string | null;
  readonly unavailableText: string;
}) {
  return (
    <div className="flex flex-col gap-1 border-2 border-border bg-paper-raised p-4">
      <p className="text-label font-semibold text-ink-muted">{title}</p>
      <p className="font-mono text-h2 font-bold text-ink">{value ?? unavailableText}</p>
    </div>
  );
}

export function BillingQuotaBar({
  locale,
  label,
  used,
  limit,
}: {
  readonly locale: Locale;
  readonly label: string;
  readonly used: number | null;
  readonly limit: number | null;
}) {
  if (used === null || limit === null || limit <= 0) return null;
  return (
    <div className="border-2 border-border bg-paper-raised p-4">
      <Progress
        label={label}
        value={used}
        max={limit}
        valueLabel={`${formatNumber(used, locale)} / ${formatNumber(limit, locale)}`}
      />
    </div>
  );
}

function normalizePaymentRow(
  row: Record<string, unknown>,
  idx: number,
  locale: Locale,
): {
  readonly id: string;
  readonly date: string;
  readonly amount: string;
  readonly status: string;
} {
  const id = typeof row.id === "string" ? row.id : `pay-${idx}`;
  const rawDate = typeof row.createdAt === "string" ? row.createdAt : "";
  const amount =
    typeof row.amountCents === "number" && Number.isFinite(row.amountCents)
      ? formatEgp(row.amountCents / 100, locale)
      : typeof row.amountEgp === "number" && Number.isFinite(row.amountEgp)
        ? formatEgp(row.amountEgp, locale)
        : "—";
  const status = typeof row.status === "string" ? row.status : "—";
  return { id, date: rawDate ? rawDate.slice(0, 10) : "—", amount, status };
}

export function BillingPaymentsTable({
  locale,
  copy,
  rows,
}: {
  readonly locale: Locale;
  readonly copy: SettingsCopy;
  readonly rows: readonly Record<string, unknown>[] | null;
}) {
  if (rows === null) return <p className="text-small text-ink-muted">{copy.cardUnavailable}</p>;
  if (rows.length === 0) return <p className="text-small text-ink-muted">{copy.noPayments}</p>;
  return (
    <Table data-testid="settings-payments-table">
      <TableCaption>{copy.paymentsCaption}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{copy.colDate}</TableHead>
          <TableHead>{copy.colAmount}</TableHead>
          <TableHead>{copy.colStatus}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, idx) => {
          const item = normalizePaymentRow(row, idx, locale);
          const tone = item.status === "paid" || item.status === "succeeded" ? "success" : "info";
          return (
            <TableRow key={item.id}>
              <TableCell className="font-mono">{item.date}</TableCell>
              <TableCell className="font-mono">{item.amount}</TableCell>
              <TableCell>
                <Badge tone={tone}>{item.status}</Badge>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export { BillingLedgerTable } from "./billing-ledger-table";
