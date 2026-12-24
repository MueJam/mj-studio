import { aiJobs, creditLedger, type MuejamDatabase, subscriptions, userWallets } from "@muejam/db";
import { and, count, desc, eq, gte, inArray } from "drizzle-orm";
import type {
  IUsageReader,
  LedgerEntryDto,
  SubscriptionDto,
  UsageSummaryDto,
} from "../routes/usage";

const FREE_RUNS_LIMIT = 5;

function startOfUtcMonth(nowMs: number): Date {
  const now = new Date(nowMs);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function mapSubscription(row: typeof subscriptions.$inferSelect): SubscriptionDto {
  return {
    id: row.id,
    planTier: row.planTier,
    billingPeriod: row.billingPeriod,
    status: row.status,
    amountCents: row.amountCents,
    currency: row.currency,
    monthlyCreditGrant: row.monthlyCreditGrant,
    currentPeriodEnd: row.currentPeriodEnd.toISOString(),
  };
}

function mapLedgerEntry(row: typeof creditLedger.$inferSelect): LedgerEntryDto {
  return {
    id: row.id,
    status: row.status,
    deltaCredits: row.deltaCredits,
    provider: row.provider,
    createdAt: row.createdAt.toISOString(),
  };
}

/** PostgreSQL-backed usage/wallet reader (shared DB behind Hasura). */
export function createDrizzleUsageReader(
  db: MuejamDatabase,
  nowFn: () => number = Date.now,
): IUsageReader {
  async function getSubscription(userId: string): Promise<SubscriptionDto | null> {
    const rows = await db
      .select()
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.userId, userId),
          inArray(subscriptions.status, ["trialing", "active", "past_due", "paused"]),
        ),
      )
      .orderBy(desc(subscriptions.currentPeriodEnd))
      .limit(1);
    return rows[0] === undefined ? null : mapSubscription(rows[0]);
  }

  return {
    async getSummary(userId): Promise<UsageSummaryDto> {
      const walletRows = await db
        .select()
        .from(userWallets)
        .where(eq(userWallets.userId, userId))
        .limit(1);
      const subscription = await getSubscription(userId);
      const usageRows = await db
        .select({ runs: count() })
        .from(aiJobs)
        .where(and(eq(aiJobs.ownerId, userId), gte(aiJobs.createdAt, startOfUtcMonth(nowFn()))));
      const wallet = walletRows[0];
      return {
        availableCredits: wallet?.available ?? 0,
        reservedCredits: wallet?.reserved ?? 0,
        freeRunsUsedThisMonth: usageRows[0]?.runs ?? 0,
        freeRunsLimit: FREE_RUNS_LIMIT,
        planTier: subscription?.planTier ?? "free",
      };
    },

    getSubscription,

    async getLedgerHistory(userId, limit) {
      const rows = await db
        .select()
        .from(creditLedger)
        .where(eq(creditLedger.userId, userId))
        .orderBy(desc(creditLedger.createdAt))
        .limit(limit);
      return rows.map(mapLedgerEntry);
    },
  };
}
