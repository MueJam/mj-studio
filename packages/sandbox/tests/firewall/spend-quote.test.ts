import { durationFlicks, GenerateIntentKind, secondsToFlicks } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import {
  createGenerateIntentQuote,
  DEFAULT_GENERATE_INTENT_POLICY,
  FirewallError,
  resolveGenerateIntentPolicy,
  validateAndFreezeBundle,
} from "../../src/firewall";
import { makeDeclarativeBundle, makeMixedBundle } from "./helpers";

function captureFirewallError(action: () => unknown): FirewallError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(FirewallError);
    return error as FirewallError;
  }
  throw new Error("expected FirewallError");
}

describe("T-022 GenerateIntent spend quote & policy", () => {
  it("quotes mixed declarative intents deterministically and freezes the result", () => {
    const bundle = makeMixedBundle("propose");
    const quote = createGenerateIntentQuote(bundle);

    expect(quote.mode).toBe("propose");
    expect(quote.bundleId).toBe("bundle-mixed");
    expect(quote.baseRev).toBe(3);
    expect(quote.intentCount).toBe(2);
    expect(quote.estimatedCreditsTotal).toBe(50);
    expect(quote.intentCountsByKind[GenerateIntentKind.BrollVideo]).toBe(1);
    expect(quote.intentCountsByKind[GenerateIntentKind.VoiceoverTts]).toBe(1);
    expect(quote.intentCountsByKind[GenerateIntentKind.ImageAsset]).toBe(0);
    expect(quote.intentCountsByKind[GenerateIntentKind.MusicBed]).toBe(0);
    expect(quote.requiresApproval).toBe(true);
    expect(quote.requiresReservation).toBe(true);
    expect(quote.withinPolicy).toBe(true);
    expect(quote.policyViolations).toEqual([]);
    expect(quote.intents).toHaveLength(2);
    expect(quote.intents[0]).toMatchObject({
      kind: GenerateIntentKind.BrollVideo,
      estimatedCreditsMax: 40,
      durationFlicks: durationFlicks(secondsToFlicks(5)),
    });
    expect(quote.intents[1]?.promptChars).toBe("Narration".length);
    expect(Object.isFrozen(quote)).toBe(true);
    expect(Object.isFrozen(quote.intents)).toBe(true);
    expect(Object.isFrozen(quote.intents[0])).toBe(true);
    expect(Object.isFrozen(quote.intentCountsByKind)).toBe(true);
    expect(Object.isFrozen(quote.policyViolations)).toBe(true);
  });

  it("handles zero-intent timeline bundles and zero-credit generate intents correctly", () => {
    const empty = createGenerateIntentQuote(makeDeclarativeBundle({ count: 0, mode: "propose" }));
    expect(empty.intentCount).toBe(0);
    expect(empty.estimatedCreditsTotal).toBe(0);
    expect(empty.requiresApproval).toBe(false);
    expect(empty.requiresReservation).toBe(false);
    expect(empty.withinPolicy).toBe(true);
    expect(empty.intents).toEqual([]);

    const zeroCredit = createGenerateIntentQuote(
      makeDeclarativeBundle({ count: 1, creditsPerIntent: 0, mode: "propose" }),
    );
    expect(zeroCredit.intentCount).toBe(1);
    expect(zeroCredit.estimatedCreditsTotal).toBe(0);
    expect(zeroCredit.requiresApproval).toBe(true);
    expect(zeroCredit.requiresReservation).toBe(false);
    expect(zeroCredit.withinPolicy).toBe(true);
  });

  it("flags custom policy violations for intent count, credits, and disallowed kinds", () => {
    const quote = createGenerateIntentQuote(makeMixedBundle(), {
      maxIntentsPerExecution: 1,
      maxEstimatedCredits: 10,
      allowedIntentKinds: [GenerateIntentKind.ImageAsset],
    });
    const codes = quote.policyViolations.map((violation) => violation.code);
    expect(quote.withinPolicy).toBe(false);
    expect(codes).toContain("intent_count_exceeded");
    expect(codes).toContain("credits_exceeded");
    expect(codes).toContain("intent_kind_not_allowed");
    expect(Object.isFrozen(quote.policyViolations)).toBe(true);
  });

  it("default policy rejects a synthetic 500 B-roll intent bundle", () => {
    const huge = makeDeclarativeBundle({
      count: 500,
      mode: "propose",
    });
    const quote = createGenerateIntentQuote(huge);
    expect(quote.intentCount).toBe(500);
    expect(quote.estimatedCreditsTotal).toBe(20_000);
    expect(quote.withinPolicy).toBe(false);
    const codes = quote.policyViolations.map((violation) => violation.code);
    expect(codes).toContain("intent_count_exceeded");
    expect(codes).toContain("credits_exceeded");
    expect(DEFAULT_GENERATE_INTENT_POLICY.maxIntentsPerExecution).toBe(64);
  });

  it("validates and deeply freezes a cloned bundle so caller mutation cannot leak", () => {
    const raw = JSON.parse(JSON.stringify(makeMixedBundle("propose"))) as Record<string, unknown>;
    const frozen = validateAndFreezeBundle(raw);
    expect(frozen).not.toBe(raw);
    expect(Object.isFrozen(frozen)).toBe(true);
    expect(Object.isFrozen(frozen.transactions[0])).toBe(true);
    expect(Object.isFrozen(frozen.generateIntents[0])).toBe(true);

    const rawIntents = raw.generateIntents as Array<{ prompt: string }>;
    const rawTransactions = raw.transactions as Array<{
      ops: Array<{ intent?: { prompt: string } }>;
    }>;
    const originalPrompt = frozen.generateIntents[0]?.prompt;
    if (rawIntents[0] !== undefined) rawIntents[0].prompt = "mutated";
    const opIntent = rawTransactions[0]?.ops[0]?.intent;
    if (opIntent !== undefined) opIntent.prompt = "mutated";
    raw.bundleId = "mutated";
    expect(frozen.bundleId).toBe("bundle-mixed");
    expect(frozen.generateIntents[0]?.prompt).toBe(originalPrompt);
  });

  it("fails closed on malformed, forged, cyclic, or accessor bundles and invalid policies", () => {
    const valid = makeMixedBundle("propose");
    const badCredit = { ...JSON.parse(JSON.stringify(valid)), estimatedCreditsTotal: 999 };
    expect(captureFirewallError(() => createGenerateIntentQuote(badCredit)).code).toBe(
      "invalid_bundle",
    );

    const badMode = { ...JSON.parse(JSON.stringify(valid)), mode: "commit" };
    expect(captureFirewallError(() => createGenerateIntentQuote(badMode)).code).toBe(
      "invalid_bundle",
    );

    const cyclic = JSON.parse(JSON.stringify(valid)) as Record<string, unknown>;
    cyclic.self = cyclic;
    expect(captureFirewallError(() => createGenerateIntentQuote(cyclic)).code).toBe(
      "invalid_bundle",
    );

    const functional = JSON.parse(JSON.stringify(valid)) as Record<string, unknown>;
    const intents = functional.generateIntents as Array<Record<string, unknown>>;
    if (intents[0] !== undefined) intents[0].metadata = { evil: () => 1 };
    expect(captureFirewallError(() => createGenerateIntentQuote(functional)).code).toBe(
      "invalid_bundle",
    );

    const accessor = JSON.parse(JSON.stringify(valid)) as Record<string, unknown>;
    Object.defineProperty(accessor, "mode", {
      enumerable: true,
      get() {
        return "propose";
      },
    });
    expect(captureFirewallError(() => createGenerateIntentQuote(accessor)).code).toBe(
      "invalid_bundle",
    );

    expect(
      captureFirewallError(() => resolveGenerateIntentPolicy({ maxIntentsPerExecution: 0 })).code,
    ).toBe("invalid_policy");
    expect(
      captureFirewallError(() => resolveGenerateIntentPolicy({ maxEstimatedCredits: -1 })).code,
    ).toBe("invalid_policy");
    expect(
      captureFirewallError(() => resolveGenerateIntentPolicy({ allowedIntentKinds: [] })).code,
    ).toBe("invalid_policy");
    expect(
      captureFirewallError(() =>
        resolveGenerateIntentPolicy({
          allowedIntentKinds: [GenerateIntentKind.BrollVideo, GenerateIntentKind.BrollVideo],
        }),
      ).code,
    ).toBe("invalid_policy");
    expect(
      captureFirewallError(() =>
        resolveGenerateIntentPolicy({
          allowedIntentKinds: ["unknown_kind" as GenerateIntentKind],
        }),
      ).code,
    ).toBe("invalid_policy");

    const resolved = resolveGenerateIntentPolicy({ maxIntentsPerExecution: 5 });
    expect(resolved.maxIntentsPerExecution).toBe(5);
    expect(resolved.maxEstimatedCredits).toBe(DEFAULT_GENERATE_INTENT_POLICY.maxEstimatedCredits);
    expect(Object.isFrozen(resolved)).toBe(true);
  });
});
