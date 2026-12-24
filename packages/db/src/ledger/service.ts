import { sql } from "drizzle-orm";
import { formatInt53ToBigintString, parseBigintToInt53 } from "../schema/types";
import type { ILedgerSqlExecutor } from "./sql-runner";
import {
  LedgerValidationError,
  type ReserveCreditsInput,
  type SettleBillingWebhookInput,
  type SettleOrReleaseInput,
  type WalletMutationResult,
  type WebhookSettlementResult,
} from "./types";

export { LedgerValidationError } from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CURRENCY_RE = /^[A-Z]{3}$/;
const MAX_META_DEPTH = 8;
const MAX_META_NODES = 10_000;
const PAN_TOKEN_RE = /(?:^|[_-])pan(?:$|[_-])/i;
const FORBIDDEN_META_SUBSTRINGS = [
  "cardnumber",
  "card_number",
  "cvv",
  "cvc",
  "iban",
  "routingnumber",
  "routing_number",
  "ssn",
  "password",
  "secret",
] as const;
const VALID_EVENT_KINDS = new Set(["subscription_grant", "topup_pack", "refund"]);
const VALID_PERIODS = new Set(["monthly", "annual"]);

interface RawWalletRow {
  readonly ok: boolean;
  readonly reason: string;
  readonly ledger_id: string | null;
  readonly available_after: string | bigint | number;
  readonly reserved_after: string | bigint | number;
  readonly idempotent_replay: boolean;
}

interface RawWebhookRow {
  readonly ok: boolean;
  readonly reason: string;
  readonly ledger_id: string | null;
  readonly available_after: string | bigint | number;
  readonly credits_applied: string | bigint | number;
  readonly idempotent_replay: boolean;
}

function assertUuid(value: string, label: string): void {
  if (!UUID_RE.test(value)) {
    throw new LedgerValidationError(`${label} must be a valid UUID.`);
  }
}

function assertNonEmptyText(value: string, label: string): void {
  if (value.trim().length === 0) {
    throw new LedgerValidationError(`${label} must be a non-empty string.`);
  }
}

function assertPositiveInt53(value: number, label: string): string {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new LedgerValidationError(`${label} must be a positive safe int53 integer.`);
  }
  return formatInt53ToBigintString(value);
}

function assertNonNegativeInt(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new LedgerValidationError(`${label} must be a non-negative safe integer.`);
  }
  return value;
}

function assertCurrency(value: string, label: string): void {
  if (!CURRENCY_RE.test(value)) {
    throw new LedgerValidationError(`${label} must be a 3-letter uppercase ISO currency code.`);
  }
}

function isForbiddenMetaKey(key: string): boolean {
  if (PAN_TOKEN_RE.test(key)) return true;
  const lowered = key.toLowerCase();
  return FORBIDDEN_META_SUBSTRINGS.some((forbidden) => lowered.includes(forbidden));
}

function pushMetaChildren(
  value: object,
  depth: number,
  stack: { value: unknown; depth: number }[],
): void {
  if (Array.isArray(value)) {
    for (const item of value) stack.push({ value: item, depth: depth + 1 });
    return;
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (isForbiddenMetaKey(key)) {
      throw new LedgerValidationError(`metadata contains forbidden key "${key}".`);
    }
    stack.push({ value: record[key], depth: depth + 1 });
  }
}

function processMetaFrame(
  frame: { value: unknown; depth: number } | undefined,
  seen: WeakSet<object>,
  stack: { value: unknown; depth: number }[],
): boolean {
  if (frame === undefined || typeof frame.value !== "object" || frame.value === null) return false;
  if (seen.has(frame.value)) {
    throw new LedgerValidationError("metadata must not contain circular references.");
  }
  if (frame.depth > MAX_META_DEPTH) {
    throw new LedgerValidationError(`metadata exceeds max depth (${MAX_META_DEPTH}).`);
  }
  seen.add(frame.value);
  pushMetaChildren(frame.value, frame.depth, stack);
  return true;
}

function assertSafeMetadata(metadata: Readonly<Record<string, unknown>> | undefined): string {
  if (metadata === undefined) return "{}";
  const seen = new WeakSet<object>();
  const stack: { value: unknown; depth: number }[] = [{ value: metadata, depth: 0 }];
  let visited = 0;

  while (stack.length > 0 && visited < MAX_META_NODES) {
    if (processMetaFrame(stack.pop(), seen, stack)) visited += 1;
  }
  if (stack.length > 0) {
    throw new LedgerValidationError(`metadata exceeds max node cap (${MAX_META_NODES}).`);
  }
  return JSON.stringify(metadata);
}

function mapWalletRow(row: RawWalletRow | undefined, fnName: string): WalletMutationResult {
  if (row === undefined) {
    throw new Error(`${fnName} returned no rows.`);
  }
  return {
    ok: row.ok,
    reason: row.reason,
    ledgerId: row.ledger_id,
    availableAfter: parseBigintToInt53(row.available_after),
    reservedAfter: parseBigintToInt53(row.reserved_after),
    idempotentReplay: row.idempotent_replay,
  };
}

