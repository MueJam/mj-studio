import { describe, expect, it } from "vitest";
import {
  type CodeModeExecutionResult,
  createCodeModeFirewall,
  dispatchAuthorizedGenerateIntents,
  FIREWALL_ERROR_CODES,
  FirewallError,
} from "../../src/firewall";
import {
  makeApproval,
  makeDeclarativeBundle,
  makeHostFixture,
  makeMixedBundle,
  makeReservation,
  SAMPLE_METRICS,
  SpyGateway,
  SpySandboxPort,
} from "./helpers";

async function setupValid(
  bundle = makeMixedBundle("propose"),
  host = makeHostFixture({ revision: 3 }),
) {
  const executor = new SpySandboxPort();
  executor.result = { bundle, metrics: SAMPLE_METRICS };
  const firewall = createCodeModeFirewall({ host, executor });
  const result = await firewall.execute("1", "propose");
  return { bundle, executor, firewall, host, result };
}

function captureFirewallErrorSync(action: () => unknown): FirewallError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(FirewallError);
    return error as FirewallError;
  }
  throw new Error("expected FirewallError");
}

describe("T-022 authorized GenerateIntent dispatch", () => {
  it("throws invalid_request only for missing/invalid gateway arguments", async () => {
    expect(FIREWALL_ERROR_CODES).not.toContain("unauthorized_dispatch");
    const { firewall, result } = await setupValid();
    const bundle = result.bundle;
    const authorization = {
      approval: makeApproval(bundle),
      reservation: makeReservation(bundle),
    };
    const validGateway = new SpyGateway();

    await expect(
      firewall.dispatch(result, authorization, null as unknown as SpyGateway),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      firewall.dispatch(result, authorization, {} as unknown as SpyGateway),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      dispatchAuthorizedGenerateIntents({
        bundle,
        authorization,
        gateway: { dispatchApprovedBatch: "nope" } as unknown as SpyGateway,
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    expect(validGateway.calls).toHaveLength(0);
  });

  it("returns denied dispatch without invoking the gateway for missing evidence or dry-run bundles", async () => {
    const { firewall, result } = await setupValid();
    const gateway = new SpyGateway();

    const noEvidence = await firewall.dispatch(result, {}, gateway);
    expect(noEvidence.dispatched).toBe(false);
    expect(noEvidence.dispatchedIntentCount).toBe(0);
    expect(noEvidence.decision.authorized).toBe(false);
    expect(gateway.calls).toHaveLength(0);

    const dryExecutor = new SpySandboxPort();
    const dryBundle = makeDeclarativeBundle({ mode: "dry_run", count: 1 });
    dryExecutor.result = { bundle: dryBundle, metrics: SAMPLE_METRICS };
    const dryFirewall = createCodeModeFirewall({
      host: makeHostFixture({ revision: 3 }),
      executor: dryExecutor,
    });
    const dryResult = await dryFirewall.execute("1", "dry_run");
    const dryOutcome = await dryFirewall.dispatch(
      dryResult,
      { approval: makeApproval(dryBundle), reservation: makeReservation(dryBundle) },
      gateway,
    );
    expect(dryOutcome.dispatched).toBe(false);
    expect(dryOutcome.dispatchedIntentCount).toBe(0);
    expect(dryOutcome.decision.reasons.map((reason) => reason.code)).toContain(
      "dry_run_not_dispatchable",
    );
    expect(gateway.calls).toHaveLength(0);
  });

  it("denies a policy-violating 500-intent bundle and recomputes forged quotes from the bundle", async () => {
    const huge = makeDeclarativeBundle({ mode: "propose", count: 500 });
    const { firewall, result } = await setupValid(huge);
    const authorization = {
      approval: makeApproval(huge),
      reservation: makeReservation(huge),
    };
    const gateway = new SpyGateway();

    const decision = firewall.authorize(result, authorization);
    expect(decision.authorized).toBe(false);
    expect(decision.reasons.map((reason) => reason.code)).toContain("policy_violation");

    const forgedQuote = {
      ...result.quote,
      withinPolicy: true,
      policyViolations: [],
    };
    const forgedExecution: CodeModeExecutionResult = {
      ...result,
      quote: forgedQuote,
    };
    expect(firewall.authorize(forgedExecution, authorization).authorized).toBe(false);
    const outcome = await firewall.dispatch(forgedExecution, authorization, gateway);
    expect(outcome.dispatched).toBe(false);
    expect(outcome.dispatchedIntentCount).toBe(0);
    expect(gateway.calls).toHaveLength(0);
  });

  it("fails closed on malformed/forged bundles passed straight to authorize or dispatch", async () => {
    const { firewall, result } = await setupValid();
    const bundle = result.bundle;
    const authorization = {
      approval: makeApproval(bundle),
      reservation: makeReservation(bundle),
    };
    const gateway = new SpyGateway();

    const badBundle = { ...JSON.parse(JSON.stringify(bundle)), estimatedCreditsTotal: 999 };
    const authError = captureFirewallErrorSync(() =>
      firewall.authorize({ bundle: badBundle } as never, authorization),
    );
    expect(authError.code).toBe("invalid_bundle");

    await expect(
      firewall.dispatch({ bundle: badBundle } as never, authorization, gateway),
    ).rejects.toMatchObject({ code: "invalid_bundle" });

    const cyclic = JSON.parse(JSON.stringify(bundle)) as Record<string, unknown>;
    cyclic.self = cyclic;
    await expect(
      firewall.dispatch({ bundle: cyclic } as never, authorization, gateway),
    ).rejects.toMatchObject({ code: "invalid_bundle" });
    expect(gateway.calls).toHaveLength(0);
  });

  it("dispatches an authorized propose bundle once with a deeply frozen batch and no TOCTOU mutation", async () => {
    const { firewall, result } = await setupValid();
    const rawBundle = JSON.parse(JSON.stringify(result.bundle)) as {
      bundleId: string;
      generateIntents: Array<{ intentId: string; prompt: string }>;
      [key: string]: unknown;
    };
    const approval = makeApproval(result.bundle);
    const reservation = makeReservation(result.bundle);
    const gateway = new SpyGateway();

    const outcome = await firewall.dispatch(
      { bundle: rawBundle } as never,
      { approval, reservation },
      gateway,
    );
    expect(outcome.dispatched).toBe(true);
    expect(outcome.dispatchedIntentCount).toBe(2);
    expect(outcome.decision.authorized).toBe(true);
    expect(gateway.calls).toHaveLength(1);

    const batch = gateway.calls[0];
    expect(batch).toBeDefined();
    expect(batch?.bundleId).toBe("bundle-mixed");
    expect(batch?.baseRev).toBe(3);
    expect(batch?.mode).toBe("propose");
    expect(batch?.intents).toHaveLength(2);
    expect(batch?.approval).toEqual(approval);
    expect(batch?.reservation).toEqual(reservation);
    expect(Object.isFrozen(batch)).toBe(true);
    expect(Object.isFrozen(batch?.intents)).toBe(true);
    expect(Object.isFrozen(batch?.intents[0])).toBe(true);
    expect(Object.isFrozen(batch?.quote)).toBe(true);
    expect(Object.isFrozen(batch?.approval)).toBe(true);
    expect(Object.isFrozen(batch?.reservation)).toBe(true);

    const originalPrompt = batch?.intents[0]?.prompt;
    if (rawBundle.generateIntents[0] !== undefined) {
      rawBundle.generateIntents[0].prompt = "mutated-after-dispatch";
    }
    expect(batch?.intents[0]?.prompt).toBe(originalPrompt);
    expect(batch?.intents[0]?.prompt).not.toBe("mutated-after-dispatch");
  });

  it("allows a zero-credit intent bundle to dispatch with approval and no reservation", async () => {
    const bundle = makeDeclarativeBundle({ mode: "propose", count: 1, creditsPerIntent: 0 });
    const { firewall, result } = await setupValid(bundle);
    const gateway = new SpyGateway();
    const outcome = await firewall.dispatch(result, { approval: makeApproval(bundle) }, gateway);
    expect(outcome.dispatched).toBe(true);
    expect(outcome.dispatchedIntentCount).toBe(1);
    expect(gateway.calls).toHaveLength(1);
    expect(gateway.calls[0]?.reservation).toBeUndefined();
    expect(gateway.calls[0]?.approval).toBeDefined();
  });

  it("treats zero-intent bundles as authorized no-ops and propagates gateway failures without retry", async () => {
    const emptyBundle = makeDeclarativeBundle({ count: 0, mode: "propose" });
    const { firewall, result } = await setupValid(emptyBundle);
    const emptyGateway = new SpyGateway();
    const emptyOutcome = await firewall.dispatch(result, {}, emptyGateway);
    expect(emptyOutcome.decision.authorized).toBe(true);
    expect(emptyOutcome.dispatched).toBe(false);
    expect(emptyOutcome.dispatchedIntentCount).toBe(0);
    expect(emptyGateway.calls).toHaveLength(0);

    const valid = await setupValid();
    const gateway = new SpyGateway();
    gateway.error = new Error("gateway boom");
    const authorization = {
      approval: makeApproval(valid.result.bundle),
      reservation: makeReservation(valid.result.bundle),
    };
    await expect(valid.firewall.dispatch(valid.result, authorization, gateway)).rejects.toThrow(
      "gateway boom",
    );
    expect(gateway.calls).toHaveLength(1);

    await expect(
      valid.firewall.dispatch(valid.result, { approval: "bad" } as never, new SpyGateway()),
    ).rejects.toMatchObject({ code: "invalid_authorization" });
  });
});
