// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: bounded AST validators keep limits co-located
import {
  ANIMATABLE_PROPERTIES,
  CONTAINER_TYPES,
  type ComponentElement,
  EASING_NAMES,
  ELEMENT_TYPES,
  MAX_COMPONENT_DEPTH,
  MAX_COMPONENT_ID_CHARS,
  MAX_COMPONENT_KEYFRAMES,
  MAX_COMPONENT_NODES,
  MAX_COMPONENT_TEXT_CHARS,
} from "./components";
import { validateThreeScene } from "./components-three";

const ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const HEX_COLOR = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const ASSET_SRC_SAFE = /^(?:\/(?!\/)|asset:)/;
const TYPE_SET = new Set<string>(ELEMENT_TYPES);
const CONTAINER_SET = new Set<string>(CONTAINER_TYPES);
const ANIMATABLE_SET = new Set<string>(ANIMATABLE_PROPERTIES);
const EASING_SET = new Set<string>(EASING_NAMES);
const MAX_PROPS = 64;
const MAX_STRING_PROP = 4_096;
const MAX_JSON_PROP_DEPTH = 6;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function validateEasing(value: unknown, errors: string[], path: string): void {
  if (value === undefined) return;
  if (typeof value === "string") {
    if (!EASING_SET.has(value)) errors.push(`${path}.easing "${value}" is not supported.`);
    return;
  }
  if (
    !isPlainRecord(value) ||
    !Array.isArray(value.cubicBezier) ||
    value.cubicBezier.length !== 4
  ) {
    errors.push(`${path}.easing must be a named easing or cubicBezier tuple.`);
    return;
  }
  for (const point of value.cubicBezier) {
    if (typeof point !== "number" || !Number.isFinite(point)) {
      errors.push(`${path}.easing.cubicBezier must contain four finite numbers.`);
      return;
    }
  }
  const [x1, , x2] = value.cubicBezier as number[];
  if (x1 === undefined || x2 === undefined || x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) {
    errors.push(`${path}.easing.cubicBezier x values must be in [0, 1].`);
  }
}

function validateBinding(value: Record<string, unknown>, errors: string[], path: string): boolean {
  const keys = Object.keys(value);
  if (keys.length !== 1) return false;
  const key = keys[0] ?? "";
  if (key === "$prop") {
    if (typeof value.$prop !== "string" || !ID_REGEX.test(value.$prop)) {
      errors.push(`${path}.$prop must be a valid prop name.`);
    }
    return true;
  }
  if (["$frame", "$fps", "$durationInFrames", "$width", "$height"].includes(key)) {
    if (value[key] !== true) errors.push(`${path}.${key} must be true.`);
    return true;
  }
  return false;
}

function validatePropValue(value: unknown, errors: string[], path: string, depth = 0): void {
  if (depth > MAX_JSON_PROP_DEPTH) {
    errors.push(`${path} exceeds maximum prop depth.`);
    return;
  }
  if (value === null || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) errors.push(`${path} must be finite.`);
    return;
  }
  if (typeof value === "string") {
    if (value.length > MAX_STRING_PROP) errors.push(`${path} exceeds ${MAX_STRING_PROP} chars.`);
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 256) {
      errors.push(`${path} array exceeds 256 entries.`);
      return;
    }
    for (let i = 0; i < value.length; i += 1) {
      validatePropValue(value[i], errors, `${path}[${i}]`, depth + 1);
    }
    return;
  }
  if (isPlainRecord(value)) {
    if (validateBinding(value, errors, path)) return;
    const keys = Object.keys(value);
    if (keys.length > MAX_PROPS) errors.push(`${path} object exceeds ${MAX_PROPS} keys.`);
    for (const key of keys) {
      if (!ID_REGEX.test(key) || FORBIDDEN_KEYS.has(key)) {
        errors.push(`${path}.${key} is not an allowed property key.`);
        continue;
      }
      validatePropValue(value[key], errors, `${path}.${key}`, depth + 1);
    }
    return;
  }
  errors.push(`${path} is not a serializable prop value.`);
}

