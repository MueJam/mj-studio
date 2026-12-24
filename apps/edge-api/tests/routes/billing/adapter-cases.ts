import { describe, expect, it } from "vitest";
import {
  assertPaymobCheckoutUrl,
  createPaymobBillingAdapter,
  getBillingProduct,
  loadBillingConfig,
} from "../../../src/routes/billing";
import { createBillingConfig } from "./helpers";

function createMockPaymobFetch(
  routes: Readonly<Record<string, unknown>>,
  seenUrls?: string[],
): typeof fetch {
  return async (input) => {
    const url = typeof input === "string" ? input : input.toString();
    seenUrls?.push(url);
    const match = Object.entries(routes).find(([suffix]) => url.endsWith(suffix));
    return match !== undefined
      ? Response.json(match[1])
      : new Response("unexpected", { status: 404 });
  };
}

describe("Paymob checkout adapter and billing config", () => {
  it("validates required Paymob env vars and pins APP_ORIGIN", () => {
    const cfg = loadBillingConfig({
      APP_ORIGIN: "https://muejam.test",
      PAYMOB_API_KEY: "pm_key",
      PAYMOB_HMAC_SECRET: "pm_hmac",
      PAYMOB_INTEGRATION_ID: "1234",
      PAYMOB_WALLET_INTEGRATION_ID: "5678",
      PAYMOB_IFRAME_ID: "9999",
    });
    expect(cfg.paymobIntegrationId).toBe(1234);
    expect(cfg.paymobWalletIntegrationId).toBe(5678);
    expect(cfg.paymobIframeId).toBe("9999");
    expect(() => loadBillingConfig({ APP_ORIGIN: "https://muejam.test" })).toThrow();
  });

  it("executes 3-step Paymob card checkout via allowlisted accept.paymob.com egress", async () => {
    const seenUrls: string[] = [];
    const adapter = createPaymobBillingAdapter({
      config: createBillingConfig(),
      fetchFn: createMockPaymobFetch(
        {
          "/auth/tokens": { token: "auth_tok_1" },
          "/ecommerce/orders": { id: 424242 },
          "/acceptance/payment_keys": { token: "pay_tok_xyz" },
        },
        seenUrls,
      ),
    });
    const product = getBillingProduct("pro_monthly");
    if (product === null) throw new Error("missing pro_monthly");
    const session = await adapter.createCheckoutSession({
      userId: "11111111-1111-4111-8111-111111111111",
      product,
      paymentMethod: "card",
      successUrl: "https://muejam.test/billing/success",
      cancelUrl: "https://muejam.test/billing/cancel",
    });
    expect(seenUrls).toEqual([
      "https://accept.paymob.com/api/auth/tokens",
      "https://accept.paymob.com/api/ecommerce/orders",
      "https://accept.paymob.com/api/acceptance/payment_keys",
    ]);
    expect(session.id).toBe("424242");
    expect(session.url).toBe(
      "https://accept.paymob.com/api/acceptance/iframes/123456?payment_token=pay_tok_xyz",
    );
  });

  it("executes Paymob mobile wallet checkout and validates redirect URL host", async () => {
    const adapter = createPaymobBillingAdapter({
      config: createBillingConfig(),
      fetchFn: createMockPaymobFetch({
        "/auth/tokens": { token: "auth_tok_w" },
        "/ecommerce/orders": { id: 777 },
        "/acceptance/payment_keys": { token: "pay_w" },
        "/acceptance/payments/pay": {
          redirect_url: "https://accept.paymob.com/api/acceptance/wallet/go",
        },
      }),
    });
    const product = getBillingProduct("topup_200");
    if (product === null) throw new Error("missing topup_200");
    const session = await adapter.createCheckoutSession({
      userId: "11111111-1111-4111-8111-111111111111",
      product,
      paymentMethod: "wallet",
      walletPhone: "01012345678",
      successUrl: "https://muejam.test/billing/success",
      cancelUrl: "https://muejam.test/billing/cancel",
    });
    expect(session.url).toBe("https://accept.paymob.com/api/acceptance/wallet/go");
  });

  it("rejects untrusted non-Paymob checkout URLs", () => {
    expect(() => assertPaymobCheckoutUrl("https://evil.example/pay")).toThrow();
    expect(() => assertPaymobCheckoutUrl("http://accept.paymob.com/pay")).toThrow();
    expect(() => assertPaymobCheckoutUrl("https://checkout.stripe.com/pay")).toThrow();
  });
});
