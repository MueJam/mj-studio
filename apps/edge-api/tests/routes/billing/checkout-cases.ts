import { describe, expect, it } from "vitest";
import { TEST_APP_ORIGIN, TEST_USER_ID } from "../../security/helpers";
import {
  buildBillingTestApp,
  createFakeAccountReader,
  createFakeAdapter,
  postCheckout,
} from "./helpers";

const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";

describe("POST /api/billing/checkout hosted Stripe Checkout redirect", () => {
  it("creates a hosted session for an active paid subscriber and redirects 303 with pinned literal placeholder URLs", async () => {
    const adapter = createFakeAdapter();
    const accountReader = createFakeAccountReader(true);
    const ctx = await buildBillingTestApp({ adapter, accountReader });
    const response = await postCheckout(
      ctx.app,
      ctx.cookie,
      JSON.stringify({ productKey: "topup_200" }),
    );

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://checkout.stripe.com/c/pay/cs_test_123");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("");
    expect(accountReader.hasLivePaidSubscription).toHaveBeenCalledWith(
      TEST_USER_ID,
      ctx.clock.now(),
    );
    expect(adapter.calls).toHaveLength(1);
    const call = adapter.calls[0];
    expect(call?.userId).toBe(TEST_USER_ID);
    expect(call?.product).toMatchObject({
      productKey: "topup_200",
      eventKind: "topup_pack",
      mode: "payment",
      amountCents: 1200,
      currency: "USD",
      billingPeriod: "monthly",
      creditGrant: 200,
      requiresPaidSubscription: true,
    });
    expect(call?.successUrl).toBe(
      `${TEST_APP_ORIGIN}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
    );
    expect(call?.successUrl).toContain("{CHECKOUT_SESSION_ID}");
    expect(call?.successUrl).not.toContain("%7B");
    expect(call?.cancelUrl).toBe(`${TEST_APP_ORIGIN}/billing/cancel`);
    expect(JSON.stringify(call)).not.toContain("sk_test_billing_secret");
  });

  it("accepts bounded urlencoded full-page form submissions and rejects oversized forms", async () => {
    const adapter = createFakeAdapter();
    const ctx = await buildBillingTestApp({
      adapter,
      accountReader: createFakeAccountReader(true),
    });
    const form = new URLSearchParams({ product_key: "topup_200" }).toString();
    const accepted = await postCheckout(ctx.app, ctx.cookie, form, {
      "content-type": "application/x-www-form-urlencoded",
    });
    expect(accepted.status).toBe(303);
    expect(adapter.calls).toHaveLength(1);

    const oversized = `product_key=topup_200&pad=${"a".repeat(4_096)}`;
    const rejected = await postCheckout(ctx.app, ctx.cookie, oversized, {
      "content-type": "application/x-www-form-urlencoded",
    });
    expect(rejected.status).toBe(413);
    expect(await rejected.json()).toMatchObject({ error: { code: "payload_too_large" } });
    expect(adapter.calls).toHaveLength(1);
  });

  it("rejects unsupported content types, tampered catalog fields, and unknown products before Stripe", async () => {
    const adapter = createFakeAdapter();
    const ctx = await buildBillingTestApp({
      adapter,
      accountReader: createFakeAccountReader(true),
    });
    const textPlain = await postCheckout(ctx.app, ctx.cookie, "product_key=topup_200", {
      "content-type": "text/plain",
    });
    expect(textPlain.status).toBe(415);

    const invalidBodies = [
      JSON.stringify({ productKey: "topup_200", amountCents: 1 }),
      JSON.stringify({ productKey: "topup_200", credits: 999 }),
      JSON.stringify({ productKey: "unknown_pack" }),
      JSON.stringify({ productKey: "topup_200", owner_id: OTHER_USER_ID }),
      "product_key=topup_200&product_key=topup_200",
      "product_key=topup_200&amount_cents=1",
    ];
    for (const body of invalidBodies) {
      const contentType = body.startsWith("{")
        ? "application/json"
        : "application/x-www-form-urlencoded";
      const response = await postCheckout(ctx.app, ctx.cookie, body, {
        "content-type": contentType,
      });
      expect(response.status, body).toBeGreaterThanOrEqual(400);
      expect(response.status, body).toBeLessThan(600);
    }
    expect(adapter.calls).toHaveLength(0);
  });

  it("enforces paid-only top-up eligibility: free users get 403 and Stripe is never called", async () => {
    const adapter = createFakeAdapter();
    const accountReader = createFakeAccountReader(false);
    const ctx = await buildBillingTestApp({ adapter, accountReader });
    const response = await postCheckout(
      ctx.app,
      ctx.cookie,
      JSON.stringify({ productKey: "topup_200" }),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: "paid_subscription_required" },
    });
    expect(adapter.calls).toHaveLength(0);
    expect(accountReader.hasLivePaidSubscription).toHaveBeenCalledTimes(1);

    const subscriptionCheckout = await postCheckout(
      ctx.app,
      ctx.cookie,
      JSON.stringify({ productKey: "creator_monthly" }),
    );
    expect(subscriptionCheckout.status).toBe(303);
    expect(adapter.calls).toHaveLength(1);
    expect(adapter.calls[0]?.product.mode).toBe("subscription");

    const duplicate = await buildBillingTestApp({
      adapter: createFakeAdapter(),
      accountReader: createFakeAccountReader(true),
    });
    const duplicateResponse = await postCheckout(
      duplicate.app,
      duplicate.cookie,
      JSON.stringify({ productKey: "creator_monthly" }),
    );
    expect(duplicateResponse.status).toBe(409);
    expect(await duplicateResponse.json()).toMatchObject({
      error: { code: "subscription_already_active" },
    });
  });

  it("pins return URLs to APP_ORIGIN despite spoofed forwarded headers", async () => {
    const adapter = createFakeAdapter();
    const ctx = await buildBillingTestApp({
      adapter,
      accountReader: createFakeAccountReader(true),
    });
    const response = await postCheckout(
      ctx.app,
      ctx.cookie,
      JSON.stringify({ productKey: "topup_200" }),
      {
        host: "evil.example",
        "x-forwarded-host": "evil.example",
        "x-forwarded-proto": "http",
      },
    );
    expect(response.status).toBe(303);
    expect(adapter.calls[0]?.successUrl.startsWith(TEST_APP_ORIGIN)).toBe(true);
    expect(adapter.calls[0]?.cancelUrl.startsWith(TEST_APP_ORIGIN)).toBe(true);
    expect(adapter.calls[0]?.successUrl).not.toContain("evil.example");
  });

  it("rejects non-Stripe redirect URLs, adapter failures, and unauthenticated or cross-origin requests", async () => {
    const evilAdapter = createFakeAdapter();
    evilAdapter.response = { id: "cs_test_123", url: "https://evil.example/checkout" };
    const evil = await buildBillingTestApp({
      adapter: evilAdapter,
      accountReader: createFakeAccountReader(true),
    });
    const evilResponse = await postCheckout(
      evil.app,
      evil.cookie,
      JSON.stringify({ productKey: "topup_200" }),
    );
    expect(evilResponse.status).toBe(502);
    expect(evilResponse.headers.get("location")).toBeNull();

    const failingAdapter = createFakeAdapter();
    failingAdapter.response = new Error("upstream down");
    const failing = await buildBillingTestApp({
      adapter: failingAdapter,
      accountReader: createFakeAccountReader(true),
    });
    const failingResponse = await postCheckout(
      failing.app,
      failing.cookie,
      JSON.stringify({ productKey: "topup_200" }),
    );
    expect(failingResponse.status).toBe(502);
    expect(await failingResponse.text()).not.toContain("upstream down");

    const unauthenticated = await evil.app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/billing/checkout`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ productKey: "topup_200" }),
      }),
    );
    expect(unauthenticated.status).toBe(401);

    const crossOrigin = await postCheckout(
      evil.app,
      evil.cookie,
      JSON.stringify({ productKey: "topup_200" }),
      { origin: "https://evil.example" },
    );
    expect(crossOrigin.status).toBe(403);
  });
});
