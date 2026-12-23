import type { ExecuteMode, GenerateIntent } from "@muejam/sdk";
import {
  evaluateGenerateIntentSpendAuthorization,
  type HostCreditReservation,
  type HostSpendApproval,
  type HostSpendAuthorization,
  parseHostSpendAuthorization,
  type SpendAuthorizationDecision,
} from "./authorization";
import { FirewallError } from "./errors";
import {
  deepFreezeJson,
  type GenerateIntentFirewallPolicy,
  type GenerateIntentSpendQuote,
  prepareGenerateIntentBundle,
} from "./spend-quote";

export interface ApprovedGenerateIntentBatch {
  readonly bundleId: string;
  readonly baseRev: number;
  readonly mode: ExecuteMode;
  readonly quote: GenerateIntentSpendQuote;
  readonly intents: readonly GenerateIntent[];
  readonly approval: HostSpendApproval;
  readonly reservation: HostCreditReservation | undefined;
}

export interface IGenerateIntentGateway {
  dispatchApprovedBatch(batch: ApprovedGenerateIntentBatch): Promise<void>;
}

export interface GenerateIntentDispatchResult {
  readonly dispatched: boolean;
  readonly dispatchedIntentCount: number;
  readonly decision: SpendAuthorizationDecision;
}

export interface DispatchGenerateIntentsRequest {
  readonly bundle: unknown;
  readonly authorization: HostSpendAuthorization;
  readonly gateway: IGenerateIntentGateway;
  readonly policy?: Partial<GenerateIntentFirewallPolicy>;
}

function isValidGateway(value: unknown): value is IGenerateIntentGateway {
  return (
    value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    typeof (value as { dispatchApprovedBatch?: unknown }).dispatchApprovedBatch === "function"
  );
}

function deniedDispatch(decision: SpendAuthorizationDecision): GenerateIntentDispatchResult {
  return deepFreezeJson({
    dispatched: false,
    dispatchedIntentCount: 0,
    decision,
  });
}

/**
 * The sole side-effect boundary for GenerateIntents: validates/clones/freezes the bundle,
 * recomputes authorization from fresh evidence, and calls the injected gateway once only when
 * authorizing a non-empty propose-mode batch succeeds.
 */
export async function dispatchAuthorizedGenerateIntents(
  request: DispatchGenerateIntentsRequest,
): Promise<GenerateIntentDispatchResult> {
  if (
    request === null ||
    typeof request !== "object" ||
    !isValidGateway((request as { gateway?: unknown }).gateway)
  ) {
    throw new FirewallError(
      "invalid_request",
      "dispatch requires an IGenerateIntentGateway with dispatchApprovedBatch().",
    );
  }
  const prepared = prepareGenerateIntentBundle(request.bundle, request.policy);
  const normalized = parseHostSpendAuthorization(request.authorization);
  const decision = evaluateGenerateIntentSpendAuthorization(prepared.quote, normalized);
  if (!decision.authorized || prepared.quote.intentCount === 0) {
    return deniedDispatch(decision);
  }
  if (normalized.approval === undefined) {
    throw new FirewallError(
      "internal_error",
      "Authorized GenerateIntent dispatch is missing approval evidence.",
    );
  }
  const batch: ApprovedGenerateIntentBatch = deepFreezeJson({
    bundleId: prepared.bundle.bundleId,
    baseRev: prepared.bundle.baseRev,
    mode: prepared.bundle.mode,
    quote: prepared.quote,
    intents: prepared.bundle.generateIntents,
    approval: normalized.approval,
    reservation: normalized.reservation,
  });
  await request.gateway.dispatchApprovedBatch(batch);
  return deepFreezeJson({
    dispatched: true,
    dispatchedIntentCount: prepared.quote.intentCount,
    decision,
  });
}
