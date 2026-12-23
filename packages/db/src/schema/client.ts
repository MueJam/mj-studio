import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { muejamSchema } from "./index";

export type MuejamDatabase = NeonHttpDatabase<typeof muejamSchema>;

function assertPostgresUrl(databaseUrl: string): void {
  if (databaseUrl.length === 0) {
    throw new Error("DATABASE_URL is required to construct a Neon HTTP database client.");
  }
  const lowered = databaseUrl.toLowerCase();
  if (!lowered.startsWith("postgres://") && !lowered.startsWith("postgresql://")) {
    throw new Error("DATABASE_URL must use a postgres:// or postgresql:// scheme.");
  }
}

/**
 * Creates a stateless per-request Drizzle client over the Neon HTTP serverless driver.
 * Never cache TCP `pg` pools at module scope in Cloudflare Workers (`REQ-DATA-03`).
 */
export function createDb(databaseUrl: string): MuejamDatabase {
  assertPostgresUrl(databaseUrl);
  const sql = neon(databaseUrl);
  return drizzle({ client: sql, schema: muejamSchema });
}
