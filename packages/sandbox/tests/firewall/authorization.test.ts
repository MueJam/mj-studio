import { describe, expect, it } from "vitest";
import {
  authorizeGenerateIntentSpend,
  createGenerateIntentQuote,
  evaluateGenerateIntentSpendAuthorization,
  FirewallError,
  type HostSpendAuthorization,
  parseHostSpendAuthorization,
} from "../../src/firewall";
import { makeApproval, makeDeclarativeBundle, makeMixedBundle, makeReservation } from "./helpers";

function captureFirewallError(action: () => unknown): FirewallError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(FirewallError);
    return error as FirewallError;
  }
  throw new Error("expected FirewallError");
}

function reasonCodes(decision: {
  readonly reasons: readonly { readonly code: string }[];
}): string[] {
  return decision.reasons.map((reason) => reason.code);
}

describe("T-022 GenerateIntent spend authorization", () => {
  it("authorizes a matching propose bundle only when approval and reservation bind exactly", () => {
    const bundle = makeMixedBundle("propose");
    const quote = createGenerateIntentQuote(bundle);
    const approval = makeApproval(bundle);
    const reservation = makeReservation(bundle);
    const decision = authorizeGenerateIntentSpend(quote, { approval, reservation });

    expect(decision.authorized).toBe(true);
    expect(decision.reasons).toEqual([]);
    expect(decision.mode).toBe("propose");
    expect(decision.bundleId).toBe("bundle-mixed");
    expect(decision.baseRev).toBe(3);
    expect(decision.intentCount).toBe(2);
    expect(decision.estimatedCreditsTotal).toBe(50);
    expect(decision.requiresApproval).toBe(true);
    expect(decision.requiresReservation).toBe(true);
    expect(Object.isFrozen(decision)).toBe(true);
    expect(Object.isFrozen(decision.reasons)).toBe(true);

    const parsed = parseHostSpendAuthorization({ approval, reservation });
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(Object.isFrozen(parsed.approval)).toBe(true);
    expect(Object.isFrozen(parsed.approval?.approvedIntentIds)).toBe(true);
    expect(Object.isFrozen(parsed.reservation)).toBe(true);
    expect(evaluateGenerateIntentSpendAuthorization(quote, parsed)).toEqual(decision);
  });

  it("denies dry_run bundles with intents even when approval and reservation match", () => {
    const dryBundle = makeDeclarativeBundle({ mode: "dry_run", count: 2 });
    const quote = createGenerateIntentQuote(dryBundle);
    const decision = authorizeGenerateIntentSpend(quote, {
      approval: makeApproval(dryBundle),
      reservation: makeReservation(dryBundle),
    });

    expect(decision.authorized).toBe(false);
    expect(reasonCodes(decision)).toContain("dry_run_not_dispatchable");

    const emptyDry = makeDeclarativeBundle({ count: 0, mode: "dry_run" });
    const emptyDecision = authorizeGenerateIntentSpend(createGenerateIntentQuote(emptyDry), {});
    expect(emptyDecision.authorized).toBe(true);
  });

  it("requires approval and reservation independently for paid intents", () => {
    const bundle = makeMixedBundle("propose");
    const quote = createGenerateIntentQuote(bundle);
    const approval = makeApproval(bundle);
    const reservation = makeReservation(bundle);

    const none = authorizeGenerateIntentSpend(quote, {});
    expect(none.authorized).toBe(false);
    expect(reasonCodes(none)).toEqual(
      expect.arrayContaining(["approval_required", "reservation_required"]),
    );

    const approvalOnly = authorizeGenerateIntentSpend(quote, { approval });
    expect(approvalOnly.authorized).toBe(false);
    expect(reasonCodes(approvalOnly)).toContain("reservation_required");

    const reservationOnly = authorizeGenerateIntentSpend(quote, { reservation });
    expect(reservationOnly.authorized).toBe(false);
    expect(reasonCodes(reservationOnly)).toContain("approval_required");
  });

  it("denies every approval binding mismatch", () => {
    const bundle = makeMixedBundle("propose");
    const quote = createGenerateIntentQuote(bundle);
    const reservation = makeReservation(bundle);
    const intentIds = bundle.generateIntents.map((intent) => intent.intentId);

    const mismatches = [
      makeApproval(bundle, { approvedBundleId: "bundle-other" }),
      makeApproval(bundle, { approvedBaseRev: 99 }),
      makeApproval(bundle, { approvedCreditsTotal: 49 }),
      makeApproval(bundle, { approvedIntentIds: intentIds.slice(0, 1) }),
      makeApproval(bundle, { approvedIntentIds: [...intentIds, intentIds[0] as string] }),
      makeApproval(bundle, { approvedIntentIds: [...intentIds, "gen:other:0"] }),
    ];
    for (const approval of mismatches) {
      const decision = authorizeGenerateIntentSpend(quote, { approval, reservation });
      expect(decision.authorized).toBe(false);
      expect(reasonCodes(decision)).toContain("approval_mismatch");
    }
  });

  it("denies every reservation binding or credit mismatch", () => {
    const bundle = makeMixedBundle("propose");
    const quote = createGenerateIntentQuote(bundle);
    const approval = makeApproval(bundle);
    const intentIds = bundle.generateIntents.map((intent) => intent.intentId);

    const mismatches = [
      makeReservation(bundle, { reservedBundleId: "bundle-other" }),
      makeReservation(bundle, { reservedBaseRev: 99 }),
      makeReservation(bundle, { reservedCredits: 49 }),
      makeReservation(bundle, { reservedCredits: 51 }),
      makeReservation(bundle, { reservedIntentIds: intentIds.slice(0, 1) }),
      makeReservation(bundle, { reservedIntentIds: [...intentIds, "gen:other:0"] }),
    ];
    for (const reservation of mismatches) {
      const decision = authorizeGenerateIntentSpend(quote, { approval, reservation });
      expect(decision.authorized).toBe(false);
      expect(reasonCodes(decision)).toContain("reservation_mismatch");
    }
  });

  it("keeps zero-credit intents approval-gated and validates any supplied zero-credit reservation", () => {
    const bundle = makeDeclarativeBundle({ mode: "propose", count: 1, creditsPerIntent: 0 });
    const quote = createGenerateIntentQuote(bundle);
    expect(quote.requiresApproval).toBe(true);
    expect(quote.requiresReservation).toBe(false);

    const approval = makeApproval(bundle);
    expect(authorizeGenerateIntentSpend(quote, { approval }).authorized).toBe(true);

    const missingApproval = authorizeGenerateIntentSpend(quote, {});
    expect(missingApproval.authorized).toBe(false);
    expect(reasonCodes(missingApproval)).toEqual(["approval_required"]);

    const badZeroReservation = authorizeGenerateIntentSpend(quote, {
      approval,
      reservation: makeReservation(bundle, { reservedCredits: 1 }),
    });
    expect(badZeroReservation.authorized).toBe(false);
    expect(reasonCodes(badZeroReservation)).toContain("reservation_mismatch");

    const wrongIdsReservation = authorizeGenerateIntentSpend(quote, {
      approval,
      reservation: makeReservation(bundle, { reservedIntentIds: ["gen:other:0"] }),
    });
    expect(wrongIdsReservation.authorized).toBe(false);
    expect(reasonCodes(wrongIdsReservation)).toContain("reservation_mismatch");

    const validZeroReservation = authorizeGenerateIntentSpend(quote, {
      approval,
      reservation: makeReservation(bundle),
    });
    expect(validZeroReservation.authorized).toBe(true);
  });

  it("denies policy-violating 500-intent bundles even with matching approval and reservation", () => {
    const bundle = makeDeclarativeBundle({ mode: "propose", count: 500 });
    const quote = createGenerateIntentQuote(bundle);
    const decision = authorizeGenerateIntentSpend(quote, {
      approval: makeApproval(bundle),
      reservation: makeReservation(bundle),
    });
    expect(quote.withinPolicy).toBe(false);
    expect(decision.authorized).toBe(false);
    expect(reasonCodes(decision)).toContain("policy_violation");
  });

  it("rejects malformed authorization shapes with invalid_authorization", () => {
    const bundle = makeMixedBundle("propose");
    const quote = createGenerateIntentQuote(bundle);
    const approval = makeApproval(bundle);
    const malformed: unknown[] = [
      null,
      "invalid",
      { approval: null },
      { approval: { ...approval, approvalId: "" } },
      { approval: { ...approval, approvedBaseRev: -1 } },
      { approval: { ...approval, approvedIntentIds: "not-an-array" } },
      { approval: { ...approval, extra: "field" } },
      { reservation: { ...makeReservation(bundle), reservedCredits: -1 } },
      { approval: { ...approval, approvedCreditsTotal: Number.MAX_SAFE_INTEGER + 1 } },
    ];
    for (const authorization of malformed) {
      const error = captureFirewallError(() =>
        authorizeGenerateIntentSpend(quote, authorization as HostSpendAuthorization),
      );
      expect(error.code).toBe("invalid_authorization");
    }
  });
});
