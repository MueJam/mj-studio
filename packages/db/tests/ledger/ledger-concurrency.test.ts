import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { reserveCredits, settleBillingWebhook } from "../../src/ledger/service";
import {
  createLedgerTestDb,
  getWalletAndLedgerSum,
  type LedgerTestDb,
  seedUserProject,
} from "./helpers";

describe("atomic billing concurrency races (50 webhooks / 20 jobs)", () => {
  let ctx: LedgerTestDb;

  beforeAll(async () => {
    ctx = await createLedgerTestDb();
  });

  afterAll(async () => {
    await ctx.close();
  });

  it("50 parallel identical webhooks credit exactly once", async () => {
    const u = await seedUserProject(ctx, "race-webhook@example.com");

    const results = await Promise.all(
      Array.from({ length: 50 }, () =>
        settleBillingWebhook(ctx.executor, {
          userId: u.userId,
          provider: "stripe",
          providerTxId: "evt_race_once",
          eventKind: "subscription_grant",
          expectedAmountCents: 1900,
          actualAmountCents: 1900,
          expectedCurrency: "USD",
          actualCurrency: "USD",
          expectedPeriod: "monthly",
          actualPeriod: "monthly",
          creditGrant: 250,
        }),
      ),
    );

    const freshCredits = results.filter((r) => r.ok && !r.idempotentReplay);
    const replays = results.filter((r) => r.ok && r.idempotentReplay);
    expect(freshCredits.length).toBe(1);
    expect(replays.length).toBe(49);

    const inv = await getWalletAndLedgerSum(ctx, u.userId);
    expect(inv).toEqual({ available: 250, reserved: 0, ledgerSum: 250 });
  });

  it("20 parallel 10-credit job reservations against a 50-credit wallet never overdraft", async () => {
    const u = await seedUserProject(ctx, "race-jobs@example.com");
    await settleBillingWebhook(ctx.executor, {
      userId: u.userId,
      provider: "stripe",
      providerTxId: "evt_race_seed",
      eventKind: "subscription_grant",
      expectedAmountCents: 1900,
      actualAmountCents: 1900,
      expectedCurrency: "USD",
      actualCurrency: "USD",
      expectedPeriod: "monthly",
      actualPeriod: "monthly",
      creditGrant: 50,
    });

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, idx) =>
        reserveCredits(ctx.executor, {
          userId: u.userId,
          jobId: `race-job-${idx}`,
          credits: 10,
        }),
      ),
    );

    const succeeded = results.filter((r) => r.ok);
    const denied = results.filter((r) => !r.ok && r.reason === "insufficient_credits");
    expect(succeeded.length).toBe(5);
    expect(denied.length).toBe(15);

    const inv = await getWalletAndLedgerSum(ctx, u.userId);
    expect(inv).toEqual({ available: 0, reserved: 50, ledgerSum: 0 });
  });

  it("rejects cross-tenant webhook key collisions without leaking ledger_id", async () => {
    const owner = await seedUserProject(ctx, "wh-owner@example.com");
    const attacker = await seedUserProject(ctx, "wh-attacker@example.com");
    const first = await settleBillingWebhook(ctx.executor, {
      userId: owner.userId,
      provider: "stripe",
      providerTxId: "evt_cross_tenant_1",
      eventKind: "subscription_grant",
      expectedAmountCents: 1900,
      actualAmountCents: 1900,
      expectedCurrency: "USD",
      actualCurrency: "USD",
      expectedPeriod: "monthly",
      actualPeriod: "monthly",
      creditGrant: 250,
    });
    expect(first.ok).toBe(true);
    expect(first.ledgerId).not.toBeNull();

    const hijack = await settleBillingWebhook(ctx.executor, {
      userId: attacker.userId,
      provider: "stripe",
      providerTxId: "evt_cross_tenant_1",
      eventKind: "subscription_grant",
      expectedAmountCents: 1900,
      actualAmountCents: 1900,
      expectedCurrency: "USD",
      actualCurrency: "USD",
      expectedPeriod: "monthly",
      actualPeriod: "monthly",
      creditGrant: 250,
    });
    expect(hijack).toMatchObject({
      ok: false,
      reason: "idempotency_mismatch",
      ledgerId: null,
      creditsApplied: 0,
      idempotentReplay: false,
    });
  });
});
