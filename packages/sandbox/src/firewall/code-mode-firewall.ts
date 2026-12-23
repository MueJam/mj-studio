import {
  type DiscoverOptions,
  type DiscoverResult,
  type ExecuteMode,
  type ICodeModeHost,
  discover as sdkDiscover,
} from "@muejam/sdk";
import { z } from "zod";
import {
  buildSandboxReadSnapshot,
  isSandboxError,
  type SandboxExecutionResult,
  type SandboxMetrics,
  sandboxMetricsSchema,
} from "../runtime";
import {
  authorizeGenerateIntentSpend,
  type HostSpendAuthorization,
  type SpendAuthorizationDecision,
} from "./authorization";
import {
  dispatchAuthorizedGenerateIntents,
  type GenerateIntentDispatchResult,
  type IGenerateIntentGateway,
} from "./dispatch";
import { FirewallError } from "./errors";
import { createDirectReadHelpers, type DirectCodeModeReadHelpers } from "./read-helpers";
import type { CodeModeSandboxPort } from "./sandbox-port";
import {
  deepFreezeJson,
  type GenerateIntentFirewallPolicy,
  type GenerateIntentSpendQuote,
  prepareGenerateIntentBundle,
  resolveGenerateIntentPolicy,
} from "./spend-quote";

const executeModeSchema = z.enum(["dry_run", "propose"]);

export interface CodeModeFirewallDeps {
  readonly host: ICodeModeHost;
  readonly executor: CodeModeSandboxPort;
  readonly policy?: Partial<GenerateIntentFirewallPolicy>;
}

export interface CodeModeExecutionResult {
  readonly mode: ExecuteMode;
  readonly bundle: SandboxExecutionResult["bundle"];
  readonly quote: GenerateIntentSpendQuote;
  readonly metrics: SandboxMetrics;
}

export interface CodeModeFirewall extends DirectCodeModeReadHelpers {
  discover(query: string, options?: DiscoverOptions): DiscoverResult;
  execute(code: string, mode: ExecuteMode): Promise<CodeModeExecutionResult>;
  authorize(
    execution: Pick<CodeModeExecutionResult, "bundle">,
    authorization: HostSpendAuthorization,
  ): SpendAuthorizationDecision;
  dispatch(
    execution: Pick<CodeModeExecutionResult, "bundle">,
    authorization: HostSpendAuthorization,
    gateway: IGenerateIntentGateway,
  ): Promise<GenerateIntentDispatchResult>;
}

const TIMELINE_READ_METHODS = [
  "getSummary",
  "getSelection",
  "getPlayheadFrame",
  "getTracks",
  "getClips",
  "getAssets",
] as const;
const SEMANTIC_READ_METHODS = ["getTranscriptWords", "getSilences"] as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function hasMethods(value: unknown, names: readonly string[]): boolean {
  return isObject(value) && names.every((name) => typeof value[name] === "function");
}

function validateDeps(deps: CodeModeFirewallDeps): void {
  if (!isObject(deps)) {
    throw new FirewallError("invalid_request", "Code Mode firewall dependencies are required.");
  }
  const host = (deps as { host?: unknown }).host;
  if (
    !isObject(host) ||
    !hasMethods(host.timeline, TIMELINE_READ_METHODS) ||
    !hasMethods(host.semantic, SEMANTIC_READ_METHODS)
  ) {
    throw new FirewallError("invalid_request", "Code Mode firewall requires a valid host.");
  }
  const executor = (deps as { executor?: unknown }).executor;
  if (!isObject(executor) || typeof executor.execute !== "function") {
    throw new FirewallError(
      "invalid_request",
      "Code Mode firewall requires a sandbox executor port.",
    );
  }
}

function parseExecuteMode(mode: unknown): ExecuteMode {
  const parsed = executeModeSchema.safeParse(mode);
  if (!parsed.success) {
    throw new FirewallError(
      "invalid_request",
      "Code Mode execute mode must be dry_run or propose.",
    );
  }
  return parsed.data;
}

function parseMetrics(raw: unknown): SandboxMetrics {
  const parsed = sandboxMetricsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new FirewallError("invalid_bundle", "Sandbox result metrics failed validation.");
  }
  return deepFreezeJson(parsed.data as SandboxMetrics);
}

