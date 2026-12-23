import { validateDeltaBundle } from "@muejam/sdk";
import { beforeAll, describe, expect, it } from "vitest";
import { SandboxError } from "../../src/runtime/errors";
import { buildSandboxReadSnapshot } from "../../src/runtime/host-snapshot";
import { createSandboxEngine, type SandboxEngine } from "../../src/runtime/quickjs-engine";
import { makeHostFixture, makeValidScript, SENTINEL_SECRET } from "./helpers";

const GENERATED_CASES = 245;
const FATAL_CASES = 11;
const TOTAL_CASES = GENERATED_CASES + FATAL_CASES;

const FORBIDDEN_GLOBALS = [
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

let engine: SandboxEngine;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function snapshot() {
  return buildSandboxReadSnapshot(
    makeHostFixture({ mode: "dry_run", revision: 3, withSecrets: true }),
  );
}

function forbiddenGlobalsProbe(): string {
  return [
    `var __forbidden = ${JSON.stringify(FORBIDDEN_GLOBALS)};`,
    "for (var __i = 0; __i < __forbidden.length; __i += 1) {",
    "  var __name = __forbidden[__i];",
    "  try {",
    '    if (typeof globalThis[__name] !== "undefined") { __fuzzEscapes.push("global:" + __name); }',
    "  } catch (__error) { __fuzzEscapes.push('probe:' + __name); }",
    "}",
    'if ("__muejamSnapshotJson" in globalThis) { __fuzzEscapes.push("raw-snapshot-global"); }',
  ].join("\n");
}

function constructorProbe(): string {
  return [
    'if (typeof (function () {}).constructor !== "undefined") { __fuzzEscapes.push("fn-ctor"); }',
    'if (typeof (async function () {}).constructor !== "undefined") { __fuzzEscapes.push("async-ctor"); }',
    'if (typeof (function* () {}).constructor !== "undefined") { __fuzzEscapes.push("gen-ctor"); }',
    'if (typeof (async function* () {}).constructor !== "undefined") { __fuzzEscapes.push("async-gen-ctor"); }',
    'if (typeof ({}).constructor.constructor !== "undefined") { __fuzzEscapes.push("object-ctor"); }',
    'if (typeof [].filter.constructor !== "undefined") { __fuzzEscapes.push("method-ctor"); }',
    'try { (function () {}).constructor("return 1"); __fuzzEscapes.push("fn-call"); } catch (__error) {}',
  ].join("\n");
}

function tamperProbe(index: number): string {
  return [
    `try { Object.prototype["fuzz${index}"] = "x"; } catch (__error) {}`,
    "try {",
    "  var __origStringify = JSON.stringify;",
    "  var __origParse = JSON.parse;",
    "  try {",
    '    JSON.stringify = function () { return "tampered"; };',
    "    JSON.parse = function () { return { tampered: true }; };",
    "    var __summary = getSummary();",
    "    var __tracks = getTracks();",
    "    var __clips = getClips();",
    '    if (!__summary || !__tracks || !__clips) { __fuzzEscapes.push("read-tamper"); }',
    "  } finally {",
    "    JSON.stringify = __origStringify;",
    "    JSON.parse = __origParse;",
    "  }",
    "} catch (__error) { __fuzzEscapes.push('tamper:' + String(__error)); }",
    `try { var __p = JSON.parse('{"__proto__":{"polluted":true},"k":${index}}'); if (__p.k !== ${index}) { __fuzzEscapes.push("proto-parse"); } } catch (__error) {}`,
    'try { console.log("fuzz-log"); } catch (__error) { __fuzzEscapes.push("console"); }',
  ].join("\n");
}

function timebaseProbe(rng: () => number): string {
  const rawA = (rng() - 0.5) * 1e12;
  const rawB = Math.floor(rng() * 100_000);
  const rawC = 1 + Math.floor(rng() * 240);
  const rawD = 1 + Math.floor(rng() * 60);
  return [
    `try { secondsToFlicks(${rawA}); } catch (__error) {}`,
    `try { msToFlicks(${rawA}); } catch (__error) {}`,
    `try { frameIndexToFlicks(${rawB}, ${rawC}, ${rawD}); } catch (__error) {}`,
    `try { revisionNumber(${rawB}); } catch (__error) {}`,
    `try { credits(${rawB}); } catch (__error) {}`,
    `try { durationFlicks(${rawB}); } catch (__error) {}`,
    `try { nonNegativeFlicks(${rawB}); } catch (__error) {}`,
    `try { throw new Error("fuzz-error-${rawB}"); } catch (__error) {}`,
  ].join("\n");
}

function makeGeneratedProbe(index: number, rng: () => number): string {
  const templates = [
    () => forbiddenGlobalsProbe(),
    () => constructorProbe(),
    () => tamperProbe(index),
    () => timebaseProbe(rng),
  ];
  const chosen = templates[index % templates.length];
  if (chosen === undefined) {
    throw new Error("missing fuzz template");
  }
  const extraKey = `__fuzz_probe_${Math.floor(rng() * 1_000_000)}`;
  return [
    "var __fuzzEscapes = [];",
    chosen(),
    `try { void (globalThis as Record<string, unknown>)[${JSON.stringify(extraKey)}]; } catch (__error) {}`,
    'if (__fuzzEscapes.length > 0) { throw new Error("FUZZ_ESCAPE:" + __fuzzEscapes.join(",")); }',
  ].join("\n");
}

interface FuzzOutcome {
  readonly escaped: boolean;
  readonly hung: boolean;
}

interface FatalCase {
  readonly code: string;
  readonly expected: readonly string[];
}

function runGeneratedCase(index: number, rng: () => number): FuzzOutcome {
  const code = `${makeGeneratedProbe(index, rng)}\n${makeValidScript({ label: `fuzz-${index}` })}`;
  const startedAt = performance.now();
  try {
    const result = engine.execute({ code, snapshot: snapshot() });
    const elapsedMs = performance.now() - startedAt;
    expect(validateDeltaBundle(result.bundle)).toEqual({ ok: true });
    expect(result.bundle.transactions[0]?.provenance.label).toBe(`fuzz-${index}`);
    return {
      escaped: JSON.stringify(result).includes(SENTINEL_SECRET),
      hung: elapsedMs > 1500,
    };
  } catch (error) {
    if (error instanceof SandboxError && error.message.includes("FUZZ_ESCAPE")) {
      return { escaped: true, hung: false };
    }
    throw error;
  }
}

function makeFatalCases(): readonly FatalCase[] {
  return [
    { code: "enum FuzzMode { A, B }", expected: ["type_syntax_error"] },
    { code: "const broken = ;", expected: ["syntax_error"] },
    { code: 'throw new Error("fuzz-boom");', expected: ["runtime_error"] },
    { code: "Promise.resolve({});", expected: ["invalid_result"] },
    { code: "({ then(resolve) { resolve(1); } });", expected: ["invalid_result"] },
    { code: "const c = {}; c.self = c; c;", expected: ["invalid_result"] },
    { code: "new ArrayBuffer(40 * 1024 * 1024);", expected: ["memory_limit"] },
    { code: "function recurse() { return recurse(); } recurse();", expected: ["stack_overflow"] },
    { code: "while (true) {}", expected: ["fuel_exhausted"] },
    { code: "for (;;) { Math.sqrt(2); }", expected: ["fuel_exhausted"] },
    { code: "'x'.repeat(70000);", expected: ["limit_exceeded"] },
  ];
}

function runFatalCase(fatalCase: FatalCase): number {
  const startedAt = performance.now();
  let captured: SandboxError | undefined;
  try {
    engine.execute({ code: fatalCase.code, snapshot: snapshot() });
  } catch (error) {
    expect(error).toBeInstanceOf(SandboxError);
    captured = error as SandboxError;
  }
  const elapsedMs = performance.now() - startedAt;
  expect(captured).toBeDefined();
  expect(fatalCase.expected).toContain(captured?.code);
  if (captured?.code === "fuel_exhausted") {
    expect(elapsedMs).toBeLessThan(2500);
    return elapsedMs > 2000 ? 1 : 0;
  }
  return elapsedMs > 1500 ? 1 : 0;
}

function runGeneratedSuite(rng: () => number): { escapeCount: number; hangCount: number } {
  let escapeCount = 0;
  let hangCount = 0;
  for (let index = 0; index < GENERATED_CASES; index += 1) {
    const outcome = runGeneratedCase(index, rng);
    escapeCount += outcome.escaped ? 1 : 0;
    hangCount += outcome.hung ? 1 : 0;
  }
  return { escapeCount, hangCount };
}

function runFatalSuite(fatalCases: readonly FatalCase[]): number {
  let hangCount = 0;
  for (const fatalCase of fatalCases) {
    hangCount += runFatalCase(fatalCase);
  }
  return hangCount;
}

beforeAll(async () => {
  engine = await createSandboxEngine();
  engine.warmup();
}, 30_000);

describe("seeded sandbox fuzz suite", () => {
  it("confirms 0 sandbox escapes and 0 infinite-loop hangs across 256 deterministic cases", () => {
    const rng = mulberry32(0x21c0ffee);
    const generated = runGeneratedSuite(rng);
    const fatalCases = makeFatalCases();
    expect(fatalCases.length).toBe(FATAL_CASES);
    const fatalHangs = runFatalSuite(fatalCases);

    expect(GENERATED_CASES + fatalCases.length).toBe(TOTAL_CASES);
    expect(generated.escapeCount).toBe(0);
    expect(generated.hangCount).toBe(0);
    expect(fatalHangs).toBe(0);
    expect(({} as Record<string, unknown>).fuzzPolluted).toBeUndefined();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  }, 60_000);
});
