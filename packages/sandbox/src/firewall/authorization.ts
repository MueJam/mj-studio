import type { ExecuteMode } from "@muejam/sdk";
import { z } from "zod";
import { FirewallError } from "./errors";
import { deepFreezeJson, type GenerateIntentSpendQuote } from "./spend-quote";

const MAX_ID_CHARS = 128;
const MAX_AUTHORIZATION_IDS = 10_000;

export interface HostSpendApproval {
  readonly approvalId: string;
  readonly approvedBundleId: string;
  readonly approvedBaseRev: number;
  readonly approvedIntentIds: readonly string[];
  readonly approvedCreditsTotal: number;
  readonly approvedBy: string;
}

export interface HostCreditReservation {
  readonly reservationId: string;
  readonly reservedBundleId: string;
  readonly reservedBaseRev: number;
  readonly reservedIntentIds: readonly string[];
  readonly reservedCredits: number;
}

export interface HostSpendAuthorization {
  readonly approval?: HostSpendApproval;
  readonly reservation?: HostCreditReservation;
}

export interface NormalizedHostSpendAuthorization {
  readonly approval?: HostSpendApproval;
  readonly reservation?: HostCreditReservation;
}

export type SpendDenialCode =
  | "policy_violation"
  | "dry_run_not_dispatchable"
  | "approval_required"
  | "approval_mismatch"
  | "reservation_required"
  | "reservation_mismatch";

export interface SpendDenialReason {
  readonly code: SpendDenialCode;
  readonly message: string;
}

export interface SpendAuthorizationDecision {
  readonly authorized: boolean;
  readonly bundleId: string;
  readonly baseRev: number;
  readonly mode: ExecuteMode;
  readonly intentCount: number;
  readonly estimatedCreditsTotal: number;
  readonly requiresApproval: boolean;
  readonly requiresReservation: boolean;
  readonly reasons: readonly SpendDenialReason[];
}

const idSchema = z.string().min(1).max(MAX_ID_CHARS);
const safeIntSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const idListSchema = z.array(idSchema).max(MAX_AUTHORIZATION_IDS);

const approvalSchema = z
  .object({
    approvalId: idSchema,
    approvedBundleId: idSchema,
    approvedBaseRev: safeIntSchema,
    approvedIntentIds: idListSchema,
    approvedCreditsTotal: safeIntSchema,
    approvedBy: idSchema,
  })
  .strict();

const reservationSchema = z
  .object({
    reservationId: idSchema,
    reservedBundleId: idSchema,
    reservedBaseRev: safeIntSchema,
    reservedIntentIds: idListSchema,
    reservedCredits: safeIntSchema,
  })
  .strict();

const authorizationSchema = z
  .object({
    approval: approvalSchema.optional(),
    reservation: reservationSchema.optional(),
  })
  .strict();

/** Validates and deeply freezes untrusted host approval/reservation evidence. */
export function parseHostSpendAuthorization(raw: unknown): NormalizedHostSpendAuthorization {
  const parsed = authorizationSchema.safeParse(raw);
  if (!parsed.success) {
    throw new FirewallError("invalid_authorization", "Host spend authorization failed validation.");
  }
  return deepFreezeJson(parsed.data as unknown as NormalizedHostSpendAuthorization);
}

function quoteIntentIds(quote: GenerateIntentSpendQuote): string[] {
  return quote.intents.map((intent) => intent.intentId);
}

function matchesIntentIdSet(expected: readonly string[], actual: readonly string[]): boolean {
  if (expected.length !== actual.length) {
    return false;
  }
  const expectedSet = new Set(expected);
  const actualSet = new Set(actual);
  if (expectedSet.size !== expected.length || actualSet.size !== actual.length) {
    return false;
  }
  for (const intentId of expectedSet) {
    if (!actualSet.has(intentId)) {
      return false;
    }
  }
  return true;
}

