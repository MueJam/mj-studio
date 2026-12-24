import type { ILedgerSqlExecutor, WebhookSettlementResult } from "@muejam/db";
import { subscriptions } from "@muejam/db";
import { vi } from "vitest";
import {
  createLedgerTestDb,
  type LedgerTestDb,
  seedUserProject,
} from "../../../../../packages/db/tests/ledger/helpers";
import { loadEdgeSecurityConfig } from "../../../src/auth/config";
import { createEdgeSecurityApp } from "../../../src/middleware/security-pipeline";
import {
  BILLING_PUBLIC_ROUTES,
  type BillingConfig,
  buildPaymobHmacPreimage,
  type CheckoutSession,
  type CheckoutSessionRequest,
  type IBillingAccountReader,
  type IBillingAdapter,
  registerBillingRoutes,
} from "../../../src/routes/billing";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
  TEST_USER_ID,
  type TestClock,
} from "../../security/helpers";

export interface FakeAdapter extends IBillingAdapter {
  readonly calls: CheckoutSessionRequest[];
  response: CheckoutSession | Error;
}

export function createFakeAdapter(): FakeAdapter {
  const calls: CheckoutSessionRequest[] = [];
  const adapter: FakeAdapter = {
    calls,
    response: {
      id: "987654",
      url: "https://accept.paymob.com/api/acceptance/iframes/123456?payment_token=tok_test",
    },
    async createCheckoutSession(input) {
      calls.push(input);
      if (adapter.response instanceof Error) throw adapter.response;
      return adapter.response;
    },
  };
  return adapter;
}

export function createFakeAccountReader(hasPaid = false) {
  const hasLivePaidSubscription = vi.fn(async () => hasPaid);
  return { hasLivePaidSubscription } satisfies IBillingAccountReader;
}

export function createFakeLedgerExecutor(
  result: WebhookSettlementResult = {
    ok: true,
    reason: "processed",
    ledgerId: "00000000-0000-4000-8000-000000000099",
    availableAfter: 200,
    creditsApplied: 200,
    idempotentReplay: false,
  },
) {
  const query = vi.fn(async () => [
    {
      ok: result.ok,
      reason: result.reason,
      ledger_id: result.ledgerId,
      available_after: String(result.availableAfter),
      credits_applied: String(result.creditsApplied),
      idempotent_replay: result.idempotentReplay,
    },
  ]);
  const executor: ILedgerSqlExecutor = {
    query: query as unknown as ILedgerSqlExecutor["query"],
  };
  return { executor, query };
}

export function createBillingConfig(overrides: Partial<BillingConfig> = {}): BillingConfig {
  return {
    appOrigin: TEST_APP_ORIGIN,
    paymobApiKey: "pm_test_api_key",
    paymobHmacSecret: "pm_test_hmac_secret_value",
    paymobIntegrationId: 1001,
    paymobWalletIntegrationId: 2002,
    paymobIframeId: "123456",
    ...overrides,
  };
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signPaymobObject(
  secret: string,
  obj: Readonly<Record<string, unknown>>,
): Promise<string> {
  const preimage = buildPaymobHmacPreimage(obj);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(preimage));
  return toHex(new Uint8Array(sig));
}

export function buildPaymobTxObj(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 550011,
    amount_cents: 25_000,
    created_at: "2026-12-24T12:00:00.000000",
    currency: "EGP",
    error_occured: false,
    has_parent_transaction: false,
    integration_id: 1001,
    is_3d_secure: true,
    is_auth: false,
    is_capture: false,
    is_refunded: false,
    is_standalone_payment: true,
    is_voided: false,
    order: { id: 998877, merchant_order_id: `mjs|${TEST_USER_ID}|topup_200|abc` },
    owner: 42,
    pending: false,
    source_data: { pan: "2346", sub_type: "MasterCard", type: "card" },
    success: true,
    payment_key_claims: {
      extra: {
        user_id: TEST_USER_ID,
        product_key: "topup_200",
        event_kind: "topup_pack",
        billing_period: "monthly",
      },
    },
    ...overrides,
  };
}

export async function buildBillingTestApp(
  options: {
    readonly adapter?: FakeAdapter | IBillingAdapter;
    readonly accountReader?: IBillingAccountReader;
    readonly ledgerExecutor?: ILedgerSqlExecutor;
    readonly config?: BillingConfig;
    readonly omitPublicWebhook?: boolean;
  } = {},
) {
  const clock = createTestClock(Date.UTC(2026, 11, 24, 12, 0, 0));
  const securityConfig = loadEdgeSecurityConfig(createTestEnv());
  const config = options.config ?? createBillingConfig();
  const adapter = options.adapter ?? createFakeAdapter();
  const accountReader = options.accountReader ?? createFakeAccountReader(false);
  const ledger =
    options.ledgerExecutor !== undefined
      ? { executor: options.ledgerExecutor, query: vi.fn() }
      : createFakeLedgerExecutor();
  const app = createEdgeSecurityApp({
    config: securityConfig,
    nowFn: clock.now,
    extraPublicRoutes: options.omitPublicWebhook ? [] : BILLING_PUBLIC_ROUTES,
  });
  registerBillingRoutes(app, {
    config,
    adapter,
    accountReader,
    ledgerExecutor: ledger.executor,
    nowFn: clock.now,
  });
  const cookie = await createAccessCookieHeader(securityConfig, {
    sub: TEST_USER_ID,
    nowMs: clock.now(),
  });
  return { app, clock, config, adapter, accountReader, ledger, cookie };
}

export function webhookRequest(rawBody: string, hmacHex: string): Request {
  return new Request(
    `${TEST_APP_ORIGIN}/api/payments/paymob-callback?hmac=${encodeURIComponent(hmacHex)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: rawBody,
    },
  );
}

export async function seedActiveSubscription(
  ctx: LedgerTestDb,
  userId: string,
  clock: TestClock,
): Promise<void> {
  await ctx.db.insert(subscriptions).values({
    userId,
    provider: "paymob",
    providerSubscriptionId: `pm_sub_${userId.slice(0, 8)}`,
    planTier: "pro",
    billingPeriod: "monthly",
    amountCents: 99_900,
    currency: "EGP",
    monthlyCreditGrant: 750,
    rolloverCapCredits: 1500,
    status: "active",
    currentPeriodStart: new Date(clock.now() - 86_400_000),
    currentPeriodEnd: new Date(clock.now() + 86_400_000),
  });
}

export { createLedgerTestDb, seedUserProject };
