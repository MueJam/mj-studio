// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: bounded library validators keep graph invariants co-located
import {
  COMPONENT_SCHEMA_VERSION,
  type ComponentDefinition,
  type ComponentElement,
  MAX_COMPONENT_ID_CHARS,
  MAX_COMPONENT_NODES,
} from "./components";
import { isPlainRecord, validateElementTree } from "./components-validate-node";
import type { ValidationResult } from "./intents";

const ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function validateComponentHeader(def: ComponentDefinition, errors: string[]): void {
  if (!isPlainRecord(def)) {
    errors.push("component must be an object.");
    return;
  }
  if (def.schemaVersion !== COMPONENT_SCHEMA_VERSION) {
    errors.push(`component.schemaVersion must be ${COMPONENT_SCHEMA_VERSION}.`);
  }
  if (
    typeof def.id !== "string" ||
    !ID_REGEX.test(def.id) ||
    def.id.length > MAX_COMPONENT_ID_CHARS
  ) {
    errors.push("component.id is invalid.");
  }
  if (typeof def.name !== "string" || def.name.trim().length === 0 || def.name.length > 160) {
    errors.push("component.name must be 1..160 chars.");
  }
  for (const field of ["widthPx", "heightPx"] as const) {
    const value = def[field];
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > 8_192) {
      errors.push(`component.${field} must be an integer in 1..8192.`);
    }
  }
  if (
    typeof def.fpsNum !== "number" ||
    !Number.isSafeInteger(def.fpsNum) ||
    def.fpsNum < 1 ||
    def.fpsNum > 240_000
  ) {
    errors.push("component.fpsNum is invalid.");
  }
  if (
    typeof def.fpsDen !== "number" ||
    !Number.isSafeInteger(def.fpsDen) ||
    def.fpsDen < 1 ||
    def.fpsDen > 10_000
  ) {
    errors.push("component.fpsDen is invalid.");
  }
  if (
    typeof def.durationInFrames !== "number" ||
    !Number.isSafeInteger(def.durationInFrames) ||
    def.durationInFrames < 1 ||
    def.durationInFrames > 10_800_000
  ) {
    errors.push("component.durationInFrames is invalid.");
  }
}

function collectRefs(def: ComponentDefinition, errors: string[], refs: Set<string>): void {
  if (def.root === undefined) return;
  const stack: ComponentElement[] = [def.root];
  let visited = 0;
  while (stack.length > 0 && visited <= MAX_COMPONENT_NODES + 1) {
    const node = stack.pop();
    if (node === undefined) break;
    visited += 1;
    if (node.type === "component-ref" && typeof node.componentId === "string") {
      refs.add(node.componentId);
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) stack.push(child);
    }
  }
  if (visited > MAX_COMPONENT_NODES) errors.push("component graph traversal exceeded node cap.");
}

function detectCycles(graph: ReadonlyMap<string, ReadonlySet<string>>, errors: string[]): void {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string): void => {
    if (visiting.has(id)) {
      errors.push(`component-ref cycle detected at "${id}".`);
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const next of graph.get(id) ?? []) visit(next);
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of graph.keys()) visit(id);
}

/** Validates one component definition, optionally against a registry of referenced components. */
export function validateComponentDefinition(
  def: ComponentDefinition,
  registry?: ReadonlyMap<string, ComponentDefinition>,
): ValidationResult {
  const errors: string[] = [];
  validateComponentHeader(def, errors);
  if (errors.length > 0) return { ok: false, errors };
  validateElementTree(def.root, def.durationInFrames, errors);
  if (registry !== undefined) {
    const refs = new Set<string>();
    collectRefs(def, errors, refs);
    for (const ref of refs) {
      if (!registry.has(ref)) errors.push(`component-ref "${ref}" is not in the library.`);
    }
    if (registry.has(def.id)) {
      const graph = new Map<string, Set<string>>();
      const addAll = (component: ComponentDefinition): void => {
        const set = new Set<string>();
        collectRefs(component, errors, set);
        graph.set(component.id, set);
      };
      addAll(def);
      for (const component of registry.values()) addAll(component);
      detectCycles(graph, errors);
    }
  }
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

/** Validates a component library: unique ids, valid ASTs, and acyclic refs. */
export function validateComponentLibrary(
  components: readonly ComponentDefinition[],
  externalRegistry?: ReadonlyMap<string, ComponentDefinition>,
): ValidationResult {
  const errors: string[] = [];
  if (!Array.isArray(components)) return { ok: false, errors: ["components must be an array."] };
  if (components.length > 100) errors.push("component library exceeds 100 components.");
  const map = new Map<string, ComponentDefinition>();
  for (const def of components) {
    if (isPlainRecord(def) && typeof def.id === "string") {
      if (map.has(def.id) || externalRegistry?.has(def.id)) {
        errors.push(`duplicate component id "${def.id}".`);
      }
      map.set(def.id, def as unknown as ComponentDefinition);
    }
  }
  for (const def of components) {
    const result = validateComponentDefinition(def as ComponentDefinition);
    if (!result.ok) {
      for (const err of result.errors) errors.push(`component[${def?.id ?? "?"}]: ${err}`);
    }
  }
  const graph = new Map<string, Set<string>>();
  for (const def of components) {
    const refs = new Set<string>();
    collectRefs(def, errors, refs);
    for (const ref of refs) {
      if (!map.has(ref) && !(externalRegistry?.has(ref) ?? false)) {
        errors.push(`component "${def.id}" references missing component "${ref}".`);
      }
    }
    graph.set(def.id, refs);
  }
  if (externalRegistry !== undefined) {
    for (const [id, ext] of externalRegistry) {
      if (!graph.has(id)) {
        const refs = new Set<string>();
        collectRefs(ext, errors, refs);
        graph.set(id, refs);
      }
    }
  }
  detectCycles(graph, errors);
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}