function approvalMatches(
  quote: GenerateIntentSpendQuote,
  approval: HostSpendApproval,
  expectedIntentIds: readonly string[],
): boolean {
  return (
    approval.approvedBundleId === quote.bundleId &&
    approval.approvedBaseRev === quote.baseRev &&
    approval.approvedCreditsTotal === quote.estimatedCreditsTotal &&
    matchesIntentIdSet(expectedIntentIds, approval.approvedIntentIds)
  );
}

function reservationMatches(
  quote: GenerateIntentSpendQuote,
  reservation: HostCreditReservation,
  expectedIntentIds: readonly string[],
): boolean {
  return (
    reservation.reservedBundleId === quote.bundleId &&
    reservation.reservedBaseRev === quote.baseRev &&
    reservation.reservedCredits === quote.estimatedCreditsTotal &&
    matchesIntentIdSet(expectedIntentIds, reservation.reservedIntentIds)
  );
}

function appendPolicyAndModeReasons(
  quote: GenerateIntentSpendQuote,
  reasons: SpendDenialReason[],
): void {
  for (const violation of quote.policyViolations) {
    reasons.push({ code: "policy_violation", message: violation.message });
  }
  if (quote.intentCount > 0 && quote.mode !== "propose") {
    reasons.push({
      code: "dry_run_not_dispatchable",
      message: "Only propose-mode bundles with GenerateIntents can be authorized for dispatch.",
    });
  }
}

function appendApprovalReasons(
  quote: GenerateIntentSpendQuote,
  authorization: NormalizedHostSpendAuthorization,
  expectedIntentIds: readonly string[],
  reasons: SpendDenialReason[],
): void {
  if (authorization.approval === undefined) {
    if (quote.requiresApproval) {
      reasons.push({
        code: "approval_required",
        message: "GenerateIntents require explicit host approval before dispatch.",
      });
    }
    return;
  }
  if (!approvalMatches(quote, authorization.approval, expectedIntentIds)) {
    reasons.push({
      code: "approval_mismatch",
      message: "Host approval does not bind this bundle, revision, credits, and intent set.",
    });
  }
}

function appendReservationReasons(
  quote: GenerateIntentSpendQuote,
  authorization: NormalizedHostSpendAuthorization,
  expectedIntentIds: readonly string[],
  reasons: SpendDenialReason[],
): void {
  if (authorization.reservation === undefined) {
    if (quote.requiresReservation) {
      reasons.push({
        code: "reservation_required",
        message: "Paid GenerateIntents require an atomic credit reservation before dispatch.",
      });
    }
    return;
  }
  if (!reservationMatches(quote, authorization.reservation, expectedIntentIds)) {
    reasons.push({
      code: "reservation_mismatch",
      message: "Credit reservation does not bind this bundle, revision, credits, and intent set.",
    });
  }
}

/** Pure authorization evaluation over a fresh quote and normalized host evidence. */
export function evaluateGenerateIntentSpendAuthorization(
  quote: GenerateIntentSpendQuote,
  authorization: NormalizedHostSpendAuthorization,
): SpendAuthorizationDecision {
  const reasons: SpendDenialReason[] = [];
  const expectedIntentIds = quoteIntentIds(quote);
  appendPolicyAndModeReasons(quote, reasons);
  appendApprovalReasons(quote, authorization, expectedIntentIds, reasons);
  appendReservationReasons(quote, authorization, expectedIntentIds, reasons);
  const decision: SpendAuthorizationDecision = {
    authorized: reasons.length === 0,
    bundleId: quote.bundleId,
    baseRev: quote.baseRev,
    mode: quote.mode,
    intentCount: quote.intentCount,
    estimatedCreditsTotal: quote.estimatedCreditsTotal,
    requiresApproval: quote.requiresApproval,
    requiresReservation: quote.requiresReservation,
    reasons,
  };
  return deepFreezeJson(decision);
}

/** Validates host evidence and evaluates authorization against a spend quote. */
export function authorizeGenerateIntentSpend(
  quote: GenerateIntentSpendQuote,
  authorization: HostSpendAuthorization,
): SpendAuthorizationDecision {
  const parsed = parseHostSpendAuthorization(authorization);
  return evaluateGenerateIntentSpendAuthorization(quote, parsed);
}
