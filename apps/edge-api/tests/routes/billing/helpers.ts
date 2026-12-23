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
    response: { id: "cs_test_123", url: "https://checkout.stripe.com/c/pay/cs_test_123" },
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

export function createBillingConfig(overrides: Record<string, string> = {}): BillingConfig {
  return {
    appOrigin: TEST_APP_ORIGIN,
    stripeSecretKey: "sk_test_billing_secret",
    stripeWebhookSecret: "whsec_test_billing_secret",
    webhookToleranceSec: 300,
    ...overrides,
  };
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function signStripePayload(
  secret: string,
  timestampSec: number,
  rawBody: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const payload = new TextEncoder().encode(`${timestampSec}.${rawBody}`);
  return toHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, payload)));
}

export async function createSignatureHeader(
  secret: string,
  timestampSec: number,
  rawBody: string,
): Promise<string> {
  const signature = await signStripePayload(secret, timestampSec, rawBody);
  return `t=${timestampSec},v1=${signature}`;
}

export async function buildBillingTestApp(
  options: {
    readonly adapter?: FakeAdapter | IBillingAdapter;
    readonly accountReader?: IBillingAccountReader;
    readonly ledgerExecutor?: ILedgerSqlExecutor;
    readonly config?: BillingConfig;
    readonly nowMs?: number;
    readonly omitPublicWebhook?: boolean;
  } = {},
) {
  const clock: TestClock = createTestClock(options.nowMs);
  const securityConfig = loadEdgeSecurityConfig(createTestEnv());
  const config = options.config ?? createBillingConfig();
  const adapter = options.adapter ?? createFakeAdapter();
  const accountReader = options.accountReader ?? createFakeAccountReader(false);
  const ledgerExecutor = options.ledgerExecutor ?? createFakeLedgerExecutor().executor;
  const app = createEdgeSecurityApp({
    config: securityConfig,
    nowFn: clock.now,
    extraPublicRoutes: options.omitPublicWebhook ? [] : BILLING_PUBLIC_ROUTES,
  });
  registerBillingRoutes(app, { config, adapter, accountReader, ledgerExecutor, nowFn: clock.now });
  const cookie = await createAccessCookieHeader(securityConfig, { nowMs: clock.now() });
  return { app, clock, config, securityConfig, adapter, accountReader, ledgerExecutor, cookie };
}

export async function postCheckout(
  app: Awaited<ReturnType<typeof buildBillingTestApp>>["app"],
  cookie: string,
  body: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  return await app.fetch(
    new Request(`${TEST_APP_ORIGIN}/api/billing/checkout`, {
      method: "POST",
      headers: {
        cookie,
        origin: TEST_APP_ORIGIN,
        "content-type": "application/json",
        ...headers,
      },
      body,
    }),
  );
}

export async function postWebhook(
  app: Awaited<ReturnType<typeof buildBillingTestApp>>["app"],
  rawBody: string,
  stripeSignature: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  return await app.fetch(
    new Request(`${TEST_APP_ORIGIN}/api/billing/webhook`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "stripe-signature": stripeSignature,
        ...headers,
      },
      body: rawBody,
    }),
  );
}

export function topupEventBody(
  overrides: {
    readonly id?: string;
    readonly userId?: string;
    readonly productKey?: string;
    readonly eventKind?: string;
    readonly billingPeriod?: string;
    readonly amountTotal?: number;
    readonly currency?: string;
    readonly paymentStatus?: string;
    readonly metadata?: Record<string, string>;
  } = {},
): string {
  const metadata = overrides.metadata ?? {
    user_id: overrides.userId ?? TEST_USER_ID,
    product_key: overrides.productKey ?? "topup_200",
    event_kind: overrides.eventKind ?? "topup_pack",
    billing_period: overrides.billingPeriod ?? "monthly",
  };
  return JSON.stringify({
    id: overrides.id ?? "evt_test_topup_1",
    type: "checkout.session.completed",
    data: {
      object: {
        mode: "payment",
        payment_status: overrides.paymentStatus ?? "paid",
        amount_total: overrides.amountTotal ?? 1200,
        currency: overrides.currency ?? "usd",
        client_reference_id: overrides.userId ?? TEST_USER_ID,
        metadata,
      },
    },
  });
}

export async function seedFreeUser(ctx: LedgerTestDb, email: string): Promise<{ userId: string }> {
  const seeded = await seedUserProject(ctx, email);
  return { userId: seeded.userId };
}

export async function seedPaidUser(ctx: LedgerTestDb, email: string): Promise<{ userId: string }> {
  const seeded = await seedUserProject(ctx, email);
  const nowMs = Date.now();
  await ctx.db.insert(subscriptions).values({
    userId: seeded.userId,
    planTier: "creator",
    billingPeriod: "monthly",
    status: "active",
    provider: "stripe",
    providerSubscriptionId: `sub_${seeded.userId}`,
    monthlyCreditGrant: 250,
    rolloverCapCredits: 500,
    amountCents: 1900,
    currency: "USD",
    currentPeriodStart: new Date(nowMs - 60_000),
    currentPeriodEnd: new Date(nowMs + 30 * 86_400_000),
  });
  return { userId: seeded.userId };
}

export { createLedgerTestDb as createBillingTestDb };
