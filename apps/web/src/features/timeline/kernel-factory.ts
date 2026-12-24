import type { TimelineKernelPort } from "./kernel-types";
import { MemoryTimelineKernelPort } from "./memory-port";
import { type WasmGlueModule, WasmTimelineKernelPort } from "./wasm-port";

export interface KernelFactoryOptions {
  readonly wasmModuleUrl?: string;
  readonly forceMemory?: boolean;
}

async function loadWasmGlue(moduleUrl: string): Promise<WasmGlueModule> {
  const glue = (await import(/* @vite-ignore */ moduleUrl)) as WasmGlueModule;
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
    return new MemoryTimelineKernelPort();
  }
  try {
    const glue = await loadWasmGlue(options.wasmModuleUrl ?? "/wasm/muejam_kernel.js");
    return new WasmTimelineKernelPort(glue);
  } catch {
    return new MemoryTimelineKernelPort();
  }
}
