import type { SQL } from "drizzle-orm";

/** Minimal port allowing identical wrapper execution on PostgreSQL, PGlite, or test spies. */
export interface ILedgerSqlExecutor {
  query<T>(statement: SQL): Promise<readonly T[]>;
}

/** Normalizes node-postgres `{ rows }`, postgres-js `RowList[]`, and PGlite results. */
export function extractDrizzleRows(result: unknown): readonly unknown[] {
  if (Array.isArray(result)) return result;
  if (result !== null && typeof result === "object" && "rows" in result) {
    const rows = (result as { rows?: unknown }).rows;
    if (Array.isArray(rows)) return rows;
  }
  return [];
}

/** Adapts any Drizzle PostgreSQL instance exposing `execute(sql)`. */
export function createDrizzleLedgerExecutor(db: {
  execute(query: SQL): Promise<unknown>;
}): ILedgerSqlExecutor {
  return {
    async query<T>(statement: SQL): Promise<readonly T[]> {
      const result = await db.execute(statement);
      return extractDrizzleRows(result) as readonly T[];
    },
  };
}