function validateProps(props: unknown, errors: string[], path: string): Record<string, unknown> {
  if (props === undefined) return {};
  if (!isPlainRecord(props)) {
    errors.push(`${path}.props must be a plain object.`);
    return {};
  }
  const keys = Object.keys(props);
  if (keys.length > MAX_PROPS) errors.push(`${path}.props exceeds ${MAX_PROPS} entries.`);
  for (const key of keys) {
    if (!ID_REGEX.test(key)) errors.push(`${path}.props key "${key}" is invalid.`);
    validatePropValue(props[key], errors, `${path}.props.${key}`);
  }
  return props;
}

function validateAnimations(
  animations: unknown,
  durationInFrames: number,
  errors: string[],
  path: string,
): void {
  if (animations === undefined) return;
  if (!isPlainRecord(animations)) {
    errors.push(`${path}.animations must be a plain object.`);
    return;
  }
  for (const [property, spec] of Object.entries(animations)) {
    if (!ANIMATABLE_SET.has(property)) {
      errors.push(`${path}.animations key "${property}" is not animatable.`);
    }
    if (!isPlainRecord(spec) || !Array.isArray(spec.frames)) {
      errors.push(`${path}.animations.${property} must have a frames array.`);
      continue;
    }
    const frames = spec.frames;
    if (frames.length === 0 || frames.length > MAX_COMPONENT_KEYFRAMES) {
      errors.push(
        `${path}.animations.${property} must have 1..${MAX_COMPONENT_KEYFRAMES} keyframes.`,
      );
      continue;
    }
    let previousFrame = -1;
    let firstType: "number" | "string" | null = null;
    for (let i = 0; i < frames.length; i += 1) {
      const kf = frames[i];
      const kp = `${path}.animations.${property}[${i}]`;
      if (!isPlainRecord(kf)) {
        errors.push(`${kp} must be an object.`);
        continue;
      }
      const frame = kf.frame;
      if (
        typeof frame !== "number" ||
        !Number.isSafeInteger(frame) ||
        frame < 0 ||
        frame > durationInFrames + 1_000_000
      ) {
        errors.push(`${kp}.frame must be a non-negative safe integer.`);
      } else {
        if (frame < previousFrame) errors.push(`${kp}.frame must be non-decreasing.`);
        previousFrame = frame;
      }
      const value = kf.value;
      if (typeof value === "number") {
        if (!Number.isFinite(value)) errors.push(`${kp}.value must be finite.`);
        if (firstType === "string") errors.push(`${kp}.value type must match other keyframes.`);
        firstType = firstType ?? "number";
      } else if (typeof value === "string") {
        if (!HEX_COLOR.test(value)) errors.push(`${kp}.value must be a hex color.`);
        if (firstType === "number") errors.push(`${kp}.value type must match other keyframes.`);
        firstType = firstType ?? "string";
      } else {
        errors.push(`${kp}.value must be a finite number or hex color.`);
      }
      validateEasing(kf.easing, errors, kp);
    }
  }
}

function validateNodeSemantics(
  node: ComponentElement,
  props: Record<string, unknown>,
  path: string,
  errors: string[],
): void {
  if (node.type === "text" && typeof props.text !== "string" && !isPlainRecord(props.text)) {
    errors.push(`${path}.props.text is required for text elements.`);
  }
  if (typeof props.text === "string" && props.text.length > MAX_COMPONENT_TEXT_CHARS) {
    errors.push(`${path}.props.text exceeds ${MAX_COMPONENT_TEXT_CHARS} chars.`);
  }
  if (node.type === "path" && typeof props.d !== "string") {
    errors.push(`${path}.props.d is required for path elements.`);
  }
  if (
    node.type === "component-ref" &&
    (typeof node.componentId !== "string" || !ID_REGEX.test(node.componentId))
  ) {
    errors.push(`${path}.componentId is required for component-ref.`);
  }
  if (
    node.type === "host-widget" &&
    (typeof node.hostWidgetId !== "string" || !ID_REGEX.test(node.hostWidgetId))
  ) {
    errors.push(`${path}.hostWidgetId is required for host-widget.`);
  }
  if (node.type === "image" || node.type === "video" || node.type === "audio") {
    const hasAsset = typeof props.assetId === "string" && ID_REGEX.test(props.assetId);
    const hasSrc = typeof props.src === "string" && ASSET_SRC_SAFE.test(props.src);
    if (!hasAsset && !hasSrc)
      errors.push(`${path} requires a safe props.assetId or same-origin props.src.`);
  }
  if (typeof props.src === "string" && !ASSET_SRC_SAFE.test(props.src)) {
    errors.push(`${path}.props.src is not an allowlisted asset path.`);
  }
  if (node.type === "three-scene") {
    const sceneResult = validateThreeScene(props.scene);
    if (!sceneResult.ok) {
      for (const err of sceneResult.errors) errors.push(`${path}.${err}`);
    }
  }
}

