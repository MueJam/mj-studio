import { describe, expect, it } from "vitest";
import { getWalletAndLedgerSum } from "../../../../packages/db/tests/ledger/helpers";
import { computeCentralPaySignatureHex } from "../../src/routes/billing/central-pay";
import { TEST_APP_ORIGIN } from "../security/helpers";
import { authedJson, buildHarness, CENTRAL_SECRET, closeCurrentDb } from "./admin-payments-helpers";

describe("User payments & shared wallet routes", () => {
  it("enforces default-deny auth and strict ownerId isolation", async () => {
    const h = await buildHarness();
    expect((await h.app.fetch(new Request(`${TEST_APP_ORIGIN}/api/user/payments`))).status).toBe(
      401,
    );
    expect(
      (await h.app.fetch(new Request(`${TEST_APP_ORIGIN}/api/user/shared-wallet`))).status,
    ).toBe(401);

    const payA = await h.app.fetch(authedJson("/api/user/payments?limit=10", "GET", h.cookieA));
    expect(payA.status).toBe(200);
    const payABody = (await payA.json()) as { payments: { id: string }[] };
    expect(payABody.payments.map((p) => p.id)).toEqual(["pay-a-1"]);

    const payB = await h.app.fetch(authedJson("/api/user/payments", "GET", h.cookieB));
    expect(payB.status).toBe(200);
    expect(((await payB.json()) as { payments: unknown[] }).payments).toEqual([]);

    const spoof = await h.app.fetch(
      authedJson(`/api/user/shared-wallet?ownerId=${h.userA.userId}`, "GET", h.cookieB),
    );
    expect(spoof.status).toBe(403);

    const walA = await h.app.fetch(authedJson("/api/user/shared-wallet", "GET", h.cookieA));
    expect(walA.status).toBe(200);
    expect(await walA.json()).toMatchObject({
      available: 750,
      reserved: 50,
      currency: "EGP",
      planTier: "pro",
    });
  });
});

describe("Central Pay initiate & HMAC webhook routes", () => {
  it("enforces paid-only top-up gate and initiates valid checkout sessions", async () => {
    const freeH = await buildHarness({ hasPaid: false });
    const blockedTopup = await freeH.app.fetch(
      authedJson("/api/payments/central/initiate", "POST", freeH.cookieA, { sku: "topup_200" }),
    );
    expect(blockedTopup.status).toBe(403);

    const subInit = await freeH.app.fetch(
      authedJson("/api/payments/central/initiate", "POST", freeH.cookieA, {
        sku: "pro_monthly",
        billingPeriod: "monthly",
        currency: "EGP",
      }),
    );
    expect(subInit.status).toBe(201);
    expect(await subInit.json()).toMatchObject({
      sessionId: "cp_sess_pro_monthly",
      checkoutUrl: "https://pay.central.example/checkout/pro_monthly",
    });
    await closeCurrentDb();

    const paidH = await buildHarness({ hasPaid: true });
    const okTopup = await paidH.app.fetch(
      authedJson("/api/payments/central/initiate", "POST", paidH.cookieA, { sku: "topup_200" }),
    );
    expect(okTopup.status).toBe(201);
  });

  it("verifies HMAC-SHA256, rejects tampered signatures with 401, and settles idempotently", async () => {
    const h = await buildHarness();
    const rawBody = JSON.stringify({
      txId: "cp_tx_9001",
      userId: h.userA.userId,
      sku: "pro_monthly",
      status: "paid",
      amountCents: 99_900,
      currency: "EGP",
      billingPeriod: "monthly",
    });
    const rawBytes = new TextEncoder().encode(rawBody);
    const validSig = await computeCentralPaySignatureHex(CENTRAL_SECRET, rawBytes);

    const badSigRes = await h.app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/payments/central/webhook`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-central-signature": `${validSig.slice(0, 62)}00`,
        },
        body: rawBody,
      }),
    );
    expect(badSigRes.status).toBe(401);

    const okRes = await h.app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/payments/central/webhook`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-central-signature": validSig,
        },
        body: rawBody,
      }),
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toMatchObject({ received: true, idempotentReplay: false });
    expect(await getWalletAndLedgerSum(h.dbCtx, h.userA.userId)).toEqual({
      available: 750,
      reserved: 0,
      ledgerSum: 750,
    });

    const replayRes = await h.app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/payments/central/webhook`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-central-signature": `sha256=${validSig}`,
        },
        body: rawBody,
      }),
    );
    expect(replayRes.status).toBe(200);
    expect(await replayRes.json()).toMatchObject({ received: true, idempotentReplay: true });
    expect((await getWalletAndLedgerSum(h.dbCtx, h.userA.userId)).available).toBe(750);
  });
});
