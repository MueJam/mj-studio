import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { WasmGlueModule } from "../../../src/studio-runtime/timeline/wasm-port";

const GLUE_PATH = resolve(import.meta.dirname, "../../../public/wasm/muejam_kernel.js");
const WASM_PATH = resolve(import.meta.dirname, "../../../public/wasm/muejam_kernel_bg.wasm");

export interface StagedWasmModule extends WasmGlueModule {
  readonly initSync: (input: { readonly module: Uint8Array }) => unknown;
}

export function stagedWasmExists(): boolean {
  return existsSync(GLUE_PATH) && existsSync(WASM_PATH);
}

export function stagedWasmBytes(): Uint8Array | null {
  return existsSync(WASM_PATH) ? readFileSync(WASM_PATH) : null;
}

export async function loadStagedWasm(): Promise<StagedWasmModule> {
  if (!stagedWasmExists()) {
    throw new Error(
      "Staged kernel WASM is missing. Run `bun run --cwd apps/web build:wasm` before running T-038 tests.",
    );
  }
  const glue = (await import(
    /* webpackIgnore: true */ pathToFileURL(GLUE_PATH).href
  )) as StagedWasmModule;
  glue.initSync({ module: readFileSync(WASM_PATH) });
  return glue;
}
