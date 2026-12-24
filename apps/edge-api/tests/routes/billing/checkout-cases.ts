import { describe, expect, it } from "vitest";
import { TEST_APP_ORIGIN } from "../../security/helpers";
import { buildBillingTestApp, createFakeAccountReader, createFakeAdapter } from "./helpers";

describe("POST /api/payments/paymob & /api/billing/checkout", () => {
  it("redirects with 303 to trusted Paymob iframe URL using authoritative EGP pricing", async () => {
    const adapter = createFakeAdapter();
    const { app, cookie } = await buildBillingTestApp({ adapter });
    const response = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/payments/paymob`, {
        method: "POST",
        headers: {
          cookie,
          origin: TEST_APP_ORIGIN,
          "content-type": "application/json",
        },
        body: JSON.stringify({ productKey: "pro_monthly", paymentMethod: "card" }),
      }),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toContain("https://accept.paymob.com/");
    expect(adapter.calls[0]?.product.currency).toBe("EGP");
    expect(adapter.calls[0]?.product.amountCents).toBe(99_900);
  });

  it("rejects tampered price fields, missing wallet phone, and free-tier top-ups", async () => {
    const adapter = createFakeAdapter();
    const { app, cookie } = await buildBillingTestApp({
      adapter,
      accountReader: createFakeAccountReader(false),
    });

    const tampered = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/billing/checkout`, {
        method: "POST",
        headers: { cookie, origin: TEST_APP_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ productKey: "pro_monthly", amountCents: 1 }),
      }),
    );
    expect(tampered.status).toBe(400);

    const noPhone = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/payments/paymob`, {
        method: "POST",
        headers: { cookie, origin: TEST_APP_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ productKey: "pro_monthly", paymentMethod: "wallet" }),
      }),
    );
    expect(noPhone.status).toBe(400);

    const freeTopup = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/payments/paymob`, {
        method: "POST",
        headers: { cookie, origin: TEST_APP_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ productKey: "topup_200", paymentMethod: "card" }),
      }),
    );
    expect(freeTopup.status).toBe(403);
    expect(adapter.calls).toHaveLength(0);
  });
});
