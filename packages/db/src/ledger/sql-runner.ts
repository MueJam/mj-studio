import type { SQL } from "drizzle-orm";

/** Minimal port allowing identical wrapper execution on PostgreSQL, PGlite, or test spies. */
export interface ILedgerSqlExecutor {
  query<T>(statement: SQL): Promise<readonly T[]>;
}

/** Adapts any Drizzle Postgres instance exposing `execute(sql)`. */
export function createDrizzleLedgerExecutor(db: {
  execute(query: SQL): Promise<{ rows: unknown[] }>;
}): ILedgerSqlExecutor {
  return {
    async query<T>(statement: SQL): Promise<readonly T[]> {
      const result = await db.execute(statement);
      return result.rows as readonly T[];
    },
  };
}
