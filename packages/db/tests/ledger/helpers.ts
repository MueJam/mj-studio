import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { createDrizzleLedgerExecutor, type ILedgerSqlExecutor } from "../../src/ledger/sql-runner";
import {
  encodeByteaHex,
  muejamSchema,
  parseBigintToInt53,
  projects,
  users,
  userWallets,
  workspaces,
} from "../../src/schema";

const SCHEMA_SQL_PATH = join(import.meta.dirname, "../../drizzle/0000_init.sql");
const LEDGER_SQL_PATH = join(import.meta.dirname, "../../sql/0001_ledger_functions.sql");

export interface LedgerTestDb {
  readonly pg: PGlite;
  readonly db: ReturnType<typeof drizzle<typeof muejamSchema>>;
  readonly executor: ILedgerSqlExecutor;
  close(): Promise<void>;
}

export function mustFirst<T>(rows: readonly T[]): T {
  const row = rows[0];
  if (row === undefined) throw new Error("Expected at least one row.");
  return row;
}

export async function createLedgerTestDb(): Promise<LedgerTestDb> {
  const schemaSql = readFileSync(SCHEMA_SQL_PATH, "utf8");
  const ledgerSql = readFileSync(LEDGER_SQL_PATH, "utf8");
  const pg = new PGlite({
    serializers: {
      17: (val: unknown) =>
        typeof val === "string"
          ? val
          : val instanceof Uint8Array
            ? encodeByteaHex(val)
            : String(val),
    },
    parsers: {
      20: (val: string) => val,
    },
  });
  await pg.exec(schemaSql);
  await pg.exec(ledgerSql);
  const db = drizzle(pg, { schema: muejamSchema });
  const executor = createDrizzleLedgerExecutor(db);
  return {
    pg,
    db,
    executor,
    close: () => pg.close(),
  };
}

export async function seedUserProject(
  ctx: LedgerTestDb,
  email: string,
): Promise<{ userId: string; workspaceId: string; projectId: string }> {
  const user = mustFirst(
    await ctx.db.insert(users).values({ email, displayName: email }).returning(),
  );
  const ws = mustFirst(
    await ctx.db.insert(workspaces).values({ ownerId: user.id, name: "WS" }).returning(),
  );
  const proj = mustFirst(
    await ctx.db
      .insert(projects)
      .values({
        ownerId: user.id,
        workspaceId: ws.id,
        title: "Proj",
        fpsNum: 30,
        fpsDen: 1,
        width: 1920,
        height: 1080,
      })
      .returning(),
  );
  return { userId: user.id, workspaceId: ws.id, projectId: proj.id };
}

export async function getWalletAndLedgerSum(
  ctx: LedgerTestDb,
  userId: string,
): Promise<{ available: number; reserved: number; ledgerSum: number }> {
  const walletRows = await ctx.db.select().from(userWallets).where(eq(userWallets.userId, userId));
  const wallet = walletRows[0] ?? { available: 0, reserved: 0 };
  const sumResult = await ctx.db.execute(
    sql`SELECT COALESCE(SUM(delta_credits), 0)::bigint AS total FROM credit_ledger WHERE user_id = ${userId}::uuid`,
  );
  const sumRow = sumResult.rows[0] as { total: string | bigint | number } | undefined;
  return {
    available: wallet.available,
    reserved: wallet.reserved,
    ledgerSum: parseBigintToInt53(sumRow?.total ?? "0"),
  };
}
