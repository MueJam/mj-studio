import { describe, expect, it, vi } from "vitest";
import {
  BILLING_PRODUCTS,
  createStripeBillingAdapter,
  loadBillingConfig,
} from "../../../src/routes/billing";
import { TEST_APP_ORIGIN, TEST_USER_ID } from "../../security/helpers";
import { createBillingConfig } from "./helpers";

describe("Stripe Checkout adapter and billing config", () => {
  it("validates required Stripe secrets and pins APP_ORIGIN", () => {
    const validEnv = {
      APP_ORIGIN: TEST_APP_ORIGIN,
      STRIPE_SECRET_KEY: "sk_test_billing_secret",
      STRIPE_WEBHOOK_SECRET: "whsec_test_billing_secret",
    };
    const loaded = loadBillingConfig(validEnv);
    expect(loaded.appOrigin).toBe(TEST_APP_ORIGIN);
    expect(loaded.webhookToleranceSec).toBe(300);
    expect(() =>
      loadBillingConfig({ APP_ORIGIN: TEST_APP_ORIGIN, STRIPE_SECRET_KEY: "sk" }),
    ).toThrow();
    expect(() =>
      loadBillingConfig({
        APP_ORIGIN: "https://app.example/path",
        STRIPE_SECRET_KEY: "sk",
        STRIPE_WEBHOOK_SECRET: "whsec",
      }),
    ).toThrow();
  });

  it("calls the allowlisted Stripe API with server form fields and validates checkout host", async () => {
    const fetchFn = vi.fn(
      async (_input: string, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            id: "cs_test_abc",
            url: "https://checkout.stripe.com/c/pay/cs_test_abc",
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
    );
    const adapter = createStripeBillingAdapter({
      secretKey: "sk_test_secret",
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    const product = BILLING_PRODUCTS.topup_200;
    const session = await adapter.createCheckoutSession({
      userId: TEST_USER_ID,
      product,
      successUrl: `${TEST_APP_ORIGIN}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${TEST_APP_ORIGIN}/billing/cancel`,
    });
    expect(session).toEqual({
      id: "cs_test_abc",
      url: "https://checkout.stripe.com/c/pay/cs_test_abc",
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.stripe.com/v1/checkout/sessions");
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("manual");
    const headers = new Headers(init.headers);
    expect(headers.get("authorization")).toBe("Bearer sk_test_secret");
    expect(headers.get("content-type")).toBe("application/x-www-form-urlencoded");
    const form = new URLSearchParams(String(init.body));
    expect(form.get("mode")).toBe("payment");
    expect(form.get("success_url")).toBe(
      `${TEST_APP_ORIGIN}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
    );
    expect(form.get("cancel_url")).toBe(`${TEST_APP_ORIGIN}/billing/cancel`);
    expect(form.get("client_reference_id")).toBe(TEST_USER_ID);
    expect(form.get("line_items[0][price_data][unit_amount]")).toBe("1200");
    expect(form.get("line_items[0][price_data][currency]")).toBe("usd");
    for (const prefix of ["metadata", "payment_intent_data[metadata]"]) {
      expect(form.get(`${prefix}[user_id]`)).toBe(TEST_USER_ID);
      expect(form.get(`${prefix}[product_key]`)).toBe("topup_200");
      expect(form.get(`${prefix}[event_kind]`)).toBe("topup_pack");
      expect(form.get(`${prefix}[billing_period]`)).toBe("monthly");
    }
  });

  it("adds recurring interval and subscription metadata for subscription products", async () => {
    const fetchFn = vi.fn(
      async (_input: string, _init?: RequestInit) =>
        new Response(
          JSON.stringify({ id: "cs_sub_1", url: "https://checkout.stripe.com/c/pay/cs_sub_1" }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
    );
    const adapter = createStripeBillingAdapter({
      secretKey: "sk_test_secret",
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    await adapter.createCheckoutSession({
      userId: TEST_USER_ID,
      product: BILLING_PRODUCTS.creator_monthly,
      successUrl: `${TEST_APP_ORIGIN}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${TEST_APP_ORIGIN}/billing/cancel`,
    });
    const init = fetchFn.mock.calls[0]?.[1] as RequestInit;
    const form = new URLSearchParams(String(init.body));
    expect(form.get("mode")).toBe("subscription");
    expect(form.get("line_items[0][price_data][recurring][interval]")).toBe("month");
    expect(form.get("subscription_data[metadata][product_key]")).toBe("creator_monthly");
  });

  it("rejects non-Stripe checkout URLs and provider failures with typed errors", async () => {
    const badUrl = createStripeBillingAdapter({
      secretKey: "sk_test",
      fetchFn: (async () =>
        new Response(JSON.stringify({ id: "cs_bad", url: "https://evil.example/pay" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })) as unknown as typeof fetch,
    });
    await expect(
      badUrl.createCheckoutSession({
        userId: TEST_USER_ID,
        product: BILLING_PRODUCTS.topup_200,
        successUrl: `${TEST_APP_ORIGIN}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${TEST_APP_ORIGIN}/billing/cancel`,
      }),
    ).rejects.toThrow();

    const failure = createStripeBillingAdapter({
      secretKey: "sk_test",
      fetchFn: (async () => new Response("nope", { status: 500 })) as unknown as typeof fetch,
    });
    await expect(
      failure.createCheckoutSession({
        userId: TEST_USER_ID,
        product: BILLING_PRODUCTS.topup_200,
        successUrl: `${TEST_APP_ORIGIN}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${TEST_APP_ORIGIN}/billing/cancel`,
      }),
    ).rejects.toThrow();
    expect(createBillingConfig().stripeWebhookSecret).toBe("whsec_test_billing_secret");
  });
});
