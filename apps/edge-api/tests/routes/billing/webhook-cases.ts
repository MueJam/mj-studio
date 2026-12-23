import { creditLedger, subscriptions, userWallets } from "@muejam/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { LedgerTestDb } from "../../../../../packages/db/tests/ledger/helpers";
import { TEST_USER_ID } from "../../security/helpers";
import {
  buildBillingTestApp,
  createBillingTestDb,
  createFakeLedgerExecutor,
  createSignatureHeader,
  postWebhook,
  seedFreeUser,
  seedPaidUser,
  topupEventBody,
} from "./helpers";

const SECRET = "whsec_test_billing_secret";
const FIXED_NOW_MS = 1_700_000_000_000;
const FIXED_NOW_SEC = Math.floor(FIXED_NOW_MS / 1_000);

function chargeRefundedBody(userId: string, overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id: overrides.id ?? "evt_test_refund_1",
    type: "charge.refunded",
    data: {
      object: {
        amount: overrides.amount ?? 1200,
        amount_refunded: overrides.amount_refunded ?? 1200,
        refunded: overrides.refunded ?? true,
        currency: overrides.currency ?? "usd",
        metadata: overrides.metadata ?? {
          user_id: userId,
          product_key: "topup_200",
          event_kind: "topup_pack",
          billing_period: "monthly",
        },
      },
    },
  });
}

describe("Stripe webhook security, signature and mapping", () => {
  it("rejects invalid signatures, malformed signed events, and non-JSON content types without touching the ledger", async () => {
    const ledger = createFakeLedgerExecutor();
    const ctx = await buildBillingTestApp({
      ledgerExecutor: ledger.executor,
      nowMs: FIXED_NOW_MS,
    });
    const raw = topupEventBody();
    const validHeader = await createSignatureHeader(SECRET, FIXED_NOW_SEC, raw);
    const cases: Array<[string, string, Record<string, string>, number]> = [
      [raw, "t=1,v1=deadbeef", {}, 400],
      [raw, validHeader, { "content-type": "text/plain" }, 415],
      ["{not-json", await createSignatureHeader(SECRET, FIXED_NOW_SEC, "{not-json"), {}, 400],
      [
        JSON.stringify({ id: "evt_missing_data", type: "checkout.session.completed" }),
        await createSignatureHeader(
          SECRET,
          FIXED_NOW_SEC,
          JSON.stringify({ id: "evt_missing_data", type: "checkout.session.completed" }),
        ),
        {},
        400,
      ],
    ];
    for (const [body, header, headers, status] of cases) {
      const response = await postWebhook(ctx.app, body, header, headers);
      expect(response.status, JSON.stringify(headers)).toBe(status);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(ledger.query).not.toHaveBeenCalled();
  });

  it("ignores unsupported events and unpaid checkouts after verifying the signature", async () => {
    const ledger = createFakeLedgerExecutor();
    const ctx = await buildBillingTestApp({
      ledgerExecutor: ledger.executor,
      nowMs: FIXED_NOW_MS,
    });
    const ignoredRaw = JSON.stringify({
      id: "evt_ignored",
      type: "customer.created",
      data: { object: {} },
    });
    const ignoredHeader = await createSignatureHeader(SECRET, FIXED_NOW_SEC, ignoredRaw);
    const ignored = await postWebhook(ctx.app, ignoredRaw, ignoredHeader);
    expect(ignored.status).toBe(200);
    expect(await ignored.json()).toEqual({ received: true, ignored: true });

    const unpaidRaw = topupEventBody({ paymentStatus: "unpaid", id: "evt_unpaid" });
    const unpaid = await postWebhook(
      ctx.app,
      unpaidRaw,
      await createSignatureHeader(SECRET, FIXED_NOW_SEC, unpaidRaw),
    );
    expect(unpaid.status).toBe(200);
    expect(await unpaid.json()).toEqual({ received: true, ignored: true });
    expect(ledger.query).not.toHaveBeenCalled();
  });

  it("requires explicit metadata user_id, product_key, event_kind, and billing_period", async () => {
    const ledger = createFakeLedgerExecutor();
    const ctx = await buildBillingTestApp({
      ledgerExecutor: ledger.executor,
      nowMs: FIXED_NOW_MS,
    });
    const metadata = {
      user_id: TEST_USER_ID,
      product_key: "topup_200",
      event_kind: "topup_pack",
      billing_period: "monthly",
    } as const;
    const badBodies = [
      topupEventBody({
        metadata: { user_id: TEST_USER_ID, product_key: "topup_200", event_kind: "topup_pack" },
      }),
      topupEventBody({
        metadata: { user_id: TEST_USER_ID, product_key: "topup_200", billing_period: "monthly" },
      }),
      topupEventBody({ metadata: { ...metadata, billing_period: "weekly" } }),
      topupEventBody({ metadata: { ...metadata, user_id: "not-a-uuid" } }),
      topupEventBody({ metadata: { ...metadata, product_key: "unknown_pack" } }),
      topupEventBody({ metadata: { ...metadata, event_kind: "subscription_grant" } }),
    ];
    for (const raw of badBodies) {
      const response = await postWebhook(
        ctx.app,
        raw,
        await createSignatureHeader(SECRET, FIXED_NOW_SEC, raw),
      );
      expect(response.status, raw).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "invalid_event" } });
    }
    expect(ledger.query).not.toHaveBeenCalled();
  });

  it("maps ledger rejections to 409 and idempotent replays to 200", async () => {
    const rejected = createFakeLedgerExecutor({
      ok: false,
      reason: "payment_terms_mismatch",
      ledgerId: null,
      availableAfter: 0,
      creditsApplied: 0,
      idempotentReplay: false,
    });
    const ctx = await buildBillingTestApp({
      ledgerExecutor: rejected.executor,
      nowMs: FIXED_NOW_MS,
    });
    const raw = topupEventBody();
    const response = await postWebhook(
      ctx.app,
      raw,
      await createSignatureHeader(SECRET, FIXED_NOW_SEC, raw),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "settlement_rejected" } });
    expect(rejected.query).toHaveBeenCalledTimes(1);

    const replay = createFakeLedgerExecutor({
      ok: true,
      reason: "already_processed",
      ledgerId: "00000000-0000-4000-8000-000000000099",
      availableAfter: 200,
      creditsApplied: 0,
      idempotentReplay: true,
    });
    const replayCtx = await buildBillingTestApp({
      ledgerExecutor: replay.executor,
      nowMs: FIXED_NOW_MS,
    });
    const replayed = await postWebhook(
      replayCtx.app,
      raw,
      await createSignatureHeader(SECRET, FIXED_NOW_SEC, raw),
    );
    expect(replayed.status).toBe(200);
    expect(await replayed.json()).toEqual({ received: true });
  });

  it("requires the webhook public route to be explicitly mounted", async () => {
    const ledger = createFakeLedgerExecutor();
    const ctx = await buildBillingTestApp({
      ledgerExecutor: ledger.executor,
      nowMs: FIXED_NOW_MS,
      omitPublicWebhook: true,
    });
    const raw = topupEventBody();
    const response = await postWebhook(
      ctx.app,
      raw,
      await createSignatureHeader(SECRET, FIXED_NOW_SEC, raw),
    );
    expect(response.status).toBe(401);
    expect(ledger.query).not.toHaveBeenCalled();
  });
});

