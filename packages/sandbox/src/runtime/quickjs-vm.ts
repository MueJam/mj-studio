import type {
  QuickJSContext,
  QuickJSHandle,
  QuickJSRuntime,
  QuickJSWASMModule,
} from "quickjs-emscripten-core";
import { SandboxError } from "./errors";
import { MAX_PENDING_JOBS, MAX_STACK_BYTES, MEMORY_LIMIT_BYTES } from "./limits";
import { buildSandboxPreludeSource } from "./prelude";
import { formatVmError, mapVmError } from "./quickjs-errors";
import { encodeVmResult } from "./quickjs-result-codec";
import {
  installSdkModuleLoader,
  SDK_BOOTSTRAP_FILENAME,
  SDK_BOOTSTRAP_SOURCE,
} from "./sdk-modules";

export interface SandboxVmResult {
  readonly encodedJson: string;
  readonly startupMs: number;
  readonly execMs: number;
  readonly memoryUsedBytes: number;
}

interface SandboxLifecycle {
  timedOut: boolean;
  deadlineMs: number;
  interruptInstalled: boolean;
}

interface VmResources {
  readonly runtime: QuickJSRuntime;
  readonly context: QuickJSContext;
  readonly lifecycle: SandboxLifecycle;
  encodeResultHandle?: QuickJSHandle;
  formatErrorHandle?: QuickJSHandle;
}

interface PreludeHandles {
  readonly encodeResultHandle: QuickJSHandle;
  readonly formatErrorHandle: QuickJSHandle;
}

function readMemoryUsedBytes(runtime: QuickJSRuntime, context: QuickJSContext): number {
  const usageHandle = runtime.computeMemoryUsage();
  try {
    const sizeHandle = context.getProp(usageHandle, "memory_used_size");
    try {
      const value = context.getNumber(sizeHandle);
      return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
    } finally {
      sizeHandle.dispose();
    }
  } finally {
    usageHandle.dispose();
  }
}

function injectSnapshot(context: QuickJSContext, snapshotJson: string): void {
  const snapshotHandle = context.newString(snapshotJson);
  try {
    context.setProp(context.global, "__muejamSnapshotJson", snapshotHandle);
  } finally {
    snapshotHandle.dispose();
  }
}

function installRuntimeLimits(
  runtime: QuickJSRuntime,
  lifecycle: SandboxLifecycle,
  now: () => number,
): void {
  runtime.setMemoryLimit(MEMORY_LIMIT_BYTES);
  runtime.setMaxStackSize(MAX_STACK_BYTES);
  runtime.setInterruptHandler(() => {
    if (now() >= lifecycle.deadlineMs) {
      lifecycle.timedOut = true;
      return true;
    }
    return false;
  });
  lifecycle.interruptInstalled = true;
}

function createVmResources(
  module: QuickJSWASMModule,
  snapshotJson: string,
  now: () => number,
  fuelLimitMs: number,
): VmResources {
  const lifecycle: SandboxLifecycle = {
    timedOut: false,
    deadlineMs: now() + fuelLimitMs,
    interruptInstalled: false,
  };
  const runtime = module.newRuntime();
  let context: QuickJSContext | undefined;
  try {
    installRuntimeLimits(runtime, lifecycle, now);
    installSdkModuleLoader(runtime);
    // quickjs-ng 0.32.0 breaks `context.evalCode` under `Eval: false` and omits BigInt when an
    // explicit intrinsics subset is passed; use full default intrinsics and harden in the prelude.
    context = runtime.newContext();
    injectSnapshot(context, snapshotJson);
    return { runtime, context, lifecycle };
  } catch (error) {
    if (lifecycle.interruptInstalled) {
      runtime.removeInterruptHandler();
    }
    context?.dispose();
    runtime.dispose();
    throw error;
  }
}

function initPrelude(context: QuickJSContext): PreludeHandles {
  const preludeResult = context.evalCode(buildSandboxPreludeSource(), "muejam:prelude", {
    type: "global",
  });
  if (preludeResult.error !== undefined) {
    preludeResult.error.dispose();
    throw new SandboxError("internal_error", "Sandbox prelude initialization failed.");
  }
  const preludeHandle = preludeResult.value;
  let encodeResultHandle: QuickJSHandle | undefined;
  try {
    encodeResultHandle = context.getProp(preludeHandle, "encodeResult");
    const formatErrorHandle = context.getProp(preludeHandle, "formatError");
    return { encodeResultHandle, formatErrorHandle };
  } catch (error) {
    encodeResultHandle?.dispose();
    throw error;
  } finally {
    preludeHandle.dispose();
  }
}

function bootstrapFailure(lifecycle: SandboxLifecycle): SandboxError {
  return new SandboxError(
    lifecycle.timedOut ? "fuel_exhausted" : "internal_error",
    lifecycle.timedOut
      ? "Sandbox startup exceeded CPU fuel limit."
      : "Sandbox SDK bootstrap failed.",
  );
}

