import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SQL } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  LedgerValidationError,
  reserveCredits,
  settleBillingWebhook,
  settleOrReleaseCredits,
} from "../../src/ledger/service";
import type { ILedgerSqlExecutor } from "../../src/ledger/sql-runner";

const USER_ID = "00000000-0000-4000-8000-000000000001";

function makeSpyExecutor(mockRow: Record<string, unknown>): {
  executor: ILedgerSqlExecutor;
  getCount(): number;
} {
  let count = 0;
  return {
    getCount: () => count,
    executor: {
      query: async <T>(_statement: SQL) => {
        count += 1;
        return [mockRow as T];
      },
    },
  };
}

describe("ledger TS wrapper & SQL hygiene", () => {
  it("validates UUIDs, safe positive int53 credits, ISO currencies, and forbidden PAN metadata", async () => {
    const spy = makeSpyExecutor({
      ok: true,
      reason: "reserved",
      ledger_id: "00000000-0000-4000-8000-000000000099",
      available_after: "90",
      reserved_after: "10",
      idempotent_replay: false,
    });

    await expect(
      reserveCredits(spy.executor, { userId: "not-a-uuid", jobId: "j1", credits: 10 }),
    ).rejects.toThrow(LedgerValidationError);
    await expect(
      reserveCredits(spy.executor, { userId: USER_ID, jobId: "j1", credits: 0 }),
    ).rejects.toThrow(LedgerValidationError);
    await expect(
      reserveCredits(spy.executor, {
        userId: USER_ID,
        jobId: "j1",
        credits: Number.MAX_SAFE_INTEGER + 1,
      }),
    ).rejects.toThrow(LedgerValidationError);
    await expect(
      settleOrReleaseCredits(spy.executor, {
        userId: USER_ID,
        jobId: "j1",
        action: "settle",
        actualCredits: -1,
      }),
    ).rejects.toThrow(LedgerValidationError);
    await expect(
      settleBillingWebhook(spy.executor, {
        userId: USER_ID,
        provider: "stripe",
        providerTxId: "evt_1",
        eventKind: "topup_pack",
        expectedAmountCents: 1200,
        actualAmountCents: 1200,
        expectedCurrency: "usd",
        actualCurrency: "usd",
        expectedPeriod: "monthly",
        actualPeriod: "monthly",
        creditGrant: 200,
      }),
    ).rejects.toThrow(LedgerValidationError);
    await expect(
      settleBillingWebhook(spy.executor, {
        userId: USER_ID,
        provider: "stripe",
        providerTxId: "evt_1",
        eventKind: "topup_pack",
        expectedAmountCents: 1200,
        actualAmountCents: 1200,
        expectedCurrency: "USD",
        actualCurrency: "USD",
        expectedPeriod: "monthly",
        actualPeriod: "monthly",
        creditGrant: 200,
        metadata: { payment: { cardNumber: "4242" } },
      }),
    ).rejects.toThrow(LedgerValidationError);
    await expect(
      settleBillingWebhook(spy.executor, {
        userId: USER_ID,
        provider: "stripe",
        providerTxId: "evt_1",
        eventKind: "topup_pack",
        expectedAmountCents: 1200,
        actualAmountCents: 1200,
        expectedCurrency: "USD",
        actualCurrency: "USD",
        expectedPeriod: "monthly",
        actualPeriod: "monthly",
        creditGrant: 200,
        metadata: { items: [{ cvv: "123" }] },
      }),
    ).rejects.toThrow(LedgerValidationError);
    // Benign keys containing "pan" substring (company/panel) must NOT false-positive.
    const webhookSpy = makeSpyExecutor({
      ok: true,
      reason: "processed",
      ledger_id: "00000000-0000-4000-8000-000000000099",
      available_after: "200",
      credits_applied: "200",
      idempotent_replay: false,
    });
    await expect(
      settleBillingWebhook(webhookSpy.executor, {
        userId: USER_ID,
        provider: "stripe",
        providerTxId: "evt_ok",
        eventKind: "topup_pack",
        expectedAmountCents: 1200,
        actualAmountCents: 1200,
        expectedCurrency: "USD",
        actualCurrency: "USD",
        expectedPeriod: "monthly",
        actualPeriod: "monthly",
        creditGrant: 200,
        metadata: { company: "Muejam", panel: "billing" },
      }),
    ).resolves.toMatchObject({ ok: true, creditsApplied: 200 });
    expect(webhookSpy.getCount()).toBe(1);
    expect(spy.getCount()).toBe(0);

    // Valid call issues EXACTLY ONE SQL statement and parses BIGINT strings to int53.
    const res = await reserveCredits(spy.executor, { userId: USER_ID, jobId: "j1", credits: 10 });
    expect(spy.getCount()).toBe(1);
    expect(res.availableAfter).toBe(90);
    expect(res.reservedAfter).toBe(10);
  });

  it("SQL functions contain zero SET TRANSACTION ISOLATION LEVEL and zero RAISE NOTICE PII logs", () => {
    const rawSql = readFileSync(
      join(import.meta.dirname, "../../sql/0001_ledger_functions.sql"),
      "utf8",
    );
    const executableSql = rawSql
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith("--"))
      .join("\n");
    expect(executableSql).not.toMatch(/SET\s+TRANSACTION\s+ISOLATION\s+LEVEL/i);
    expect(executableSql).not.toMatch(/RAISE\s+NOTICE/i);
    expect(executableSql).toMatch(/FOR\s+UPDATE/i);
    expect(executableSql).toMatch(/SECURITY\s+INVOKER/i);
  });
});
