import { afterEach, describe, expect, it, vi } from "vitest";
import type { LedgerTestDb } from "../../../../../packages/db/tests/ledger/helpers";
import {
  buildBillingTestApp,
  buildPaymobTxObj,
  createLedgerTestDb,
  seedUserProject,
  signPaymobObject,
  webhookRequest,
} from "./helpers";

let dbCtx: LedgerTestDb | null = null;

afterEach(async () => {
  vi.restoreAllMocks();
  await dbCtx?.close();
  dbCtx = null;
});

describe("POST /api/payments/paymob-callback HMAC-SHA512 & atomic single-credit settlement", () => {
  it("rejects invalid HMAC signatures and never logs PAN or preimage", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { app, config, ledger } = await buildBillingTestApp();
    const obj = buildPaymobTxObj({ source_data: { pan: "9988", sub_type: "Visa", type: "card" } });
    const rawBody = JSON.stringify({ type: "TRANSACTION", obj });

    const bad = await app.fetch(webhookRequest(rawBody, "0".repeat(128)));
    expect(bad.status).toBe(400);
    expect(ledger.query).not.toHaveBeenCalled();

    const validHmac = await signPaymobObject(config.paymobHmacSecret, obj);
    const ok = await app.fetch(webhookRequest(rawBody, validHmac));
    expect(ok.status).toBe(200);
    expect(ledger.query).toHaveBeenCalledTimes(1);

    const allLogs = [...logSpy.mock.calls, ...warnSpy.mock.calls, ...errSpy.mock.calls]
      .flat()
      .join(" ");
    expect(allLogs).not.toContain("9988");
    expect(allLogs).not.toContain(config.paymobHmacSecret);
  });

  it("credits wallet exactly once across concurrent duplicate Paymob callbacks (PGlite PL/pgSQL)", async () => {
    dbCtx = await createLedgerTestDb();
    const seeded = await seedUserProject(dbCtx, "paymob-race@muejam.test");
    const { app, config } = await buildBillingTestApp({
      ledgerExecutor: dbCtx.executor,
    });
    const obj = buildPaymobTxObj({
      id: 778899,
      amount_cents: 99_900,
      order: { id: 123123, merchant_order_id: `mjs|${seeded.userId}|pro_monthly|race` },
      payment_key_claims: {
        extra: {
          user_id: seeded.userId,
          product_key: "pro_monthly",
          event_kind: "subscription_grant",
          billing_period: "monthly",
        },
      },
    });
    const rawBody = JSON.stringify({ type: "TRANSACTION", obj });
    const hmac = await signPaymobObject(config.paymobHmacSecret, obj);

    const [r1, r2, r3] = await Promise.all([
      app.fetch(webhookRequest(rawBody, hmac)),
      app.fetch(webhookRequest(rawBody, hmac)),
      app.fetch(webhookRequest(rawBody, hmac)),
    ]);
    expect([r1.status, r2.status, r3.status]).toEqual([200, 200, 200]);

    const walletRows = await dbCtx.pg.query<{ available: string }>(
      "SELECT available FROM user_wallets WHERE user_id = $1",
      [seeded.userId],
    );
    expect(Number(walletRows.rows[0]?.available ?? -1)).toBe(750);

    const ledgerRows = await dbCtx.pg.query<{ cnt: string }>(
      "SELECT COUNT(*)::text AS cnt FROM credit_ledger WHERE provider = 'paymob' AND provider_tx_id = '778899'",
    );
    expect(Number(ledgerRows.rows[0]?.cnt ?? -1)).toBe(1);
  });
});
