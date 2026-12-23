import tsBlankSpace from "ts-blank-space";
import { SandboxError } from "./errors";
import { MAX_SOURCE_CHARS } from "./limits";

export interface StrippedSource {
  readonly code: string;
  readonly sourceChars: number;
  readonly lineCount: number;
}

interface SourcePosition {
  readonly line: number;
  readonly column: number;
}

function countLines(source: string): number {
  let lines = 1;
  for (let i = 0; i < source.length; i += 1) {
    if (source.charCodeAt(i) === 10) {
      lines += 1;
    }
  }
  return lines;
}

function skipLineComment(source: string, start: number, limit: number): number {
  let index = start + 2;
  while (index < limit && source[index] !== "\n") {
    index += 1;
  }
  return index;
}

function skipBlockComment(source: string, start: number, limit: number): number {
  let index = start + 2;
  while (index < limit && !(source[index] === "*" && source[index + 1] === "/")) {
    index += 1;
  }
  return Math.min(limit, index + 2);
}

function skipTrivia(source: string, start: number, end: number): number {
  let index = Math.max(0, start);
  const limit = Math.min(source.length, Math.max(index, end));
  while (index < limit) {
    const char = source.charAt(index);
    if (char !== "" && /\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === "/" && source[index + 1] === "/") {
      index = skipLineComment(source, index, limit);
      continue;
    }
    if (char === "/" && source[index + 1] === "*") {
      index = skipBlockComment(source, index, limit);
      continue;
    }
    break;
  }
  return index;
}

function positionFromOffset(source: string, offset: number): SourcePosition {
  const clamped = Math.max(0, Math.min(source.length, offset));
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < clamped; i += 1) {
    if (source.charCodeAt(i) === 10) {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: clamped - lineStart + 1 };
}

/**
 * Blanks erasable TypeScript in place via `ts-blank-space`, preserving exact line/column offsets.
 * Unsupported non-erasable syntax that ts-blank-space reports through `onError` (enum, namespace,
 * parameter properties, etc.) becomes an immediate typed `type_syntax_error`; other invalid syntax
 * passes through and is mapped from QuickJS's `script.ts` stack location.
 */
export function stripErasableTypes(source: string, filename = "script.ts"): StrippedSource {
  if (typeof source !== "string") {
    throw new SandboxError("invalid_request", "Sandbox source must be a string.");
  }
  if (source.length > MAX_SOURCE_CHARS) {
    throw new SandboxError(
      "limit_exceeded",
      `Sandbox source exceeds the ${MAX_SOURCE_CHARS} character limit.`,
    );
  }

  let firstError: SourcePosition | undefined;
  let code: string;
  try {
    code = tsBlankSpace(source, (node) => {
      if (firstError === undefined) {
        const start = skipTrivia(
          source,
          (node as { pos?: number }).pos ?? 0,
          (node as { end?: number }).end ?? source.length,
        );
        firstError = positionFromOffset(source, start);
      }
    });
  } catch (error) {
    throw new SandboxError("type_syntax_error", "TypeScript parsing failed.", {
      cause: error,
    });
  }

  if (firstError !== undefined) {
    const { line, column } = firstError;
    throw new SandboxError(
      "type_syntax_error",
      `Unsupported non-erasable TypeScript syntax at ${filename}:${line}:${column}.`,
      { line, column },
    );
  }

  return {
    code,
    sourceChars: source.length,
    lineCount: countLines(source),
  };
}
