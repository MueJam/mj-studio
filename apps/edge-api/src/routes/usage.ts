import type { Hono } from "hono";
import { jsonResponse } from "../middleware/http-errors";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";

export interface UsageSummaryDto {
  readonly availableCredits: number;
  readonly reservedCredits: number;
  readonly freeRunsUsedThisMonth: number;
  readonly freeRunsLimit: number;
  readonly planTier: string;
}

export interface SubscriptionDto {
  readonly id: string;
  readonly planTier: string;
  readonly billingPeriod: string;
  readonly status: string;
  readonly amountCents: number;
  readonly currency: string;
  readonly monthlyCreditGrant: number;
  readonly currentPeriodEnd: string;
}

export interface LedgerEntryDto {
  readonly id: string;
  readonly status: string;
  readonly deltaCredits: number;
  readonly provider: string;
  readonly createdAt: string;
}

export interface IUsageReader {
  getSummary(userId: string): Promise<UsageSummaryDto>;
  getSubscription(userId: string): Promise<SubscriptionDto | null>;
  getLedgerHistory(userId: string, limit: number): Promise<readonly LedgerEntryDto[]>;
}

export function registerUsageRoutes(app: Hono<EdgeEnv>, reader: IUsageReader): void {
  app.get("/api/user/limits", async (c) => {
    const s = await reader.getSummary(getOwnerId(c));
    return jsonResponse(200, {
      planTier: s.planTier,
      freeRunsUsedThisMonth: s.freeRunsUsedThisMonth,
      freeRunsLimit: s.freeRunsLimit,
      availableCredits: s.availableCredits,
    });
  });
  app.get("/api/user/subscription", async (c) => {
    const subscription = await reader.getSubscription(getOwnerId(c));
    return jsonResponse(200, { subscription });
  });
  app.get("/api/usage", async (c) => {
    return jsonResponse(200, await reader.getSummary(getOwnerId(c)));
  });
  app.get("/api/usage/history", async (c) => {
    const rawLimit = Number(c.req.query("limit") ?? "25");
    const limit = Number.isSafeInteger(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 25;
    const entries = await reader.getLedgerHistory(getOwnerId(c), limit);
    return jsonResponse(200, { entries });
  });
}
