export interface LedgerEntry {
  readonly id: string;
  readonly status: string;
  readonly deltaCredits: number;
  readonly provider: string;
  readonly createdAt: string;
}

export function BillingLedgerTable(props: { readonly ledger: readonly LedgerEntry[] }) {
  return (
    <table className="mjs-app__table">
      <thead>
        <tr>
          <th>Status</th>
          <th>Delta</th>
          <th>Provider</th>
          <th>Date</th>
        </tr>
      </thead>
      <tbody>
        {props.ledger.length === 0 ? (
          <tr>
            <td colSpan={4} className="mjs-app__muted">
              No ledger entries yet.
            </td>
          </tr>
        ) : (
          props.ledger.map((row) => (
            <tr key={row.id}>
              <td>{row.status}</td>
              <td>{row.deltaCredits > 0 ? `+${row.deltaCredits}` : row.deltaCredits}</td>
              <td>{row.provider}</td>
              <td>{row.createdAt.slice(0, 10)}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}
