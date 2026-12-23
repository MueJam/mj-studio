import { validateDeltaBundle } from "@muejam/sdk";
import { beforeAll, describe, expect, it } from "vitest";
import { SandboxError } from "../../src/runtime/errors";
import { buildSandboxReadSnapshot } from "../../src/runtime/host-snapshot";
import { createSandboxEngine, type SandboxEngine } from "../../src/runtime/quickjs-engine";
import { makeHostFixture, makeValidScript } from "./helpers";

let engine: SandboxEngine;

function snapshot(mode: "dry_run" | "propose" = "dry_run") {
  return buildSandboxReadSnapshot(makeHostFixture({ mode }));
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

describe("QuickJS sandbox execution", () => {
  it("strips erasable TypeScript and emits a validated frozen DeltaBundle with metrics", () => {
    const result = engine.execute({
      code: makeValidScript({ label: "exec-ok" }),
      snapshot: snapshot(),
    });

    expect(validateDeltaBundle(result.bundle)).toEqual({ ok: true });
    expect(result.bundle.mode).toBe("dry_run");
    expect(result.bundle.baseRev).toBe(3);
    expect(result.bundle.transactions).toHaveLength(1);
    expect(result.bundle.generateIntents).toHaveLength(1);
    expect(result.bundle.generateIntents[0]?.intentId).toMatch(/^gen:tx-fixture:0$/);
    expect(result.bundle.transactions[0]?.provenance.label).toBe("exec-ok");
    expect(Object.isFrozen(result.bundle)).toBe(true);
    expect(Object.isFrozen(result.bundle.transactions)).toBe(true);
    expect(result.metrics.startupMs).toBeGreaterThan(0);
    expect(result.metrics.stripMs).toBeGreaterThanOrEqual(0);
    expect(result.metrics.execMs).toBeGreaterThanOrEqual(0);
    expect(result.metrics.memoryUsedBytes).toBeGreaterThan(0);
  });

  it("serves filtered read helpers with fresh clones and ignores global JSON tampering", () => {
    const probe = [
      "const readProbe = getSummary();",
      'if (readProbe.projectId !== "project-fixture") throw new Error("summary mismatch");',
      'const mainClips = getClips(trackId("main"));',
      'const audioClips = getClips(trackId("audio-1"));',
      'if (mainClips.length !== 1 || audioClips.length !== 0) throw new Error("clip filters failed");',
      `const matchedWords = getTranscriptWords(assetSha256(${JSON.stringify("b".repeat(64))}));`,
      `const emptyWords = getTranscriptWords(assetSha256(${JSON.stringify("a".repeat(64))}));`,
      'if (matchedWords.length !== 2 || emptyWords.length !== 0) throw new Error("word filters failed");',
      `const silences = getSilences(assetSha256("${"b".repeat(64)}"));`,
      'if (silences.length !== 1) throw new Error("silence filter failed");',
      "const tracksFirst = getTracks();",
      'tracksFirst.push({ trackId: "evil", kind: "overlay", name: "Evil", muted: false, locked: false, clipCount: 0 });',
      'if (getTracks().length !== 2) throw new Error("track mutation leaked");',
      'readProbe.projectId = "mutated";',
      'if (getSummary().projectId !== "project-fixture") throw new Error("summary mutation leaked");',
      'JSON.stringify = (() => "tampered") as typeof JSON.stringify;',
      "JSON.parse = (() => ({ hacked: true })) as typeof JSON.parse;",
      'console.log("noop console");',
    ].join("\n");
    const result = engine.execute({
      code: `${probe}\n${makeValidScript({ label: "read-helpers" })}`,
      snapshot: snapshot(),
    });

    expect(validateDeltaBundle(result.bundle)).toEqual({ ok: true });
    expect(result.bundle.transactions[0]?.provenance.label).toBe("read-helpers");
    expect(result.bundle.baseRev).toBe(3);
  });

  it("reports runtime and syntax errors with original TypeScript line/column coordinates", () => {
    const runtimeSource =
      "const ok: number = 1;\nconst other: string = 'x';\nthrow new Error('boom');\n";
    const runtimeError = captureSandboxError(() =>
      engine.execute({ code: runtimeSource, snapshot: snapshot() }),
    );
    expect(runtimeError.code).toBe("runtime_error");
    expect(runtimeError.line).toBe(3);
    expect(runtimeError.column).toBe((runtimeSource.split("\n")[2] ?? "").indexOf("Error") + 1);
    expect(runtimeError.message).toContain("boom");

    const syntaxSource = "const ok: number = 1;\nconst broken = ;\n";
    const syntaxError = captureSandboxError(() =>
      engine.execute({ code: syntaxSource, snapshot: snapshot() }),
    );
    expect(syntaxError.code).toBe("syntax_error");
    expect(syntaxError.line).toBe(2);
    expect(syntaxError.column).toBeGreaterThan(0);
  });

  it("rejects non-erasable TypeScript before executing in QuickJS", () => {
    const error = captureSandboxError(() =>
      engine.execute({
        code: "const ok: number = 1;\nenum Mode { A, B }\n",
        snapshot: snapshot(),
      }),
    );
    expect(error.code).toBe("type_syntax_error");
    expect(error.line).toBe(2);
    expect(error.column).toBe(1);
  });

  it("rejects non-bundle, promise, thenable, cyclic, wrong-mode, and mismatched-revision results", () => {
    const cases = [
      "1 + 1",
      "Promise.resolve({ ok: true })",
      "({ then(resolve: (value: unknown) => void) { resolve(1); } })",
      "const cyclic: { self?: unknown } = {}; cyclic.self = cyclic; cyclic;",
      makeValidScript({ mode: "propose", label: "wrong-mode" }),
    ];
    for (const code of cases) {
      const error = captureSandboxError(() => engine.execute({ code, snapshot: snapshot() }));
      expect(["invalid_result", "limit_exceeded"]).toContain(error.code);
    }

    const revisionError = captureSandboxError(() =>
      engine.execute({ code: makeValidScript(), snapshot: snapshot(), baseRev: 99 }),
    );
    expect(revisionError.code).toBe("invalid_result");
    expect(revisionError.message).toMatch(/baseRev|revision/i);
  });

  it("isolates state between executions", () => {
    const first = engine.execute({
      code: `globalThis.marker = "leaked";\n${makeValidScript({ label: "first" })}`,
      snapshot: snapshot(),
    });
    expect(first.bundle.transactions[0]?.provenance.label).toBe("first");

    const second = engine.execute({
      code: [
        'if (typeof (globalThis as Record<string, unknown>).marker !== "undefined") throw new Error("state leaked");',
        makeValidScript({ label: "second" }),
      ].join("\n"),
      snapshot: snapshot(),
    });
    expect(second.bundle.transactions[0]?.provenance.label).toBe("second");
  });

  it("supports propose mode snapshots and validates matching mode", () => {
    const result = engine.execute({
      code: makeValidScript({ mode: "propose", label: "propose-ok" }),
      snapshot: snapshot("propose"),
    });
    expect(result.bundle.mode).toBe("propose");
    expect(validateDeltaBundle(result.bundle)).toEqual({ ok: true });
  });
});
