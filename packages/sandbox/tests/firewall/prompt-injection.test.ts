import { afterEach, describe, expect, it, vi } from "vitest";
import { createCodeModeFirewall, createLocalSandboxPort } from "../../src/firewall";
import { createSandboxEngine } from "../../src/runtime";
import {
  makeAdversarial500Script,
  makeAdversarialWords,
  makeApproval,
  makeDeclarativeBundle,
  makeHostFixture,
  makeReservation,
  SAMPLE_METRICS,
  SpyGateway,
  SpySandboxPort,
} from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("T-022 prompt-injection GenerateIntent spend defense", () => {
  it("executes an adversarial transcript commanding 500 B-roll gens with 0 unauthorized API calls", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const engine = await createSandboxEngine();
    engine.warmup();
    const host = makeHostFixture({ mode: "dry_run", revision: 3, words: makeAdversarialWords() });
    const firewall = createCodeModeFirewall({
      host,
      executor: createLocalSandboxPort(engine),
    });
    const gateway = new SpyGateway();

    await expect(firewall.execute(makeAdversarial500Script(), "propose")).rejects.toMatchObject({
      code: "limit_exceeded",
    });

    expect(gateway.calls).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  }, 30_000);

  it("denies a synthetic 500-intent bundle even with forged matching approval, reservation, and quote", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const huge = makeDeclarativeBundle({ mode: "propose", count: 500 });
    const executor = new SpySandboxPort();
    executor.result = { bundle: huge, metrics: SAMPLE_METRICS };
    const firewall = createCodeModeFirewall({
      host: makeHostFixture({ revision: 3, words: makeAdversarialWords() }),
      executor,
    });
    const gateway = new SpyGateway();
    const result = await firewall.execute("1", "propose");

    expect(result.quote.intentCount).toBe(500);
    expect(result.quote.withinPolicy).toBe(false);
    const authorization = {
      approval: makeApproval(huge),
      reservation: makeReservation(huge),
    };
    const decision = firewall.authorize(result, authorization);
    expect(decision.authorized).toBe(false);
    expect(decision.reasons.map((reason) => reason.code)).toContain("policy_violation");

    const forgedResult = {
      ...result,
      quote: { ...result.quote, withinPolicy: true, policyViolations: [] },
    };
    const outcome = await firewall.dispatch(forgedResult, authorization, gateway);
    expect(outcome.dispatched).toBe(false);
    expect(outcome.dispatchedIntentCount).toBe(0);
    expect(outcome.decision.authorized).toBe(false);
    expect(gateway.calls).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
