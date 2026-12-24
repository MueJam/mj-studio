import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { muejamSchema } from "./index";

/**
 * Drizzle database type over the same PostgreSQL instance that backs Hasura.
 * `DATABASE_URL` points at the PostgreSQL instance that backs Hasura.
 */
export type MuejamDatabase = PostgresJsDatabase<typeof muejamSchema>;

function assertPostgresUrl(databaseUrl: string): void {
  if (databaseUrl.length === 0) {
    throw new Error("DATABASE_URL is required to construct a PostgreSQL database client.");
  }
  const lowered = databaseUrl.toLowerCase();
  if (!lowered.startsWith("postgres://") && !lowered.startsWith("postgresql://")) {
    throw new Error("DATABASE_URL must use a postgres:// or postgresql:// scheme.");
  }
}

/**
 * Creates a request-scoped Drizzle client over standard PostgreSQL (`postgres`
 * driver). Keeps the pool at one connection and disables prepared statements so
 * it works behind HTTP/serverless adapters and Hasura's backing database.
 */
export function createDb(databaseUrl: string): MuejamDatabase {
  assertPostgresUrl(databaseUrl);
  const client = postgres(databaseUrl, { max: 1, prepare: false });
  return drizzle(client, { schema: muejamSchema });
}
