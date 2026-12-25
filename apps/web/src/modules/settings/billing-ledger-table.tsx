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
import { formatNumber, type Locale } from "../../lib/i18n";
import type { SettingsCopy } from "./settings-copy";

export function BillingLedgerTable({
  locale,
  copy,
  rows,
}: {
  readonly locale: Locale;
  readonly copy: SettingsCopy;
  readonly rows: readonly Record<string, unknown>[] | null;
}) {
  if (rows === null) return <p className="text-small text-ink-muted">{copy.cardUnavailable}</p>;
  if (rows.length === 0) return <p className="text-small text-ink-muted">{copy.noLedger}</p>;
  return (
    <Table data-testid="settings-ledger-table">
      <TableCaption>{copy.ledgerCaption}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{copy.colDate}</TableHead>
          <TableHead>{copy.colCredits}</TableHead>
          <TableHead>{copy.colProvider}</TableHead>
          <TableHead>{copy.colStatus}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, idx) => {
          const id = typeof row.id === "string" ? row.id : `led-${idx}`;
          const date = typeof row.createdAt === "string" ? row.createdAt.slice(0, 10) : "—";
          const delta =
            typeof row.deltaCredits === "number" ? formatNumber(row.deltaCredits, locale) : "—";
          const provider = typeof row.provider === "string" ? row.provider : "—";
          const status = typeof row.status === "string" ? row.status : "—";
          return (
            <TableRow key={id}>
              <TableCell className="font-mono">{date}</TableCell>
              <TableCell className="font-mono">{delta}</TableCell>
              <TableCell>{provider}</TableCell>
              <TableCell>
                <Badge tone="info">{status}</Badge>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
