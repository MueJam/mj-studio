import variant from "@jitl/quickjs-ng-wasmfile-release-sync";
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from "quickjs-emscripten-core";

let quickjsModulePromise: Promise<QuickJSWASMModule> | undefined;

/** Memoizes the patched quickjs-ng WASM module per worker/isolate (excluded from 25 ms startup). */
export function loadQuickJsModule(): Promise<QuickJSWASMModule> {
  if (quickjsModulePromise === undefined) {
    quickjsModulePromise = newQuickJSWASMModuleFromVariant(variant).catch((error: unknown) => {
      quickjsModulePromise = undefined;
      throw error;
    });
  }
  return quickjsModulePromise;
}
