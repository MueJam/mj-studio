import type { TimelineKernelPort } from "./kernel-types";
import { type WasmGlueModule, WasmTimelineKernelPort } from "./wasm-port";

const DEFAULT_WASM_GLUE_PATH = "/wasm/muejam_kernel.js";

async function createMemoryPort(): Promise<TimelineKernelPort> {
  const { MemoryTimelineKernelPort } = await import("./memory-port");
  return new MemoryTimelineKernelPort();
}

export interface KernelFactoryOptions {
  readonly wasmModuleUrl?: string;
  readonly forceMemory?: boolean;
}

async function loadWasmGlue(moduleUrl: string): Promise<WasmGlueModule> {
  if (!moduleUrl.startsWith("/wasm/") || moduleUrl.includes("..")) {
    throw new Error(`Disallowed WASM module URL: ${moduleUrl}`);
  }
  const glue = (await import(
    /* webpackIgnore: true */ /* @vite-ignore */ moduleUrl
  )) as WasmGlueModule;
  await glue.default();
  return glue;
}

/**
 * Loads the staged kernel WASM glue from gitignored `apps/web/public/wasm/`
 * and falls back deterministically to the in-memory port when unavailable
 * (Vitest/Node or builds without WASM staging).
 */
export async function createTimelineKernelPort(
  options: KernelFactoryOptions = {},
): Promise<TimelineKernelPort> {
  if (options.forceMemory === true || typeof WebAssembly === "undefined") {
    return createMemoryPort();
  }
  try {
    const glue = await loadWasmGlue(options.wasmModuleUrl ?? DEFAULT_WASM_GLUE_PATH);
    return new WasmTimelineKernelPort(glue);
  } catch {
    return createMemoryPort();
  }
}
