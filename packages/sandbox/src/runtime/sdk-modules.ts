import type { QuickJSRuntime } from "quickjs-emscripten-core";
import canonicalJsonSource from "../../../sdk/src/canonical-json.ts?raw";
import captionTemplatesSource from "../../../sdk/src/caption-templates.ts?raw";
import componentsSource from "../../../sdk/src/components.ts?raw";
import componentsBuilderSource from "../../../sdk/src/components-builder.ts?raw";
import componentsEvalSource from "../../../sdk/src/components-eval.ts?raw";
import componentsMathSource from "../../../sdk/src/components-math.ts?raw";
import componentsThreeSource from "../../../sdk/src/components-three.ts?raw";
import componentsValidateSource from "../../../sdk/src/components-validate.ts?raw";
import componentsValidateNodeSource from "../../../sdk/src/components-validate-node.ts?raw";
import flicksSource from "../../../sdk/src/flicks.ts?raw";
import indexSource from "../../../sdk/src/index.ts?raw";
import intentsSource from "../../../sdk/src/intents.ts?raw";
import manifestSource from "../../../sdk/src/manifest.ts?raw";
import motionPacksSource from "../../../sdk/src/motion-packs.ts?raw";
import recipesSource from "../../../sdk/src/recipes.ts?raw";
import thumbnailPresetsSource from "../../../sdk/src/thumbnail-presets.ts?raw";
import timelineSource from "../../../sdk/src/timeline.ts?raw";
import toolsRegistrySource from "../../../sdk/src/tools-registry.ts?raw";
import transactionSource from "../../../sdk/src/transaction.ts?raw";
import transactionFreezeSource from "../../../sdk/src/transaction-freeze.ts?raw";
import transitionsSource from "../../../sdk/src/transitions.ts?raw";
import validateSource from "../../../sdk/src/validate.ts?raw";
import { stripErasableTypes } from "./type-stripper";

const SDK_PREFIX = "muejam:sdk/";
export const SDK_BOOTSTRAP_FILENAME = "muejam:sdk:bootstrap";

const RAW_SDK_MODULES: Readonly<Record<string, string>> = {
  "canonical-json.ts": canonicalJsonSource,
  "caption-templates.ts": captionTemplatesSource,
  "components-builder.ts": componentsBuilderSource,
  "components-eval.ts": componentsEvalSource,
  "components-math.ts": componentsMathSource,
  "components-three.ts": componentsThreeSource,
  "components-validate-node.ts": componentsValidateNodeSource,
  "components-validate.ts": componentsValidateSource,
  "components.ts": componentsSource,
  "flicks.ts": flicksSource,
  "index.ts": indexSource,
  "intents.ts": intentsSource,
  "manifest.ts": manifestSource,
  "motion-packs.ts": motionPacksSource,
  "recipes.ts": recipesSource,
  "thumbnail-presets.ts": thumbnailPresetsSource,
  "timeline.ts": timelineSource,
  "tools-registry.ts": toolsRegistrySource,
  "transaction-freeze.ts": transactionFreezeSource,
  "transaction.ts": transactionSource,
  "transitions.ts": transitionsSource,
  "validate.ts": validateSource,
};

const KNOWN_MODULE_NAMES = new Set<string>(
  Object.keys(RAW_SDK_MODULES).map((fileName) => `${SDK_PREFIX}${fileName}`),
);

export const SDK_BOOTSTRAP_SOURCE = [
  'import * as sdk from "@muejam/sdk";',
  "const g = globalThis;",
  "for (const key of Object.keys(sdk)) { g[key] = sdk[key]; }",
  "g.sdk = sdk;",
].join("\n");

let strippedCache: ReadonlyMap<string, string> | undefined;

/**
 * Strips all well-known `@muejam/sdk` modules once at engine warmup so per-execution startup
 * never pays TypeScript parsing/stripping cost for the SDK.
 */
export function getStrippedSdkModules(): ReadonlyMap<string, string> {
  if (strippedCache !== undefined) {
    return strippedCache;
  }
  const stripped = new Map<string, string>();
  for (const [fileName, source] of Object.entries(RAW_SDK_MODULES)) {
    const moduleName = `${SDK_PREFIX}${fileName}`;
    stripped.set(moduleName, stripErasableTypes(source, moduleName).code);
  }
  strippedCache = stripped;
  return stripped;
}

function assertRelativeSpecifier(requestedName: string): void {
  if (!requestedName.startsWith("./") && !requestedName.startsWith("../")) {
    throw new Error("Blocked sandbox module specifier.");
  }
  if (/[?#\\]/.test(requestedName)) {
    throw new Error("Blocked sandbox module specifier.");
  }
}

function resolveRelativeSegments(baseModuleName: string, requestedName: string): string[] {
  const stack = baseModuleName.slice(SDK_PREFIX.length).split("/");
  stack.pop();
  for (const segment of requestedName.split("/")) {
    if (segment === "" || segment === ".") {
      continue;
    }
    if (segment === "..") {
      if (stack.length === 0) {
        throw new Error("Blocked sandbox module traversal.");
      }
      stack.pop();
      continue;
    }
    stack.push(segment);
  }
  return stack;
}

/** Resolves only virtual `@muejam/sdk` modules and rejects every other specifier. */
export function normalizeSdkModuleName(baseModuleName: string, requestedName: string): string {
  if (requestedName === "@muejam/sdk" || requestedName === "muejam:sdk") {
    return `${SDK_PREFIX}index.ts`;
  }
  assertRelativeSpecifier(requestedName);
  if (!baseModuleName.startsWith(SDK_PREFIX)) {
    throw new Error("Blocked sandbox module base.");
  }
  const stack = resolveRelativeSegments(baseModuleName, requestedName);
  let resolved = `${SDK_PREFIX}${stack.join("/")}`;
  if (!resolved.endsWith(".ts")) {
    resolved = `${resolved}.ts`;
  }
  if (!KNOWN_MODULE_NAMES.has(resolved)) {
    throw new Error("Blocked sandbox module target.");
  }
  return resolved;
}

/** Installs the zero-network virtual module loader on a fresh QuickJS runtime. */
export function installSdkModuleLoader(
  runtime: QuickJSRuntime,
  modules: ReadonlyMap<string, string> = getStrippedSdkModules(),
): void {
  runtime.setModuleLoader(
    (moduleName) => {
      const source = modules.get(moduleName);
      if (source === undefined) {
        return { error: new Error("Sandbox module is not available.") };
      }
      return source;
    },
    (baseModuleName, requestedName) => {
      try {
        return normalizeSdkModuleName(baseModuleName, requestedName);
      } catch {
        return { error: new Error("Sandbox module import is blocked.") };
      }
    },
  );
}
