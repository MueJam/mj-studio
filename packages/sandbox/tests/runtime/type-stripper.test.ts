import { describe, expect, it } from "vitest";
import { SandboxError } from "../../src/runtime/errors";
import { MAX_SOURCE_CHARS } from "../../src/runtime/limits";
import { stripErasableTypes } from "../../src/runtime/type-stripper";

describe("ts-blank-space type stripper", () => {
  it("strips erasable TypeScript while preserving exact line and column offsets", () => {
    const source = [
      "interface Draft { readonly name: string }",
      "type Mode = 'dry_run' | 'propose';",
      "const value: number = 41;",
      "function bump(input: number): number {",
      "  return input + 1;",
      "}",
      "const result = bump(value) as number;",
      "result satisfies number;",
    ].join("\n");

    const stripped = stripErasableTypes(source);

    expect(stripped.code.split("\n")).toHaveLength(source.split("\n").length);
    expect(stripped.code).toHaveLength(source.length);
    expect(stripped.code).not.toContain("interface Draft");
    expect(stripped.code).not.toContain("type Mode");
    expect(stripped.code).not.toContain(": number");
    expect(stripped.code).not.toContain(" as number");
    expect(stripped.code).not.toContain(" satisfies ");
    const returnMarker = "return input + 1;";
    expect(stripped.code.indexOf(returnMarker)).toBe(source.indexOf(returnMarker));
    expect(stripped.code.indexOf("bump(value)")).toBe(source.indexOf("bump(value)"));
    expect(stripped.lineCount).toBe(source.split("\n").length);
  });

  it("rejects non-erasable enum, namespace, and parameter property syntax with 1-based line/column", () => {
    const cases = [
      { source: "const ok: number = 1;\nenum Mode { A, B }\n", line: 2, column: 1 },
      {
        source: "const ok: number = 1;\nnamespace Runtime { export const x = 1; }\n",
        line: 2,
        column: 1,
      },
      {
        source: "const ok: number = 1;\nclass Box { constructor(public value: number) {} }\n",
        line: 2,
        column: 25,
      },
    ];

    for (const testCase of cases) {
      expect(() => stripErasableTypes(testCase.source)).toThrowError(SandboxError);
      try {
        stripErasableTypes(testCase.source);
      } catch (error) {
        expect(error).toBeInstanceOf(SandboxError);
        const sandboxError = error as SandboxError;
        expect(sandboxError.code).toBe("type_syntax_error");
        expect(sandboxError.line).toBe(testCase.line);
        expect(sandboxError.column).toBe(testCase.column);
      }
    }
  });

  it("enforces the source character cap before parsing", () => {
    const oversized = " ".repeat(MAX_SOURCE_CHARS + 1);
    try {
      stripErasableTypes(oversized);
      throw new Error("expected oversized source to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(SandboxError);
      expect((error as SandboxError).code).toBe("limit_exceeded");
    }
  });

  it("accepts non-type malformed JS so QuickJS can report its own syntax error", () => {
    const source = "const value: number = 1;\nconst broken = ;\n";
    const stripped = stripErasableTypes(source);
    expect(stripped.code.split("\n")).toHaveLength(source.split("\n").length);
    expect(stripped.code).toContain("const broken = ;");
  });
});
