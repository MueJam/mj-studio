/** Maximum nesting depth accepted by `canonicalizeJson` (root container is depth `0`). */
export const MAX_CANONICAL_JSON_DEPTH = 32;

/** Maximum total visited stack frames preventing exponential shared-reference DAG DoS. */
export const MAX_CANONICAL_JSON_NODES = 10_000;

type StackFrame =
  | {
      readonly kind: "value";
      readonly value: unknown;
      readonly depth: number;
      readonly inArray: boolean;
    }
  | { readonly kind: "emit"; readonly text: string }
  | { readonly kind: "leave"; readonly ref: object };

function serializePrimitive(value: unknown, inArray: boolean): string {
  if (value === null) {
    return "null";
  }
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "number": {
      if (!Number.isFinite(value)) {
        throw new RangeError(`canonicalizeJson rejects non-finite number: ${value}.`);
      }
      return JSON.stringify(Object.is(value, -0) ? 0 : value);
    }
    case "string":
      return JSON.stringify(value);
    case "undefined":
      if (inArray) {
        return "null";
      }
      throw new TypeError("canonicalizeJson rejects undefined at root.");
    case "bigint":
      throw new TypeError("canonicalizeJson rejects BigInt values.");
    case "function":
      throw new TypeError("canonicalizeJson rejects function values.");
    case "symbol":
      throw new TypeError("canonicalizeJson rejects symbol values.");
    default:
      throw new TypeError(`canonicalizeJson rejects unsupported value type: ${typeof value}.`);
  }
}

function pushArrayFrames(stack: StackFrame[], items: readonly unknown[], depth: number): void {
  stack.push({ kind: "emit", text: "]" });
  for (let index = items.length - 1; index >= 0; index -= 1) {
    stack.push({
      kind: "value",
      value: items[index],
      depth: depth + 1,
      inArray: true,
    });
    if (index > 0) {
      stack.push({ kind: "emit", text: "," });
    }
  }
  stack.push({ kind: "emit", text: "[" });
}

function pushObjectFrames(
  stack: StackFrame[],
  record: Record<string, unknown>,
  depth: number,
): void {
  const keys = Object.keys(record).filter((key) => record[key] !== undefined);
  keys.sort();
  stack.push({ kind: "emit", text: "}" });
  for (let index = keys.length - 1; index >= 0; index -= 1) {
    const key = keys[index];
    if (key === undefined) {
      continue;
    }
    stack.push({
      kind: "value",
      value: record[key],
      depth: depth + 1,
      inArray: false,
    });
    stack.push({ kind: "emit", text: `${JSON.stringify(key)}:` });
    if (index > 0) {
      stack.push({ kind: "emit", text: "," });
    }
  }
  stack.push({ kind: "emit", text: "{" });
}

function pushContainerFrames(
  stack: StackFrame[],
  ancestors: Set<object>,
  container: object,
  depth: number,
): void {
  if (ancestors.has(container)) {
    throw new RangeError("canonicalizeJson detected a circular reference.");
  }
  if (depth > MAX_CANONICAL_JSON_DEPTH) {
    throw new RangeError(
      `canonicalizeJson exceeded max nesting depth of ${MAX_CANONICAL_JSON_DEPTH}.`,
    );
  }
  ancestors.add(container);
  stack.push({ kind: "leave", ref: container });
  if (Array.isArray(container)) {
    pushArrayFrames(stack, container, depth);
    return;
  }
  pushObjectFrames(stack, container as Record<string, unknown>, depth);
}

function assertNodeBudget(visitedNodes: number): void {
  if (visitedNodes > MAX_CANONICAL_JSON_NODES) {
    throw new RangeError(
      `canonicalizeJson exceeded MAX_CANONICAL_JSON_NODES (${MAX_CANONICAL_JSON_NODES}).`,
    );
  }
}

/**
 * Deterministically serialize any JSON-compatible value with lexicographically sorted object keys,
 * `-0` normalized to `0`, `undefined` object properties omitted (and array `undefined` serialized
 * as `null`), strict rejection of non-JSON primitives/non-finite numbers, cycle detection that
 * allows shared non-circular sub-objects, and explicit depth/node bounds.
 */
export function canonicalizeJson(value: unknown): string {
  const output: string[] = [];
  const ancestors = new Set<object>();
  const stack: StackFrame[] = [{ kind: "value", value, depth: 0, inArray: false }];
  let visitedNodes = 0;

  while (stack.length > 0) {
    const frame = stack.pop();
    if (frame === undefined) continue;
    if (frame.kind === "emit") {
      output.push(frame.text);
      continue;
    }
    if (frame.kind === "leave") {
      ancestors.delete(frame.ref);
      continue;
    }
    visitedNodes += 1;
    assertNodeBudget(visitedNodes);
    if (frame.value !== null && typeof frame.value === "object") {
      pushContainerFrames(stack, ancestors, frame.value, frame.depth);
      continue;
    }
    output.push(serializePrimitive(frame.value, frame.inArray));
  }

  return output.join("");
}
