import type { DeltaBundle, ExecuteMode } from "@muejam/sdk";
import type { QuickJSWASMModule } from "quickjs-emscripten-core";
import { SandboxError } from "./errors";
import { createEmptyReadSnapshot, parseReadSnapshot, stringifyReadSnapshot } from "./host-snapshot";
import { CPU_FUEL_LIMIT_MS } from "./limits";
import { loadQuickJsModule } from "./quickjs-module";
import { runSandboxVm } from "./quickjs-vm";
import { validateSandboxBundle } from "./result-validation";
import { getStrippedSdkModules } from "./sdk-modules";
import type { SandboxReadSnapshot } from "./snapshot-schema";
import { stripErasableTypes } from "./type-stripper";

export interface SandboxMetrics {
  readonly startupMs: number;
  readonly stripMs: number;
  readonly execMs: number;
  readonly memoryUsedBytes: number;
}

export interface SandboxExecutionRequest {
  readonly code: string;
  readonly snapshot: SandboxReadSnapshot;
  readonly baseRev?: number;
}

export interface SandboxExecutionResult {
  readonly bundle: DeltaBundle;
  readonly metrics: SandboxMetrics;
}

export interface SandboxEngineOptions {
  readonly now?: () => number;
  readonly fuelLimitMs?: number;
  readonly loadModule?: () => Promise<QuickJSWASMModule>;
}

export interface SandboxEngine {
  execute(request: SandboxExecutionRequest): SandboxExecutionResult;
  /** Warms host WASM/JIT tiers with disposable runtimes before measuring cold starts. */
  warmup(): void;
}

const WARMUP_RUNS = 10;

const WARMUP_SCRIPT = [
  "const summary = getSummary();",
  "const tx: TransactionBuilder = new TransactionBuilder({",
  '  txId: transactionId("tx_warmup"),',
  "  baseRev: revisionNumber(summary.revision),",
  '  provenance: { actor: TransactionActor.Script, label: "warmup" },',
  "});",
  'tx.addTrack(trackId("main_warmup"), TrackKind.Main, "Main");',
  "const built = tx.build();",
  "createDeltaBundle({",
  '  bundleId: transactionId("bundle_warmup"),',
  "  baseRev: revisionNumber(summary.revision),",
  "  mode: ExecuteMode.DryRun,",
  "  transactions: [built],",
  "});",
].join("\n");

function prepareSnapshot(snapshot: SandboxReadSnapshot): {
  readonly snapshot: SandboxReadSnapshot;
  readonly json: string;
} {
  const validated = parseReadSnapshot(snapshot);
  return { snapshot: validated, json: stringifyReadSnapshot(validated) };
}

function parseValidatedResult(
  encodedJson: string,
  mode: ExecuteMode,
  baseRev: number | undefined,
): DeltaBundle {
  let parsedResult: unknown;
  try {
    parsedResult = JSON.parse(encodedJson);
  } catch (error) {
    throw new SandboxError("invalid_result", "Sandbox result is not valid JSON.", {
      cause: error,
    });
  }
  return validateSandboxBundle(parsedResult, { mode, baseRev });
}

function executeRequest(
  module: QuickJSWASMModule,
  request: SandboxExecutionRequest,
  now: () => number,
  fuelLimitMs: number,
): SandboxExecutionResult {
  const stripStarted = now();
  const stripped = stripErasableTypes(request.code);
  const stripMs = Math.max(0, now() - stripStarted);
  const prepared = prepareSnapshot(request.snapshot);
  const vmResult = runSandboxVm(module, prepared.json, stripped.code, now, fuelLimitMs);
  const bundle = parseValidatedResult(
    vmResult.encodedJson,
    prepared.snapshot.mode,
    request.baseRev,
  );
  return {
    bundle,
    metrics: {
      startupMs: vmResult.startupMs,
      stripMs,
      execMs: vmResult.execMs,
      memoryUsedBytes: vmResult.memoryUsedBytes,
    },
  };
}

/** Creates a sandbox engine sharing the memoized quickjs-ng WASM module across fresh runtimes. */
export async function createSandboxEngine(
  options: SandboxEngineOptions = {},
): Promise<SandboxEngine> {
  const loadModule = options.loadModule ?? loadQuickJsModule;
  const quickjs = await loadModule();
  getStrippedSdkModules();
  const now = options.now ?? (() => performance.now());
  const fuelLimitMs = options.fuelLimitMs ?? CPU_FUEL_LIMIT_MS;
  const execute = (request: SandboxExecutionRequest): SandboxExecutionResult =>
    executeRequest(quickjs, request, now, fuelLimitMs);
  return {
    execute,
    warmup(): void {
      const warmupSnapshot = createEmptyReadSnapshot("dry_run");
      for (let run = 0; run < WARMUP_RUNS; run += 1) {
        execute({ code: WARMUP_SCRIPT, snapshot: warmupSnapshot });
      }
    },
  };
}
