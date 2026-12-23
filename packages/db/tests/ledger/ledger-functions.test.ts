import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  releaseExpiredReservations,
  reserveCredits,
  settleBillingWebhook,
  settleOrReleaseCredits,
} from "../../src/ledger/service";
import { aiJobs, creditLedger, subscriptions } from "../../src/schema";
import {
  createLedgerTestDb,
  getWalletAndLedgerSum,
  type LedgerTestDb,
  mustFirst,
  seedUserProject,
} from "./helpers";

describe("PL/pgSQL atomic wallet & webhook functions (T-025)", () => {
  let ctx: LedgerTestDb;

  beforeAll(async () => {
    ctx = await createLedgerTestDb();
  });

  afterAll(async () => {
    await ctx.close();
  });

  it("handles reserve, idempotent replay, mismatch, partial/full settle, release, and conservation", async () => {
    const u1 = await seedUserProject(ctx, "ledger-flow@example.com");
    const u2 = await seedUserProject(ctx, "ledger-other@example.com");

    // Seed 100 credits via verified webhook.
    const grant = await settleBillingWebhook(ctx.executor, {
      userId: u1.userId,
      provider: "stripe",
      providerTxId: "evt_grant_1",
      eventKind: "subscription_grant",
      expectedAmountCents: 1900,
      actualAmountCents: 1900,
      expectedCurrency: "USD",
      actualCurrency: "USD",
      expectedPeriod: "monthly",
      actualPeriod: "monthly",
      creditGrant: 100,
    });
    expect(grant.ok).toBe(true);
    expect(grant.availableAfter).toBe(100);

    // Reserve 40 credits, replay cleanly, reject mismatched amount.
    const r1 = await reserveCredits(ctx.executor, {
      userId: u1.userId,
      jobId: "job-a",
      credits: 40,
    });
    expect(r1).toMatchObject({
      ok: true,
      availableAfter: 60,
      reservedAfter: 40,
      idempotentReplay: false,
    });
    const rReplay = await reserveCredits(ctx.executor, {
      userId: u1.userId,
      jobId: "job-a",
      credits: 40,
    });
    expect(rReplay).toMatchObject({ ok: true, ledgerId: r1.ledgerId, idempotentReplay: true });
    const rMismatch = await reserveCredits(ctx.executor, {
      userId: u1.userId,
      jobId: "job-a",
      credits: 30,
    });
    expect(rMismatch).toMatchObject({ ok: false, reason: "idempotency_mismatch" });

    // Insufficient credits leaves wallet unchanged.
    const rFail = await reserveCredits(ctx.executor, {
      userId: u1.userId,
      jobId: "job-big",
      credits: 70,
    });
    expect(rFail).toMatchObject({
      ok: false,
      reason: "insufficient_credits",
      availableAfter: 60,
      reservedAfter: 40,
    });

    // Cross-tenant settle rejected.
    const cross = await settleOrReleaseCredits(ctx.executor, {
      userId: u2.userId,
      jobId: "job-a",
      action: "settle",
    });
    expect(cross).toMatchObject({ ok: false, reason: "reservation_not_found" });

    // Partial settle (actual = 15 => refund 25), replay ok, mismatch rejected, opposite rejected.
    const s1 = await settleOrReleaseCredits(ctx.executor, {
      userId: u1.userId,
      jobId: "job-a",
      action: "settle",
      actualCredits: 15,
    });
    expect(s1).toMatchObject({
      ok: true,
      availableAfter: 85,
      reservedAfter: 0,
      idempotentReplay: false,
    });
    const sReplay = await settleOrReleaseCredits(ctx.executor, {
      userId: u1.userId,
      jobId: "job-a",
      action: "settle",
      actualCredits: 15,
    });
    expect(sReplay).toMatchObject({ ok: true, idempotentReplay: true, ledgerId: s1.ledgerId });
    const sConflict = await settleOrReleaseCredits(ctx.executor, {
      userId: u1.userId,
      jobId: "job-a",
      action: "settle",
      actualCredits: 20,
    });
    expect(sConflict).toMatchObject({ ok: false, reason: "idempotency_mismatch" });
    const sOpp = await settleOrReleaseCredits(ctx.executor, {
      userId: u1.userId,
      jobId: "job-a",
      action: "release",
    });
    expect(sOpp).toMatchObject({ ok: false, reason: "already_finalized_opposite" });

    // Full settle (zero-delta refund) & replay.
    await reserveCredits(ctx.executor, { userId: u1.userId, jobId: "job-full", credits: 25 });
    const sf = await settleOrReleaseCredits(ctx.executor, {
      userId: u1.userId,
      jobId: "job-full",
      action: "settle",
    });
    expect(sf).toMatchObject({ ok: true, availableAfter: 60, reservedAfter: 0 });
    const sfReplay = await settleOrReleaseCredits(ctx.executor, {
      userId: u1.userId,
      jobId: "job-full",
      action: "settle",
    });
    expect(sfReplay).toMatchObject({ ok: true, idempotentReplay: true });

    // Release restores reserved credits cleanly.
    await reserveCredits(ctx.executor, { userId: u1.userId, jobId: "job-rel", credits: 20 });
    const rel = await settleOrReleaseCredits(ctx.executor, {
      userId: u1.userId,
      jobId: "job-rel",
      action: "release",
    });
    expect(rel).toMatchObject({ ok: true, availableAfter: 60, reservedAfter: 0 });

    const check = await getWalletAndLedgerSum(ctx, u1.userId);
    expect(check.available).toBe(60);
    expect(check.reserved).toBe(0);
    expect(check.ledgerSum).toBe(check.available);
  });

  it("enforces paid-only top-up gate, exact payment terms, rollover cap against available+reserved, and refund clamp", async () => {
    const u = await seedUserProject(ctx, "rollover@example.com");
    const now = new Date();
    const nextMonth = new Date(now.getTime() + 30 * 86_400_000);

    // No subscription => top-up rejected.
    const noSub = await settleBillingWebhook(ctx.executor, {
      userId: u.userId,
      provider: "stripe",
      providerTxId: "evt_topup_nosub",
      eventKind: "topup_pack",
      expectedAmountCents: 1200,
      actualAmountCents: 1200,
      expectedCurrency: "USD",
      actualCurrency: "USD",
      expectedPeriod: "monthly",
      actualPeriod: "monthly",
      creditGrant: 200,
    });
    expect(noSub).toMatchObject({ ok: false, reason: "paid_subscription_required" });

    // Exact payment terms mismatch rejected.
    const mismatch = await settleBillingWebhook(ctx.executor, {
      userId: u.userId,
      provider: "stripe",
      providerTxId: "evt_bad_terms",
      eventKind: "subscription_grant",
      expectedAmountCents: 1900,
      actualAmountCents: 100,
      expectedCurrency: "USD",
      actualCurrency: "USD",
      expectedPeriod: "monthly",
      actualPeriod: "monthly",
      creditGrant: 250,
    });
    expect(mismatch).toMatchObject({ ok: false, reason: "payment_terms_mismatch" });

    // Active Creator sub: grant 250, rollover cap 500.
    await ctx.db.insert(subscriptions).values({
      userId: u.userId,
      planTier: "creator",
      billingPeriod: "monthly",
      status: "active",
      provider: "stripe",
      providerSubscriptionId: "sub_creator_1",
      monthlyCreditGrant: 250,
      rolloverCapCredits: 500,
      amountCents: 1900,
      currency: "USD",
      currentPeriodStart: now,
      currentPeriodEnd: nextMonth,
    });

    await settleBillingWebhook(ctx.executor, {
      userId: u.userId,
      provider: "stripe",
      providerTxId: "evt_sub_m1",
      eventKind: "subscription_grant",
      expectedAmountCents: 1900,
      actualAmountCents: 1900,
      expectedCurrency: "USD",
      actualCurrency: "USD",
      expectedPeriod: "monthly",
      actualPeriod: "monthly",
      creditGrant: 250,
    });
    // Reserve 100 (available=150, reserved=100, total=250).
    await reserveCredits(ctx.executor, { userId: u.userId, jobId: "job-hold", credits: 100 });
    // M2 grant 250 => total becomes 500 (available=400, reserved=100).
    const m2 = await settleBillingWebhook(ctx.executor, {
      userId: u.userId,
      provider: "stripe",
      providerTxId: "evt_sub_m2",
      eventKind: "subscription_grant",
      expectedAmountCents: 1900,
      actualAmountCents: 1900,
      expectedCurrency: "USD",
      actualCurrency: "USD",
      expectedPeriod: "monthly",
      actualPeriod: "monthly",
      creditGrant: 250,
    });
    expect(m2).toMatchObject({ ok: true, creditsApplied: 250, availableAfter: 400 });

    // M3 grant 250 => capped at 0 because available+reserved === 500 (cap).
    const m3 = await settleBillingWebhook(ctx.executor, {
      userId: u.userId,
      provider: "stripe",
      providerTxId: "evt_sub_m3",
      eventKind: "subscription_grant",
      expectedAmountCents: 1900,
      actualAmountCents: 1900,
      expectedCurrency: "USD",
      actualCurrency: "USD",
      expectedPeriod: "monthly",
      actualPeriod: "monthly",
      creditGrant: 250,
    });
    expect(m3).toMatchObject({ ok: true, creditsApplied: 0, availableAfter: 400 });
    const m3Replay = await settleBillingWebhook(ctx.executor, {
      userId: u.userId,
      provider: "stripe",
      providerTxId: "evt_sub_m3",
      eventKind: "subscription_grant",
      expectedAmountCents: 1900,
      actualAmountCents: 1900,
      expectedCurrency: "USD",
      actualCurrency: "USD",
      expectedPeriod: "monthly",
      actualPeriod: "monthly",
      creditGrant: 250,
    });
    expect(m3Replay).toMatchObject({ ok: true, idempotentReplay: true, creditsApplied: 0 });

    // Top-up pack succeeds for active paid sub (bypasses rollover cap!).
    const topup = await settleBillingWebhook(ctx.executor, {
      userId: u.userId,
      provider: "stripe",
      providerTxId: "evt_topup_ok",
      eventKind: "topup_pack",
      expectedAmountCents: 1200,
      actualAmountCents: 1200,
      expectedCurrency: "USD",
      actualCurrency: "USD",
      expectedPeriod: "monthly",
      actualPeriod: "monthly",
      creditGrant: 200,
    });
    expect(topup).toMatchObject({ ok: true, creditsApplied: 200, availableAfter: 600 });

    // Refund larger than available clamps to available (600) cleanly.
    const ref = await settleBillingWebhook(ctx.executor, {
      userId: u.userId,
      provider: "stripe",
      providerTxId: "evt_refund_big",
      eventKind: "refund",
      expectedAmountCents: 3000,
      actualAmountCents: 3000,
      expectedCurrency: "USD",
      actualCurrency: "USD",
      expectedPeriod: "monthly",
      actualPeriod: "monthly",
      creditGrant: 999,
    });
    expect(ref).toMatchObject({ ok: true, creditsApplied: -600, availableAfter: 0 });

    // Zero-available refund replays cleanly.
    const refZero = await settleBillingWebhook(ctx.executor, {
      userId: u.userId,
      provider: "stripe",
      providerTxId: "evt_refund_zero",
      eventKind: "refund",
      expectedAmountCents: 500,
      actualAmountCents: 500,
      expectedCurrency: "USD",
      actualCurrency: "USD",
      expectedPeriod: "monthly",
      actualPeriod: "monthly",
      creditGrant: 50,
    });
    expect(refZero).toMatchObject({ ok: true, creditsApplied: 0, availableAfter: 0 });

    // Release the held 100 job => available=100, reserved=0, SUM(delta_credits) === 100.
    await settleOrReleaseCredits(ctx.executor, {
      userId: u.userId,
      jobId: "job-hold",
      action: "release",
    });
    const inv = await getWalletAndLedgerSum(ctx, u.userId);
    expect(inv).toEqual({ available: 100, reserved: 0, ledgerSum: 100 });
  });

  it("releases expired ai_job reservations atomically without touching live jobs", async () => {
    const u = await seedUserProject(ctx, "sweeper@example.com");
    await settleBillingWebhook(ctx.executor, {
      userId: u.userId,
      provider: "stripe",
      providerTxId: "evt_sweep_grant",
      eventKind: "subscription_grant",
      expectedAmountCents: 1900,
      actualAmountCents: 1900,
      expectedCurrency: "USD",
      actualCurrency: "USD",
      expectedPeriod: "monthly",
      actualPeriod: "monthly",
      creditGrant: 100,
    });

    const jobExpiredId = "11111111-1111-4111-8111-111111111111";
    const jobLiveId = "22222222-2222-4222-8222-222222222222";
    const resExpired = await reserveCredits(ctx.executor, {
      userId: u.userId,
      jobId: jobExpiredId,
      credits: 40,
    });
    const resLive = await reserveCredits(ctx.executor, {
      userId: u.userId,
      jobId: jobLiveId,
      credits: 30,
    });

    await ctx.db.insert(aiJobs).values([
      {
        id: jobExpiredId,
        projectId: u.projectId,
        ownerId: u.userId,
        workspaceId: u.workspaceId,
        fingerprintSha256: "1".repeat(64),
        status: "running",
        provider: "prov-a",
        modelId: "m-1",
        reservationId: resExpired.ledgerId,
        leaseUntil: new Date(Date.now() - 60_000),
      },
      {
        id: jobLiveId,
        projectId: u.projectId,
        ownerId: u.userId,
        workspaceId: u.workspaceId,
        fingerprintSha256: "2".repeat(64),
        status: "running",
        provider: "prov-a",
        modelId: "m-1",
        reservationId: resLive.ledgerId,
        leaseUntil: new Date(Date.now() + 300_000),
      },
    ]);

    const releasedCount = await releaseExpiredReservations(ctx.executor, 50);
    expect(releasedCount).toBe(1);

    const inv = await getWalletAndLedgerSum(ctx, u.userId);
    expect(inv).toEqual({ available: 70, reserved: 30, ledgerSum: 70 });

    const rows = await ctx.db.select().from(creditLedger);
    const expiredReleased = rows.find((r) => r.providerTxId === `${jobExpiredId}:release`);
    expect(expiredReleased).toBeDefined();
    expect(mustFirst(rows).id.length).toBeGreaterThan(0);
  });
});
