// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: bounded AST/validator helpers keep invariants co-located
import type {
  ComponentDefinition,
  ComponentElement,
  ComponentProps,
  ComponentPropValue,
  PropBinding,
  RenderNode,
  RenderScene,
} from "./components";
import { evaluateKeyframes } from "./components-math";
import type { ThreeSceneSpec } from "./components-three";

const MAX_NESTED_COMPONENT_DEPTH = 8;
const MAX_EVALUATED_NODES = 4_000;

interface EvalContext {
  readonly frame: number;
  readonly inputProps: ComponentProps;
  readonly parentWidthPx: number;
  readonly parentHeightPx: number;
  readonly registry: ReadonlyMap<string, ComponentDefinition>;
  readonly componentDepth: number;
  readonly componentStack: readonly string[];
  nodesVisited: number;
}

interface EvalResult {
  readonly node: RenderNode | null;
  readonly context: EvalContext;
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function str(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isBinding(value: unknown): value is PropBinding {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  if (keys.length !== 1) return false;
  const key = keys[0] ?? "";
  return (
    key === "$prop" ||
    key === "$frame" ||
    key === "$fps" ||
    key === "$durationInFrames" ||
    key === "$width" ||
    key === "$height"
  );
}

function resolveBinding(
  binding: PropBinding,
  ctx: EvalContext,
  definition: ComponentDefinition,
): ComponentPropValue {
  if ("$prop" in binding) {
    return ctx.inputProps[binding.$prop] ?? null;
  }
  if ("$frame" in binding) return ctx.frame;
  if ("$fps" in binding) return definition.fpsNum;
  if ("$durationInFrames" in binding) return definition.durationInFrames;
  if ("$width" in binding) return definition.widthPx;
  return definition.heightPx;
}

function resolveValue(value: unknown, ctx: EvalContext, definition: ComponentDefinition): unknown {
  if (isBinding(value)) return resolveBinding(value, ctx, definition);
  if (Array.isArray(value)) return value.map((item) => resolveValue(item, ctx, definition));
  return value;
}

function resolveElementProps(
  node: ComponentElement,
  ctx: EvalContext,
  definition: ComponentDefinition,
  frame: number,
): Record<string, unknown> {
  const resolved: Record<string, unknown> = {};
  const rawProps = node.props ?? {};
  for (const [key, value] of Object.entries(rawProps)) {
    resolved[key] = resolveValue(value, ctx, definition);
  }
  if (node.animations !== undefined) {
    for (const [property, spec] of Object.entries(node.animations)) {
      if (spec === undefined) continue;
      resolved[property] = evaluateKeyframes(spec, frame);
    }
  }
  return resolved;
}

function baseVisual(props: Record<string, unknown>): {
  readonly opacityNorm: number;
  readonly rotationDeg: number;
  readonly scaleX: number;
  readonly scaleY: number;
} {
  const scale = num(props.scale, 1);
  return {
    opacityNorm: clamp(num(props.opacity, 1), 0, 1),
    rotationDeg: num(props.rotationDeg, 0),
    scaleX: num(props.scaleX, scale),
    scaleY: num(props.scaleY, scale),
  };
}

function leafNode(
  node: ComponentElement,
  props: Record<string, unknown>,
  id: string,
  parentWidthPx: number,
  parentHeightPx: number,
): RenderNode {
  const visual = baseVisual(props);
  const common = {
    id,
    xPx: num(props.x, 0),
    yPx: num(props.y, 0),
    opacityNorm: visual.opacityNorm,
    rotationDeg: visual.rotationDeg,
    scaleX: visual.scaleX,
    scaleY: visual.scaleY,
    children: [] as readonly RenderNode[],
  };
  switch (node.type) {
    case "rect":
      return {
        ...common,
        type: "rect",
        widthPx: Math.max(0, num(props.width, 0)),
        heightPx: Math.max(0, num(props.height, 0)),
        fill: str(props.fill, "#000000"),
        ...(typeof props.stroke === "string" ? { stroke: props.stroke } : {}),
        strokeWidthPx: num(props.strokeWidth, 0),
        cornerRadiusPx: Math.max(0, num(props.cornerRadius, 0)),
      };
    case "circle":
      return {
        ...common,
        type: "circle",
        cxPx: num(props.cx, 0),
        cyPx: num(props.cy, 0),
        rPx: Math.max(0, num(props.r, 0)),
        fill: str(props.fill, "#000000"),
        ...(typeof props.stroke === "string" ? { stroke: props.stroke } : {}),
        strokeWidthPx: num(props.strokeWidth, 0),
      };
    case "line":
      return {
        ...common,
        type: "line",
        x1Px: num(props.x1, 0),
        y1Px: num(props.y1, 0),
        x2Px: num(props.x2, 0),
        y2Px: num(props.y2, 0),
        stroke: str(props.stroke, "#000000"),
        strokeWidthPx: Math.max(0, num(props.strokeWidth, 1)),
      };
    case "path":
      return {
        ...common,
        type: "path",
        d: str(props.d, ""),
        fill: str(props.fill, "none"),
        ...(typeof props.stroke === "string" ? { stroke: props.stroke } : {}),
        strokeWidthPx: num(props.strokeWidth, 0),
      };
    case "text": {
      const align = str(props.align, "start");
      const textAnchor = align === "center" ? "middle" : align === "right" ? "end" : "start";
      return {
        ...common,
        type: "text",
        text: str(props.text, ""),
        fontSizePx: Math.max(1, num(props.fontSizePx, 32)),
        fontFamily: str(props.fontFamily, "Inter"),
        fontWeight: Math.max(100, Math.min(900, Math.round(num(props.fontWeight, 400)))),
        textAnchor,
        letterSpacingPx: num(props.letterSpacing, 0),
        fill: str(props.fill, "#ffffff"),
        ...(typeof props.stroke === "string" ? { stroke: props.stroke } : {}),
        strokeWidthPx: num(props.strokeWidth, 0),
      };
    }
    case "image":
    case "video":
      return {
        ...common,
        type: node.type,
        widthPx: Math.max(0, num(props.width, 0)),
        heightPx: Math.max(0, num(props.height, 0)),
        cornerRadiusPx: Math.max(0, num(props.cornerRadius, 0)),
        fit: props.fit === "contain" ? "contain" : "cover",
        ...(typeof props.assetId === "string" ? { assetId: props.assetId } : {}),
        ...(typeof props.src === "string" ? { src: props.src } : {}),
      };
    case "audio":
      return {
        ...common,
        type: "audio",
        xPx: 0,
        yPx: 0,
        opacityNorm: 0,
        ...(typeof props.assetId === "string" ? { assetId: props.assetId } : {}),
        ...(typeof props.src === "string" ? { src: props.src } : {}),
      };
    case "three-scene":
      return {
        ...common,
        type: "three-scene",
        widthPx: Math.max(0, num(props.width, parentWidthPx)),
        heightPx: Math.max(0, num(props.height, parentHeightPx)),
        ...(props.scene !== null && typeof props.scene === "object"
          ? { threeScene: props.scene as ThreeSceneSpec }
          : {}),
      };
    default:
      return { ...common, type: "group" };
  }
}

function evaluateChildren(
  node: ComponentElement,
  ctx: EvalContext,
  definition: ComponentDefinition,
  frame: number,
  parentWidthPx: number,
  parentHeightPx: number,
): { readonly children: readonly RenderNode[]; readonly context: EvalContext } {
  const children: RenderNode[] = [];
  const childCtx: EvalContext = {
    ...ctx,
    frame,
    parentWidthPx,
    parentHeightPx,
  };
  const source = node.children ?? [];
  for (let index = 0; index < source.length; index += 1) {
    const child = source[index];
    if (child === undefined) continue;
    const result = evaluateElement(child, childCtx, definition, `${node.id ?? "node"}.${index}`);
    childCtx.nodesVisited = result.context.nodesVisited;
    if (result.node !== null) children.push(result.node);
  }
  return { children, context: childCtx };
}

function evaluateContainer(
  node: ComponentElement,
  props: Record<string, unknown>,
  ctx: EvalContext,
  definition: ComponentDefinition,
  frame: number,
  id: string,
): EvalResult {
  const isFill = node.type === "absolute-fill";
  const width = Math.max(0, num(props.width, ctx.parentWidthPx));
  const rawHeight = num(props.height, ctx.parentHeightPx);
  const height = Math.max(0, rawHeight);
  const x = isFill ? 0 : num(props.x, 0);
  const y = isFill ? 0 : num(props.y, 0);
  const visual = baseVisual(props);
  const evaluated = evaluateChildren(node, ctx, definition, frame, width, height);
  const visualChildren = evaluated.children;
  const group: RenderNode = {
    id,
    type: "group",
    xPx: x,
    yPx: y,
    widthPx: width,
    heightPx: height,
    opacityNorm: visual.opacityNorm,
    rotationDeg: visual.rotationDeg,
    scaleX: visual.scaleX,
    scaleY: visual.scaleY,
    children: visualChildren,
  };
  return { node: group, context: evaluated.context };
}

function evaluateComponentRef(
  node: ComponentElement,
  props: Record<string, unknown>,
  ctx: EvalContext,
  frame: number,
  id: string,
): EvalResult {
  const componentId = node.componentId ?? "";
  const target = ctx.registry.get(componentId);
  if (target === undefined || ctx.componentDepth >= MAX_NESTED_COMPONENT_DEPTH) {
    return { node: null, context: ctx };
  }
  if (ctx.componentStack.includes(componentId)) {
    return { node: null, context: ctx };
  }
  const inputProps: Record<string, ComponentPropValue> = {};
  for (const [key, value] of Object.entries(props)) {
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      inputProps[key] = value;
    }
  }
  const nested: EvalContext = {
    ...ctx,
    frame,
    inputProps,
    parentWidthPx: target.widthPx,
    parentHeightPx: target.heightPx,
    componentDepth: ctx.componentDepth + 1,
    componentStack: [...ctx.componentStack, componentId],
  };
  const result = evaluateElement(target.root, nested, target, `${id}.ref`);
  return {
    node:
      result.node === null
        ? null
        : {
            id,
            type: "group",
            xPx: 0,
            yPx: 0,
            widthPx: target.widthPx,
            heightPx: target.heightPx,
            opacityNorm: 1,
            rotationDeg: 0,
            scaleX: 1,
            scaleY: 1,
            children: [result.node],
          },
    context: result.context,
  };
}

function evaluateElement(
  node: ComponentElement,
  ctx: EvalContext,
  definition: ComponentDefinition,
  fallbackId: string,
): EvalResult {
  ctx.nodesVisited += 1;
  if (ctx.nodesVisited > MAX_EVALUATED_NODES) return { node: null, context: ctx };
  const from = node.from ?? 0;
  if (ctx.frame < from) return { node: null, context: ctx };
  if (node.durationInFrames !== undefined && ctx.frame >= from + node.durationInFrames) {
    return { node: null, context: ctx };
  }
  const localFrame = ctx.frame - from;
  const id = node.id ?? fallbackId;
  const props = resolveElementProps(node, ctx, definition, localFrame);
  if (node.type === "absolute-fill" || node.type === "group" || node.type === "sequence") {
    return evaluateContainer(node, props, ctx, definition, localFrame, id);
  }
  if (node.type === "component-ref") {
    return evaluateComponentRef(node, props, ctx, localFrame, id);
  }
  if (node.type === "host-widget") {
    const visual = baseVisual(props);
    const widgetProps: Record<string, ComponentPropValue> = {};
    for (const [key, value] of Object.entries(props)) {
      if (
        value === null ||
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean"
      ) {
        widgetProps[key] = value;
      }
    }
    return {
      node: {
        id,
        type: "host-widget",
        xPx: num(props.x, 0),
        yPx: num(props.y, 0),
        widthPx: Math.max(0, num(props.width, ctx.parentWidthPx)),
        heightPx: Math.max(0, num(props.height, ctx.parentHeightPx)),
        opacityNorm: visual.opacityNorm,
        rotationDeg: visual.rotationDeg,
        scaleX: visual.scaleX,
        scaleY: visual.scaleY,
        hostWidgetId: node.hostWidgetId ?? "",
        widgetProps,
        children: [],
      },
      context: ctx,
    };
  }
  return {
    node: leafNode(node, props, id, ctx.parentWidthPx, ctx.parentHeightPx),
    context: ctx,
  };
}

export interface EvaluateCompositionOptions {
  readonly frame: number;
  readonly props?: ComponentProps;
  readonly library?: readonly ComponentDefinition[];
  readonly registry?: ReadonlyMap<string, ComponentDefinition>;
}

/** Deterministically evaluates a component definition at a frame into a render scene. */
export function evaluateComposition(
  definition: ComponentDefinition,
  options: EvaluateCompositionOptions,
): RenderScene {
  const frame = options.frame;
  if (!Number.isFinite(frame) || !Number.isSafeInteger(frame) || frame < 0) {
    throw new RangeError("frame must be a non-negative safe integer.");
  }
  const registry = new Map<string, ComponentDefinition>();
  for (const item of options.library ?? []) registry.set(item.id, item);
  if (options.registry !== undefined) {
    for (const [id, item] of options.registry) registry.set(id, item);
  }
  const ctx: EvalContext = {
    frame,
    inputProps: options.props ?? {},
    parentWidthPx: definition.widthPx,
    parentHeightPx: definition.heightPx,
    registry,
    componentDepth: 0,
    componentStack: [definition.id],
    nodesVisited: 0,
  };
  const result = evaluateElement(definition.root, ctx, definition, "root");
  return {
    widthPx: definition.widthPx,
    heightPx: definition.heightPx,
    fpsNum: definition.fpsNum,
    fpsDen: definition.fpsDen,
    durationInFrames: definition.durationInFrames,
    frameIndex: frame,
    children: result.node === null ? [] : [result.node],
  };
}
