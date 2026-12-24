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

export interface UserPaymentRecordDto {
  readonly id: string;
  readonly provider: string;
  readonly providerTxId: string;
  readonly status: string;
  readonly amountCents: number | null;
  readonly currency: string | null;
  readonly deltaCredits: number;
  readonly createdAt: string;
}

export interface UserManualPaymentSessionDto {
  readonly id: string;
  readonly planTier: string;
  readonly billingPeriod: string;
  readonly amountCents: number;
  readonly currency: string;
  readonly status: "pending" | "approved" | "rejected";
  readonly referenceNote: string;
  readonly reviewNote: string | null;
  readonly reviewedAt: string | null;
  readonly createdAt: string;
}

export interface UserPaymentsDto {
  readonly payments: readonly UserPaymentRecordDto[];
  readonly manualSessions: readonly UserManualPaymentSessionDto[];
}

export interface SharedWalletDto {
  readonly available: number;
  readonly reserved: number;
  readonly currency: string;
  readonly planTier: string;
  readonly updatedAt: string;
}

export interface IUsageReader {
  getSummary(userId: string): Promise<UsageSummaryDto>;
  getSubscription(userId: string): Promise<SubscriptionDto | null>;
  getLedgerHistory(userId: string, limit: number): Promise<readonly LedgerEntryDto[]>;
  listPayments?(userId: string, limit: number): Promise<UserPaymentsDto>;
  getSharedWallet?(userId: string): Promise<SharedWalletDto>;
}

function parseBoundedLimit(raw: string | undefined): number {
  const parsed = Number(raw ?? "25");
  return Number.isSafeInteger(parsed) ? Math.min(100, Math.max(1, parsed)) : 25;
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
    const limit = parseBoundedLimit(c.req.query("limit"));
    const entries = await reader.getLedgerHistory(getOwnerId(c), limit);
    return jsonResponse(200, { entries });
  });
  app.get("/api/user/payments", async (c) => {
    const ownerId = getOwnerId(c);
    const limit = parseBoundedLimit(c.req.query("limit"));
    if (reader.listPayments === undefined) {
      return jsonResponse(200, { payments: [], manualSessions: [] });
    }
    return jsonResponse(200, await reader.listPayments(ownerId, limit));
  });
  app.get("/api/user/shared-wallet", async (c) => {
    const ownerId = getOwnerId(c);
    if (reader.getSharedWallet !== undefined) {
      return jsonResponse(200, await reader.getSharedWallet(ownerId));
    }
    const summary = await reader.getSummary(ownerId);
    return jsonResponse(200, {
      available: summary.availableCredits,
      reserved: summary.reservedCredits,
      currency: "EGP",
      planTier: summary.planTier,
      updatedAt: new Date(0).toISOString(),
    });
  });
}