function mapWebhookRow(row: RawWebhookRow | undefined): WebhookSettlementResult {
  if (row === undefined) {
    throw new Error("settle_billing_webhook returned no rows.");
  }
  return {
    ok: row.ok,
    reason: row.reason,
    ledgerId: row.ledger_id,
    availableAfter: parseBigintToInt53(row.available_after),
    creditsApplied: parseBigintToInt53(row.credits_applied),
    idempotentReplay: row.idempotent_replay,
  };
}

/** Single-statement PostgreSQL-safe credit reservation (`reserve_credits`). */
export async function reserveCredits(
  executor: ILedgerSqlExecutor,
  input: ReserveCreditsInput,
): Promise<WalletMutationResult> {
  assertUuid(input.userId, "userId");
  assertNonEmptyText(input.jobId, "jobId");
  const creditsStr = assertPositiveInt53(input.credits, "credits");
  const rows = await executor.query<RawWalletRow>(
    sql`SELECT * FROM reserve_credits(${input.userId}::uuid, ${input.jobId}::text, ${creditsStr}::bigint)`,
  );
  return mapWalletRow(rows[0], "reserve_credits");
}

/** Single-statement atomic hold settlement or release (`settle_or_release_credits`). */
export async function settleOrReleaseCredits(
  executor: ILedgerSqlExecutor,
  input: SettleOrReleaseInput,
): Promise<WalletMutationResult> {
  assertUuid(input.userId, "userId");
  assertNonEmptyText(input.jobId, "jobId");
  if (input.action !== "settle" && input.action !== "release") {
    throw new LedgerValidationError("action must be 'settle' or 'release'.");
  }
  const actualStr =
    input.actualCredits !== undefined
      ? formatInt53ToBigintString(assertNonNegativeInt(input.actualCredits, "actualCredits"))
      : null;
  const rows = await executor.query<RawWalletRow>(
    sql`SELECT * FROM settle_or_release_credits(${input.userId}::uuid, ${input.jobId}::text, ${input.action}::text, ${actualStr}::bigint)`,
  );
  return mapWalletRow(rows[0], "settle_or_release_credits");
}

/** Single-statement atomic billing webhook settlement (`settle_billing_webhook`). */
export async function settleBillingWebhook(
  executor: ILedgerSqlExecutor,
  input: SettleBillingWebhookInput,
): Promise<WebhookSettlementResult> {
  assertUuid(input.userId, "userId");
  assertNonEmptyText(input.provider, "provider");
  assertNonEmptyText(input.providerTxId, "providerTxId");
  if (!VALID_EVENT_KINDS.has(input.eventKind)) {
    throw new LedgerValidationError(
      "eventKind must be 'subscription_grant', 'topup_pack', or 'refund'.",
    );
  }
  if (!VALID_PERIODS.has(input.expectedPeriod) || !VALID_PERIODS.has(input.actualPeriod)) {
    throw new LedgerValidationError("billing period must be 'monthly' or 'annual'.");
  }
  const expectedAmt = assertNonNegativeInt(input.expectedAmountCents, "expectedAmountCents");
  const actualAmt = assertNonNegativeInt(input.actualAmountCents, "actualAmountCents");
  assertCurrency(input.expectedCurrency, "expectedCurrency");
  assertCurrency(input.actualCurrency, "actualCurrency");
  const creditStr = assertPositiveInt53(input.creditGrant, "creditGrant");
  const metaJson = assertSafeMetadata(input.metadata);
  const rows = await executor.query<RawWebhookRow>(
    sql`SELECT * FROM settle_billing_webhook(
      ${input.userId}::uuid,
      ${input.provider}::text,
      ${input.providerTxId}::text,
      ${input.eventKind}::text,
      ${expectedAmt}::integer,
      ${actualAmt}::integer,
      ${input.expectedCurrency}::text,
      ${input.actualCurrency}::text,
      ${input.expectedPeriod}::billing_period,
      ${input.actualPeriod}::billing_period,
      ${creditStr}::bigint,
      ${metaJson}::jsonb
    )`,
  );
  return mapWebhookRow(rows[0]);
}

/** Single-statement lease-expiry recovery sweeper (`release_expired_reservations`). */
export async function releaseExpiredReservations(
  executor: ILedgerSqlExecutor,
  limit = 100,
): Promise<number> {
  if (!Number.isFinite(limit)) {
    throw new LedgerValidationError("limit must be a finite number.");
  }
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 500);
  const rows = await executor.query<{ release_expired_reservations: number | string }>(
    sql`SELECT release_expired_reservations(${safeLimit}::integer)`,
  );
  return parseBigintToInt53(rows[0]?.release_expired_reservations ?? 0);
}
