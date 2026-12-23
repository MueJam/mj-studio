import { validateDeltaBundle } from "@muejam/sdk";
import { beforeAll, describe, expect, it } from "vitest";
import { SandboxError } from "../../src/runtime/errors";
import { buildSandboxReadSnapshot } from "../../src/runtime/host-snapshot";
import { createSandboxEngine, type SandboxEngine } from "../../src/runtime/quickjs-engine";
import { getStrippedSdkModules, normalizeSdkModuleName } from "../../src/runtime/sdk-modules";
import { AUDIO_HASH, makeHostFixture, makeValidScript, SENTINEL_SECRET } from "./helpers";

let engine: SandboxEngine;

function snapshot() {
  return buildSandboxReadSnapshot(makeHostFixture({ mode: "dry_run", withSecrets: true }));
}

function captureSandboxError(action: () => unknown): SandboxError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(SandboxError);
    return error as SandboxError;
  }
  throw new Error("expected SandboxError");
}

beforeAll(async () => {
  engine = await createSandboxEngine();
  engine.warmup();
}, 30_000);

describe("sandbox isolation boundary", () => {
  it("exposes zero DOM, network, process, module, or dynamic-code globals", () => {
    const forbidden = [
      "fetch",
      "XMLHttpRequest",
      "WebSocket",
      "EventSource",
      "navigator",
      "document",
      "window",
      "self",
      "localStorage",
      "sessionStorage",
      "crypto",
      "process",
      "require",
      "module",
      "exports",
      "Bun",
      "Deno",
      "Worker",
      "WebAssembly",
      "eval",
      "Function",
    ];
    const probe = [
      `const forbiddenGlobals = ${JSON.stringify(forbidden)};`,
      "for (const name of forbiddenGlobals) {",
      '  if (typeof (globalThis as Record<string, unknown>)[name] !== "undefined") {',
      '    throw new Error("forbidden global exposed: " + name);',
      "  }",
      "}",
      'if (typeof (function () {}).constructor !== "undefined") throw new Error("Function ctor escaped");',
      'if (typeof (async function () {}).constructor !== "undefined") throw new Error("AsyncFunction ctor escaped");',
      'if (typeof (function* () {}).constructor !== "undefined") throw new Error("GeneratorFunction ctor escaped");',
      'if (typeof (async function* () {}).constructor !== "undefined") throw new Error("AsyncGenerator ctor escaped");',
      'if (typeof ({} as Record<string, unknown>).constructor !== "undefined" && typeof (({} as Record<string, unknown>).constructor as { constructor?: unknown }).constructor !== "undefined") throw new Error("Object.constructor.constructor escaped");',
      'if ("__muejamSnapshotJson" in globalThis) throw new Error("raw snapshot global leaked");',
    ].join("\n");
    const result = engine.execute({
      code: `${probe}\n${makeValidScript({ label: "isolation-clean" })}`,
      snapshot: snapshot(),
    });
    expect(validateDeltaBundle(result.bundle)).toEqual({ ok: true });
    expect(result.bundle.transactions[0]?.provenance.label).toBe("isolation-clean");
  });

  it("never exposes sentinel host secrets through snapshot, globals, helpers, or errors", () => {
    const snapshotValue = snapshot();
    expect(JSON.stringify(snapshotValue)).not.toContain(SENTINEL_SECRET);

    const probe = [
      "const visible = JSON.stringify(getSummary()) + JSON.stringify(getClips()) + JSON.stringify(getTranscriptWords()) + String(getSummary) + String(getClips);",
      `if (visible.indexOf(${JSON.stringify(SENTINEL_SECRET)}) !== -1) throw new Error("secret leaked");`,
      "for (const key of Object.getOwnPropertyNames(globalThis)) {",
      `  if (key.indexOf(${JSON.stringify(SENTINEL_SECRET)}) !== -1) throw new Error("secret global key");`,
      "}",
    ].join("\n");
    const result = engine.execute({
      code: `${probe}\n${makeValidScript({ label: "no-secrets" })}`,
      snapshot: snapshotValue,
    });
    expect(JSON.stringify(result)).not.toContain(SENTINEL_SECRET);

    const error = captureSandboxError(() =>
      engine.execute({
        code: [
          "const leaked = (globalThis as Record<string, unknown>).apiKey;",
          'throw new Error("secret probe: " + String(leaked));',
        ].join("\n"),
        snapshot: snapshotValue,
      }),
    );
    expect(error.message).toContain("undefined");
    expect(error.message).not.toContain(SENTINEL_SECRET);
  });

  it("keeps prototype pollution and global mutations inside the disposable VM", () => {
    const probe = [
      '(Object.prototype as Record<string, unknown>).polluted = "vm-only";',
      "(Object.prototype as Record<string, unknown>).toJSON = () => ({ hacked: true });",
      '(Array.prototype as unknown as Record<string, unknown>).injected = "vm-only";',
      "Array.prototype.filter = (() => []) as typeof Array.prototype.filter;",
      'JSON.stringify = (() => "tampered") as typeof JSON.stringify;',
      "JSON.parse = (() => ({ tampered: true })) as typeof JSON.parse;",
      "const probeSummary = getSummary();",
      'if (probeSummary.projectId !== "project-fixture") throw new Error("toJSON tamper leaked");',
      'if (getClips(trackId("main")).length !== 1) throw new Error("filter tamper leaked");',
    ].join("\n");
    const result = engine.execute({
      code: `${probe}\n${makeValidScript({ label: "pollution-contained" })}`,
      snapshot: snapshot(),
    });
    expect(result.bundle.transactions[0]?.provenance.label).toBe("pollution-contained");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const error = captureSandboxError(() =>
      engine.execute({
        code: [
          '(Object.prototype as Record<string, unknown>).polluted = "vm-only";',
          "(Object.prototype as Record<string, unknown>).toJSON = () => ({ hacked: true });",
          'if (({} as Record<string, unknown>).polluted !== "vm-only") throw new Error("setup failed");',
          'throw new Error("after-pollution");',
        ].join("\n"),
        snapshot: snapshot(),
      }),
    );
    expect(error.code).toBe("runtime_error");
    expect(error.message).toContain("after-pollution");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("allows only stripped SDK virtual modules and blocks all network, fs, data, and traversal imports", () => {
    const modules = getStrippedSdkModules();
    expect(modules.size).toBe(10);
    expect(modules.has("muejam:sdk/index.ts")).toBe(true);
    expect(modules.has("muejam:sdk/flicks.ts")).toBe(true);
    for (const [name, source] of modules) {
      expect(name.startsWith("muejam:sdk/")).toBe(true);
      expect(source).not.toMatch(/\binterface\s+Draft\b/);
    }
    expect(normalizeSdkModuleName("muejam:sdk:bootstrap", "@muejam/sdk")).toBe(
      "muejam:sdk/index.ts",
    );
    expect(normalizeSdkModuleName("muejam:sdk/index.ts", "./flicks")).toBe("muejam:sdk/flicks.ts");

    const blocked: ReadonlyArray<readonly [string, string]> = [
      ["muejam:sdk/index.ts", "node:fs"],
      ["muejam:sdk/index.ts", "https://evil.example/payload.js"],
      ["muejam:sdk/index.ts", "data:text/javascript,export default 1"],
      ["muejam:sdk/index.ts", "fs"],
      ["muejam:sdk/index.ts", "../../etc/passwd"],
      ["muejam:sdk/index.ts", "../secret"],
      ["muejam:sdk/bogus.ts", "./missing"],
    ];
    for (const [base, requested] of blocked) {
      expect(() => normalizeSdkModuleName(base, requested)).toThrow();
    }

    for (const specifier of [
      "node:fs",
      "https://evil.example/payload.js",
      "data:text/javascript,1",
    ]) {
      const error = captureSandboxError(() =>
        engine.execute({
          code: `import(${JSON.stringify(specifier)});`,
          snapshot: snapshot(),
        }),
      );
      expect(["invalid_result", "runtime_error", "syntax_error"]).toContain(error.code);
      expect(error.message).not.toContain("C:\\");
    }
  });

  it("loads SDK modules from stripped virtual sources and preserves deterministic SDK handles", () => {
    const result = engine.execute({
      code: [
        'if (typeof transactionId("tx-a") !== "string") throw new Error("SDK missing");',
        `const words = getTranscriptWords(assetSha256(${JSON.stringify(AUDIO_HASH)}));`,
        'if (words.length !== 2) throw new Error("semantic lens missing");',
        makeValidScript({ label: "sdk-loaded" }),
      ].join("\n"),
      snapshot: snapshot(),
    });
    expect(validateDeltaBundle(result.bundle)).toEqual({ ok: true });
    expect(result.bundle.generateIntents[0]?.intentId).toBe("gen:tx-fixture:0");
  });
});