export function validateElementTree(
  root: ComponentElement,
  durationInFrames: number,
  errors: string[],
): void {
  const ids = new Set<string>();
  interface Frame {
    readonly node: ComponentElement;
    readonly path: string;
    readonly depth: number;
    readonly parentEnd: number;
  }
  const stack: Frame[] = [{ node: root, path: "root", depth: 1, parentEnd: durationInFrames }];
  let count = 0;
  let reportedDepth = false;
  while (stack.length > 0) {
    const frame = stack.pop();
    if (frame === undefined) break;
    count += 1;
    if (count > MAX_COMPONENT_NODES) {
      errors.push(`component exceeds ${MAX_COMPONENT_NODES} element nodes.`);
      break;
    }
    if (frame.depth > MAX_COMPONENT_DEPTH) {
      if (!reportedDepth) errors.push(`component exceeds depth ${MAX_COMPONENT_DEPTH}.`);
      reportedDepth = true;
      continue;
    }
    const { node, path } = frame;
    if (!isPlainRecord(node)) {
      errors.push(`${path} must be an object.`);
      continue;
    }
    if (typeof node.type !== "string" || !TYPE_SET.has(node.type)) {
      errors.push(`${path}.type "${String(node.type)}" is not a supported element type.`);
      continue;
    }
    if (node.id !== undefined) {
      if (
        typeof node.id !== "string" ||
        !ID_REGEX.test(node.id) ||
        node.id.length > MAX_COMPONENT_ID_CHARS
      ) {
        errors.push(`${path}.id is invalid.`);
      } else if (ids.has(node.id)) {
        errors.push(`${path}.id "${node.id}" is duplicated.`);
      } else {
        ids.add(node.id);
      }
    }
    const from = node.from ?? 0;
    if (typeof from !== "number" || !Number.isSafeInteger(from) || from < 0) {
      errors.push(`${path}.from must be a non-negative safe integer.`);
    }
    if (node.durationInFrames !== undefined) {
      if (
        typeof node.durationInFrames !== "number" ||
        !Number.isSafeInteger(node.durationInFrames) ||
        node.durationInFrames < 1
      ) {
        errors.push(`${path}.durationInFrames must be a positive safe integer.`);
      } else if (node.durationInFrames > durationInFrames + 1_000_000) {
        errors.push(`${path}.durationInFrames is too large.`);
      }
    }
    const props = validateProps(node.props, errors, path);
    validateNodeSemantics(node, props, path, errors);
    validateAnimations(node.animations, durationInFrames, errors, path);
    const children = node.children;
    if (children !== undefined) {
      if (!Array.isArray(children)) {
        errors.push(`${path}.children must be an array.`);
        continue;
      }
      if (children.length > 0 && !CONTAINER_SET.has(node.type)) {
        errors.push(`${path} element type "${node.type}" cannot have children.`);
      }
      if (children.length > MAX_COMPONENT_NODES) {
        errors.push(`${path}.children exceeds ${MAX_COMPONENT_NODES} entries.`);
        continue;
      }
      for (let i = children.length - 1; i >= 0; i -= 1) {
        const child = children[i];
        if (child !== undefined) {
          stack.push({
            node: child,
            path: `${path}.children[${i}]`,
            depth: frame.depth + 1,
            parentEnd: durationInFrames,
          });
        }
      }
    }
  }
}