function bootstrapSdk(
  runtime: QuickJSRuntime,
  context: QuickJSContext,
  lifecycle: SandboxLifecycle,
): void {
  const bootstrapResult = context.evalCode(SDK_BOOTSTRAP_SOURCE, SDK_BOOTSTRAP_FILENAME, {
    type: "module",
  });
  if (bootstrapResult.error !== undefined) {
    bootstrapResult.error.dispose();
    throw bootstrapFailure(lifecycle);
  }
  bootstrapResult.value.dispose();
  const pending = runtime.executePendingJobs(MAX_PENDING_JOBS);
  if (pending.error !== undefined) {
    pending.error.dispose();
    throw bootstrapFailure(lifecycle);
  }
  if (lifecycle.timedOut) {
    throw bootstrapFailure(lifecycle);
  }
}

function evalUserScript(
  context: QuickJSContext,
  code: string,
  formatErrorHandle: QuickJSHandle,
  lifecycle: SandboxLifecycle,
  fuelLimitMs: number,
): QuickJSHandle {
  const evalResult = context.evalCode(code, "script.ts", { type: "global" });
  if (evalResult.error === undefined) {
    return evalResult.value;
  }
  const errorHandle = evalResult.error;
  try {
    if (lifecycle.timedOut) {
      throw new SandboxError(
        "fuel_exhausted",
        `Sandbox execution exceeded ${fuelLimitMs} ms CPU fuel limit.`,
      );
    }
    const formatted = formatVmError(context, formatErrorHandle, errorHandle);
    if (lifecycle.timedOut) {
      throw new SandboxError(
        "fuel_exhausted",
        `Sandbox execution exceeded ${fuelLimitMs} ms CPU fuel limit.`,
      );
    }
    throw mapVmError(formatted);
  } finally {
    errorHandle.dispose();
  }
}

function runUserExecution(
  resources: VmResources,
  code: string,
  now: () => number,
  fuelLimitMs: number,
): { readonly json: string; readonly execMs: number } {
  const { encodeResultHandle, formatErrorHandle } = resources;
  if (encodeResultHandle === undefined || formatErrorHandle === undefined) {
    throw new SandboxError("internal_error", "Sandbox prelude handles are missing.");
  }
  resources.lifecycle.deadlineMs = now() + fuelLimitMs;
  resources.lifecycle.timedOut = false;
  const started = now();
  const valueHandle = evalUserScript(
    resources.context,
    code,
    formatErrorHandle,
    resources.lifecycle,
    fuelLimitMs,
  );
  try {
    const json = encodeVmResult(
      resources.context,
      encodeResultHandle,
      valueHandle,
      formatErrorHandle,
      () => resources.lifecycle.timedOut,
      fuelLimitMs,
    );
    return { json, execMs: Math.max(0, now() - started) };
  } finally {
    valueHandle.dispose();
  }
}

function disposeVmResources(resources: VmResources): number {
  let memoryUsedBytes = 0;
  try {
    if (resources.lifecycle.interruptInstalled) {
      resources.runtime.removeInterruptHandler();
      resources.lifecycle.interruptInstalled = false;
    }
    if (resources.encodeResultHandle !== undefined) {
      resources.encodeResultHandle.dispose();
      resources.encodeResultHandle = undefined;
    }
    if (resources.formatErrorHandle !== undefined) {
      resources.formatErrorHandle.dispose();
      resources.formatErrorHandle = undefined;
    }
    memoryUsedBytes = readMemoryUsedBytes(resources.runtime, resources.context);
  } finally {
    try {
      resources.context.dispose();
    } finally {
      resources.runtime.dispose();
    }
  }
  return memoryUsedBytes;
}

/** Runs one stripped script in a fresh QuickJS runtime/context and disposes it in strict order. */
export function runSandboxVm(
  module: QuickJSWASMModule,
  snapshotJson: string,
  strippedCode: string,
  now: () => number,
  fuelLimitMs: number,
): SandboxVmResult {
  let resources: VmResources | undefined;
  let startupMs = 0;
  let execMs = 0;
  let memoryUsedBytes = 0;
  let encodedJson: string | undefined;
  let failed = false;
  let failure: unknown;

  try {
    const setupStarted = now();
    resources = createVmResources(module, snapshotJson, now, fuelLimitMs);
    const prelude = initPrelude(resources.context);
    resources.encodeResultHandle = prelude.encodeResultHandle;
    resources.formatErrorHandle = prelude.formatErrorHandle;
    bootstrapSdk(resources.runtime, resources.context, resources.lifecycle);
    startupMs = Math.max(0, now() - setupStarted);
    const execution = runUserExecution(resources, strippedCode, now, fuelLimitMs);
    execMs = execution.execMs;
    encodedJson = execution.json;
  } catch (error) {
    failed = true;
    failure = error;
  } finally {
    if (resources !== undefined) {
      memoryUsedBytes = disposeVmResources(resources);
    }
  }

  if (failed) {
    throw failure;
  }
  if (encodedJson === undefined) {
    throw new SandboxError("internal_error", "Sandbox produced no result.");
  }
  return { encodedJson, startupMs, execMs, memoryUsedBytes };
}
