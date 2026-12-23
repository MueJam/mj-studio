import type { MuejamDatabase } from "@muejam/db";
import { describe, expect, it } from "vitest";
import {
  createDrizzleBillingAccountReader,
  createStripeBillingAdapter,
} from "../../../src/routes/billing";
import { TEST_APP_ORIGIN, TEST_USER_ID } from "../../security/helpers";
import {
  buildBillingTestApp,
  createBillingTestDb,
  createFakeLedgerExecutor,
  createSignatureHeader,
  postWebhook,
  seedFreeUser,
  seedPaidUser,
} from "./helpers";

const SECRET = "whsec_test_billing_secret";

describe("additional billing mapping, reader, and URL guards", () => {
  it("maps paid subscription checkout sessions to subscription_grant settlement", async () => {
    const ledger = createFakeLedgerExecutor();
    const nowMs = 1_700_000_000_000;
    const ctx = await buildBillingTestApp({ ledgerExecutor: ledger.executor, nowMs });
    const raw = JSON.stringify({
      id: "evt_sub_1",
      type: "checkout.session.completed",
      data: {
        object: {
          mode: "subscription",
          payment_status: "paid",
          amount_total: 1900,
          currency: "usd",
          metadata: {
            user_id: TEST_USER_ID,
            product_key: "creator_monthly",
            event_kind: "subscription_grant",
            billing_period: "monthly",
          },
        },
      },
    });
    const response = await postWebhook(
      ctx.app,
      raw,
      await createSignatureHeader(SECRET, Math.floor(nowMs / 1_000), raw),
    );
    expect(response.status).toBe(200);
    expect(ledger.query).toHaveBeenCalledTimes(1);
  });

  it("Drizzle account reader mirrors the live paid SQL predicate", async () => {
    const dbCtx = await createBillingTestDb();
    try {
      const paid = await seedPaidUser(dbCtx, "reader-paid@example.com");
      const free = await seedFreeUser(dbCtx, "reader-free@example.com");
      const reader = createDrizzleBillingAccountReader(dbCtx.db as unknown as MuejamDatabase);
      expect(await reader.hasLivePaidSubscription(paid.userId, Date.now())).toBe(true);
      expect(await reader.hasLivePaidSubscription(free.userId, Date.now())).toBe(false);
      expect(await reader.hasLivePaidSubscription(paid.userId, Date.now() + 31 * 86_400_000)).toBe(
        false,
      );
    } finally {
      await dbCtx.close();
    }
  }, 30_000);

  it("rejects checkout URLs with non-default ports or credentials", async () => {
    const badUrls = [
      "https://checkout.stripe.com:8443/c/pay/cs_test",
      "https://user:pass@checkout.stripe.com/c/pay/cs_test",
      "http://checkout.stripe.com/c/pay/cs_test",
    ];
    for (const url of badUrls) {
      const adapter = createStripeBillingAdapter({
        secretKey: "sk_test",
        fetchFn: (async () =>
          new Response(JSON.stringify({ id: "cs_bad", url }), {
            status: 200,
            headers: { "content-type": "application/json" },
          })) as unknown as typeof fetch,
      });
      await expect(
        adapter.createCheckoutSession({
          userId: TEST_USER_ID,
          product: (await import("../../../src/routes/billing")).BILLING_PRODUCTS.topup_200,
          successUrl: `${TEST_APP_ORIGIN}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
          cancelUrl: `${TEST_APP_ORIGIN}/billing/cancel`,
        }),
        url,
      ).rejects.toThrow();
    }
  });
});
