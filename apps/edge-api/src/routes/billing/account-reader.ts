import { type MuejamDatabase, subscriptions } from "@muejam/db";
import { and, eq, gt, ne } from "drizzle-orm";

export interface IBillingAccountReader {
  hasLivePaidSubscription(userId: string, nowMs: number): Promise<boolean>;
}

export function createDrizzleBillingAccountReader(db: MuejamDatabase): IBillingAccountReader {
  return {
    async hasLivePaidSubscription(userId: string, nowMs: number): Promise<boolean> {
      if (!Number.isFinite(nowMs)) return false;
      const rows = await db
        .select({ id: subscriptions.id })
        .from(subscriptions)
        .where(
          and(
            eq(subscriptions.userId, userId),
            eq(subscriptions.status, "active"),
            ne(subscriptions.planTier, "free"),
            gt(subscriptions.currentPeriodEnd, new Date(nowMs)),
          ),
        )
        .limit(1);
      return rows.length > 0;
    },
  };
}