describe("real PL/pgSQL idempotent settlement, paid-only gate, and refunds", () => {
  let dbCtx: LedgerTestDb;

  beforeAll(async () => {
    dbCtx = await createBillingTestDb();
  });

  afterAll(async () => {
    await dbCtx.close();
  });

  async function sendWebhook(raw: string): Promise<Response> {
    const nowMs = Date.now();
    const ctx = await buildBillingTestApp({
      ledgerExecutor: dbCtx.executor,
      nowMs,
    });
    const header = await createSignatureHeader(SECRET, Math.floor(nowMs / 1_000), raw);
    const consoleSpies = [
      vi.spyOn(console, "log").mockImplementation(() => {}),
      vi.spyOn(console, "warn").mockImplementation(() => {}),
      vi.spyOn(console, "error").mockImplementation(() => {}),
    ];
    try {
      const response = await postWebhook(ctx.app, raw, header);
      for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
      return response;
    } finally {
      for (const spy of consoleSpies) spy.mockRestore();
    }
  }

  it("credits a paid subscriber top-up once, replays idempotently, and never leaks PII", async () => {
    const { userId } = await seedPaidUser(dbCtx, "billing-paid@example.com");
    const raw = JSON.stringify({
      id: "evt_pglite_topup",
      type: "checkout.session.completed",
      data: {
        object: {
          mode: "payment",
          payment_status: "paid",
          amount_total: 1200,
          currency: "usd",
          customer_details: { email: "victim@example.com", card: { last4: "4242" } },
          metadata: {
            user_id: userId,
            product_key: "topup_200",
            event_kind: "topup_pack",
            billing_period: "monthly",
            email: "victim@example.com",
          },
        },
      },
    });
    const response = await sendWebhook(raw);
    expect(response.status).toBe(200);
    const bodyText = await response.text();
    expect(bodyText).not.toContain("victim@example.com");
    expect(bodyText).not.toContain("4242");

    const rows = await dbCtx.db.select().from(creditLedger).where(eq(creditLedger.userId, userId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      provider: "stripe",
      providerTxId: "evt_pglite_topup",
      deltaCredits: 200,
      status: "settled",
    });
    const metadataText = JSON.stringify(rows[0]?.metadataJson);
    expect(metadataText).not.toContain("victim@example.com");
    expect(metadataText).not.toContain("4242");

    const nowMs = Date.now();
    const replayCtx = await buildBillingTestApp({
      ledgerExecutor: dbCtx.executor,
      nowMs,
    });
    const replay = await postWebhook(
      replayCtx.app,
      raw,
      await createSignatureHeader(SECRET, Math.floor(nowMs / 1_000), raw),
    );
    expect(replay.status).toBe(200);
    const rowsAfter = await dbCtx.db
      .select()
      .from(creditLedger)
      .where(eq(creditLedger.userId, userId));
    expect(rowsAfter).toHaveLength(1);
    const wallet = await dbCtx.db.select().from(userWallets).where(eq(userWallets.userId, userId));
    expect(wallet[0]?.available).toBe(200);
  });

  it("rejects free-user top-ups, mismatched amounts, and currency mismatches with zero credits", async () => {
    const free = await seedFreeUser(dbCtx, "billing-free@example.com");
    const freeRaw = topupEventBody({ id: "evt_free_topup", userId: free.userId });
    const freeResult = await sendWebhook(freeRaw);
    expect(freeResult.status).toBe(409);
    const freeRows = await dbCtx.db
      .select()
      .from(creditLedger)
      .where(eq(creditLedger.userId, free.userId));
    expect(freeRows).toHaveLength(0);

    const paid = await seedPaidUser(dbCtx, "billing-mismatch@example.com");
    const amountRaw = topupEventBody({
      id: "evt_mismatch_amount",
      userId: paid.userId,
      amountTotal: 100,
    });
    expect((await sendWebhook(amountRaw)).status).toBe(409);
    const currencyRaw = topupEventBody({
      id: "evt_mismatch_currency",
      userId: paid.userId,
      currency: "eur",
    });
    expect((await sendWebhook(currencyRaw)).status).toBe(409);
    const periodRaw = topupEventBody({
      id: "evt_mismatch_period",
      userId: paid.userId,
      billingPeriod: "annual",
    });
    expect((await sendWebhook(periodRaw)).status).toBe(409);
    const rows = await dbCtx.db
      .select()
      .from(creditLedger)
      .where(eq(creditLedger.userId, paid.userId));
    expect(rows).toHaveLength(0);
  });

  it("ignores partial refunds and settles full refunds only", async () => {
    const { userId } = await seedPaidUser(dbCtx, "billing-refund@example.com");
    const topup = topupEventBody({ id: "evt_refund_base", userId });
    expect((await sendWebhook(topup)).status).toBe(200);

    const partialRaw = chargeRefundedBody(userId, {
      id: "evt_partial_refund",
      amount_refunded: 100,
      refunded: false,
    });
    const partial = await sendWebhook(partialRaw);
    expect(partial.status).toBe(200);
    expect(await partial.json()).toEqual({ received: true, ignored: true });
    const rowsAfterPartial = await dbCtx.db
      .select()
      .from(creditLedger)
      .where(eq(creditLedger.userId, userId));
    expect(rowsAfterPartial).toHaveLength(1);

    const fullRaw = chargeRefundedBody(userId, { id: "evt_full_refund" });
    const full = await sendWebhook(fullRaw);
    expect(full.status).toBe(200);
    const rowsAfterFull = await dbCtx.db
      .select()
      .from(creditLedger)
      .where(eq(creditLedger.userId, userId));
    expect(rowsAfterFull).toHaveLength(2);
    const refundRow = rowsAfterFull.find((row) => row.providerTxId === "evt_full_refund");
    expect(refundRow).toMatchObject({ deltaCredits: -200, status: "refunded" });
    const wallet = await dbCtx.db.select().from(userWallets).where(eq(userWallets.userId, userId));
    expect(wallet[0]?.available).toBe(0);
    const subscriptionsRows = await dbCtx.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, userId));
    expect(subscriptionsRows).toHaveLength(1);
  });
});