function extractBundle(execution: unknown): unknown {
  if (!isObject(execution) || !("bundle" in execution)) {
    return undefined;
  }
  return (execution as { bundle?: unknown }).bundle;
}

async function runExecutor(
  deps: CodeModeFirewallDeps,
  request: {
    readonly code: string;
    readonly snapshot: ReturnType<typeof buildSandboxReadSnapshot>;
  },
): Promise<SandboxExecutionResult> {
  try {
    return await deps.executor.execute(request);
  } catch (error) {
    if (isSandboxError(error) || error instanceof FirewallError) {
      throw error;
    }
    throw new FirewallError("internal_error", "Sandbox execution port failed.", { cause: error });
  }
}

async function executeCode(
  deps: CodeModeFirewallDeps,
  policy: GenerateIntentFirewallPolicy,
  code: unknown,
  modeInput: unknown,
): Promise<CodeModeExecutionResult> {
  if (typeof code !== "string") {
    throw new FirewallError("invalid_request", "Code Mode execute code must be a string.");
  }
  const mode = parseExecuteMode(modeInput);
  const hostForMode: ICodeModeHost = {
    timeline: deps.host.timeline,
    semantic: deps.host.semantic,
    mode,
  };
  const snapshot = deepFreezeJson(buildSandboxReadSnapshot(hostForMode));
  const expectedRevision = snapshot.timeline.summary.revision;
  const rawResult = await runExecutor(deps, { code, snapshot });
  const raw = rawResult as { readonly bundle?: unknown; readonly metrics?: unknown } | null;
  const prepared = prepareGenerateIntentBundle(raw?.bundle, policy);
  if (prepared.bundle.mode !== mode) {
    throw new FirewallError(
      "invalid_bundle",
      `Sandbox DeltaBundle mode did not match requested mode "${mode}".`,
    );
  }
  if (prepared.bundle.baseRev !== expectedRevision) {
    throw new FirewallError(
      "invalid_bundle",
      "Sandbox DeltaBundle baseRev did not match the read snapshot revision.",
    );
  }
  const metrics = parseMetrics(raw?.metrics);
  const result: CodeModeExecutionResult = {
    mode,
    bundle: prepared.bundle,
    quote: prepared.quote,
    metrics,
  };
  return deepFreezeJson(result);
}

function authorizeCodeModeExecution(
  execution: unknown,
  authorization: HostSpendAuthorization,
  policy: GenerateIntentFirewallPolicy,
): SpendAuthorizationDecision {
  const quote = prepareGenerateIntentBundle(extractBundle(execution), policy).quote;
  return authorizeGenerateIntentSpend(quote, authorization);
}

function discoverCodeMode(query: unknown, options?: DiscoverOptions): DiscoverResult {
  if (typeof query !== "string") {
    throw new FirewallError("invalid_request", "discover query must be a string.");
  }
  try {
    return deepFreezeJson(sdkDiscover(query, options));
  } catch (error) {
    if (error instanceof FirewallError) {
      throw error;
    }
    throw new FirewallError("invalid_request", "discover query failed validation.", {
      cause: error,
    });
  }
}

/** Pure Code Mode surface: direct reads, discover, pure execute, spend authorization, and guarded dispatch. */
export function createCodeModeFirewall(deps: CodeModeFirewallDeps): CodeModeFirewall {
  validateDeps(deps);
  const policy = resolveGenerateIntentPolicy(deps.policy);
  const reads = createDirectReadHelpers(deps.host.timeline);
  return {
    getSummary: reads.getSummary,
    getSelection: reads.getSelection,
    getPlayheadFrame: reads.getPlayheadFrame,
    discover: (query, options) => discoverCodeMode(query, options),
    execute: (code, mode) => executeCode(deps, policy, code, mode),
    authorize: (execution, authorization) =>
      authorizeCodeModeExecution(execution, authorization, policy),
    dispatch: (execution, authorization, gateway) =>
      dispatchAuthorizedGenerateIntents({
        bundle: extractBundle(execution),
        authorization,
        gateway,
        policy,
      }),
  };
}

export type { DirectCodeModeReadHelpers };
