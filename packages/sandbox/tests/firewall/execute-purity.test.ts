import { validateDeltaBundle } from "@muejam/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type CodeModeSandboxPort,
  createCodeModeFirewall,
  createLocalSandboxPort,
  createWorkerSandboxPort,
  FirewallError,
  type SandboxWorkerClient,
} from "../../src/firewall";
import { createSandboxEngine, SandboxError } from "../../src/runtime";
import {
  makeDeclarativeBundle,
  makeHostFixture,
  makeOneIntentScript,
  makeSummary,
  SAMPLE_METRICS,
  SpySandboxPort,
} from "./helpers";

async function captureAsyncFirewallError(promise: Promise<unknown>): Promise<FirewallError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(FirewallError);
    return error as FirewallError;
  }
  throw new Error("expected FirewallError");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("T-022 pure execute() contract", () => {
  it("overrides snapshot mode with the requested execute mode and returns frozen quote/metrics", async () => {
    const host = makeHostFixture({ mode: "dry_run", revision: 3 });
    const executor = new SpySandboxPort();
    const firewall = createCodeModeFirewall({ host, executor });
    executor.result = {
      bundle: makeDeclarativeBundle({ mode: "propose", baseRev: 3 }),
      metrics: SAMPLE_METRICS,
    };

    const propose = await firewall.execute("1", "propose");
    expect(executor.requests).toHaveLength(1);
    expect(executor.requests[0]?.snapshot.mode).toBe("propose");
    expect(executor.requests[0]?.snapshot.semantic.words[0]?.text).toBe("hello");
    expect(propose.mode).toBe("propose");
    expect(propose.bundle.mode).toBe("propose");
    expect(propose.bundle.baseRev).toBe(3);
    expect(propose.quote.mode).toBe("propose");
    expect(propose.quote.intentCount).toBe(1);
    expect(propose.quote.estimatedCreditsTotal).toBe(40);
    expect(propose.metrics).toEqual(SAMPLE_METRICS);
    expect(Object.isFrozen(propose)).toBe(true);
    expect(Object.isFrozen(propose.bundle)).toBe(true);
    expect(Object.isFrozen(propose.quote)).toBe(true);
    expect(Object.isFrozen(propose.metrics)).toBe(true);

    executor.result = {
      bundle: makeDeclarativeBundle({ mode: "dry_run", baseRev: 3 }),
      metrics: SAMPLE_METRICS,
    };
    const dryRun = await firewall.execute("1", "dry_run");
    expect(executor.requests[1]?.snapshot.mode).toBe("dry_run");
    expect(dryRun.mode).toBe("dry_run");
    expect(dryRun.bundle.mode).toBe("dry_run");
    expect(dryRun.quote.requiresApproval).toBe(true);
  });

  it("rejects invalid modes/code, malformed executor results, and stale base revisions", async () => {
    const host = makeHostFixture({ revision: 3 });
    const executor = new SpySandboxPort();
    const firewall = createCodeModeFirewall({ host, executor });

    expect((await captureAsyncFirewallError(firewall.execute("1", "commit" as never))).code).toBe(
      "invalid_request",
    );
    expect((await captureAsyncFirewallError(firewall.execute(123 as never, "dry_run"))).code).toBe(
      "invalid_request",
    );
    expect(executor.requests).toHaveLength(0);

    executor.result = {
      bundle: makeDeclarativeBundle({ mode: "propose", baseRev: 3 }),
      metrics: SAMPLE_METRICS,
    };
    expect((await captureAsyncFirewallError(firewall.execute("1", "dry_run"))).code).toBe(
      "invalid_bundle",
    );

    executor.result = {
      bundle: makeDeclarativeBundle({ mode: "propose", baseRev: 4 }),
      metrics: SAMPLE_METRICS,
    };
    expect((await captureAsyncFirewallError(firewall.execute("1", "propose"))).code).toBe(
      "invalid_bundle",
    );

    const malformedBundle = {
      ...JSON.parse(JSON.stringify(makeDeclarativeBundle())),
      estimatedCreditsTotal: 999,
    };
    executor.result = { bundle: malformedBundle, metrics: SAMPLE_METRICS };
    expect((await captureAsyncFirewallError(firewall.execute("1", "propose"))).code).toBe(
      "invalid_bundle",
    );

    const cyclic = JSON.parse(JSON.stringify(makeDeclarativeBundle())) as Record<string, unknown>;
    cyclic.self = cyclic;
    executor.result = { bundle: cyclic as never, metrics: SAMPLE_METRICS };
    expect((await captureAsyncFirewallError(firewall.execute("1", "propose"))).code).toBe(
      "invalid_bundle",
    );

    executor.result = {
      bundle: makeDeclarativeBundle({ mode: "propose" }),
      metrics: { ...SAMPLE_METRICS, startupMs: -1 },
    };
    expect((await captureAsyncFirewallError(firewall.execute("1", "propose"))).code).toBe(
      "invalid_bundle",
    );
  });

  it("preserves SandboxError diagnostics and wraps unknown port failures safely", async () => {
    const executor = new SpySandboxPort();
    const firewall = createCodeModeFirewall({ host: makeHostFixture(), executor });
    const sandboxError = new SandboxError("runtime_error", "boom", { line: 2, column: 3 });
    executor.result = sandboxError;

    await expect(firewall.execute("1", "dry_run")).rejects.toBe(sandboxError);

    executor.result = new Error("raw host secret failure");
    const wrapped = await captureAsyncFirewallError(firewall.execute("1", "dry_run"));
    expect(wrapped.code).toBe("internal_error");
    expect(wrapped.message).not.toContain("raw host secret failure");
  });

  it("validates firewall dependencies and bypasses executor for discover/direct reads", async () => {
    expect(() => createCodeModeFirewall(null as never)).toThrowError(FirewallError);
    expect(() =>
      createCodeModeFirewall({
        host: { ...makeHostFixture(), timeline: {} } as never,
        executor: new SpySandboxPort(),
      }),
    ).toThrowError(FirewallError);
    expect(() =>
      createCodeModeFirewall({
        host: { ...makeHostFixture(), semantic: {} } as never,
        executor: new SpySandboxPort(),
      }),
    ).toThrowError(FirewallError);
    expect(() =>
      createCodeModeFirewall({ host: makeHostFixture(), executor: null as never }),
    ).toThrowError(FirewallError);
    expect(() =>
      createCodeModeFirewall({
        host: makeHostFixture(),
        executor: {} as CodeModeSandboxPort,
      }),
    ).toThrowError(FirewallError);
    expect(() =>
      createCodeModeFirewall({
        host: makeHostFixture(),
        executor: new SpySandboxPort(),
        policy: { maxIntentsPerExecution: 0 },
      }),
    ).toThrowError(FirewallError);

    const executor = new SpySandboxPort();
    const firewall = createCodeModeFirewall({ host: makeHostFixture(), executor });
    const discovered = firewall.discover("generate intent");
    expect(discovered.entries.length).toBeGreaterThan(0);
    expect(discovered.entries.length).toBeLessThanOrEqual(6);
    expect(Object.isFrozen(discovered)).toBe(true);
    expect(Object.isFrozen(discovered.entries)).toBe(true);
    expect(() => firewall.discover(123 as never)).toThrowError(FirewallError);
    expect(firewall.getSummary().projectId).toBe("project-firewall");
    expect(firewall.getSelection().selectedTrackId).toBe("main");
    expect(firewall.getPlayheadFrame().fpsNum).toBe(30);
    expect(executor.requests).toHaveLength(0);
  });

  it("adapts a worker client to the Code Mode sandbox port", async () => {
    const workerRequests: Array<{ code: string; snapshot: { mode: string } }> = [];
    const fakeClient: SandboxWorkerClient = {
      syncSnapshot: async () => ({ snapshotRev: 3, docHashHex: "a".repeat(64) }),
      syncWalEnvelope: async () => ({ snapshotRev: 3, docHashHex: "a".repeat(64) }),
      execute: async (request) => {
        workerRequests.push(request as never);
        return {
          bundle: makeDeclarativeBundle({ mode: request.snapshot.mode, baseRev: 3 }),
          metrics: SAMPLE_METRICS,
        };
      },
      dispose: () => {},
    };
    const firewall = createCodeModeFirewall({
      host: makeHostFixture({ revision: 3 }),
      executor: createWorkerSandboxPort(fakeClient),
    });
    const result = await firewall.execute("1", "propose");
    expect(workerRequests).toHaveLength(1);
    expect(workerRequests[0]?.code).toBe("1");
    expect(workerRequests[0]?.snapshot.mode).toBe("propose");
    expect(result.mode).toBe("propose");
    expect(result.bundle.baseRev).toBe(3);
  });

  it("executes real QuickJS scripts purely for both modes with generateIntents parity and zero network calls", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const engine = await createSandboxEngine();
    engine.warmup();
    const firewall = createCodeModeFirewall({
      host: makeHostFixture({ mode: "dry_run", revision: 3 }),
      executor: createLocalSandboxPort(engine),
    });

    for (const mode of ["dry_run", "propose"] as const) {
      const result = await firewall.execute(makeOneIntentScript(), mode);
      expect(result.mode).toBe(mode);
      expect(result.bundle.mode).toBe(mode);
      expect(result.bundle.baseRev).toBe(3);
      expect(validateDeltaBundle(result.bundle)).toEqual({ ok: true });
      expect(result.bundle.generateIntents).toHaveLength(1);
      const intentOps = result.bundle.transactions.flatMap((tx) =>
        tx.ops.filter((op) => op.op === "add_generate_intent"),
      );
      expect(intentOps).toHaveLength(1);
      expect(result.quote.intentCount).toBe(1);
      expect(result.quote.estimatedCreditsTotal).toBe(40);
      expect(result.quote.mode).toBe(mode);
      expect(result.quote.requiresApproval).toBe(true);
      expect(result.quote.requiresReservation).toBe(true);
      expect(result.quote.withinPolicy).toBe(true);
      expect(result.metrics.startupMs).toBeGreaterThan(0);
      expect(result.metrics.memoryUsedBytes).toBeGreaterThan(0);
      expect(Object.isFrozen(result.bundle)).toBe(true);
      expect(firewall.getSummary().revision).toBe(3);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(makeSummary(3).projectId).toBe("project-firewall");
  }, 30_000);
});
