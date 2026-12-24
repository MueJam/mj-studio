import type { ThreeSceneSpec } from "./components-three";
import type { ValidationResult } from "./intents";

/** Version of the serializable component AST. */
export const COMPONENT_SCHEMA_VERSION = 1 as const;

export const MAX_COMPONENT_NODES = 500;
export const MAX_COMPONENT_DEPTH = 16;
export const MAX_COMPONENT_KEYFRAMES = 64;
export const MAX_COMPONENT_TEXT_CHARS = 2_000;
export const MAX_COMPONENT_ID_CHARS = 64;

export const ELEMENT_TYPES = [
  "absolute-fill",
  "group",
  "sequence",
  "rect",
  "circle",
  "line",
  "path",
  "text",
  "image",
  "video",
  "audio",
  "three-scene",
  "component-ref",
  "host-widget",
] as const;
export type ElementType = (typeof ELEMENT_TYPES)[number];

export const CONTAINER_TYPES: readonly ElementType[] = ["absolute-fill", "group", "sequence"];

export const ANIMATABLE_PROPERTIES = [
  "x",
  "y",
  "width",
  "height",
  "opacity",
  "rotationDeg",
  "scale",
  "scaleX",
  "scaleY",
  "fill",
  "stroke",
  "strokeWidth",
  "fontSizePx",
  "cornerRadius",
  "r",
] as const;
export type AnimatableProperty = (typeof ANIMATABLE_PROPERTIES)[number];

export const EASING_NAMES = [
  "linear",
  "easeIn",
  "easeOut",
  "easeInOut",
  "easeInOutCubic",
  "easeOutBack",
] as const;
export type EasingName = (typeof EASING_NAMES)[number];
export type CubicBezier = readonly [number, number, number, number];
export type EasingSpec = EasingName | { readonly cubicBezier: CubicBezier };

/** Bind a prop value to component input props or the current frame context. */
export type PropBinding =
  | { readonly $prop: string }
  | { readonly $frame: true }
  | { readonly $fps: true }
  | { readonly $durationInFrames: true }
  | { readonly $width: true }
  | { readonly $height: true };

export type ComponentJson =
  | string
  | number
  | boolean
  | null
  | readonly ComponentJson[]
  | { readonly [key: string]: ComponentJson };

export type ComponentPropValue = ComponentJson | PropBinding;
export type ComponentProps = Readonly<Record<string, ComponentPropValue>>;

export interface Keyframe {
  readonly frame: number;
  readonly value: number | string;
  readonly easing?: EasingSpec;
}

export interface KeyframesSpec {
  readonly frames: readonly Keyframe[];
}

export interface ComponentElement {
  readonly id?: string;
  readonly type: ElementType;
  readonly from?: number;
  readonly durationInFrames?: number;
  readonly props?: ComponentProps;
  readonly animations?: Readonly<Partial<Record<AnimatableProperty, KeyframesSpec>>>;
  readonly children?: readonly ComponentElement[];
  readonly componentId?: string;
  readonly hostWidgetId?: string;
}

export interface ComponentDefinition {
  readonly schemaVersion: typeof COMPONENT_SCHEMA_VERSION;
  readonly id: string;
  readonly name: string;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly durationInFrames: number;
  readonly root: ComponentElement;
  readonly metadata?: Readonly<Record<string, string | number | boolean>>;
}

export interface ComponentLibrary {
  readonly components: readonly ComponentDefinition[];
}

export interface RenderNode {
  readonly id: string;
  readonly type: Exclude<ElementType, "absolute-fill" | "sequence" | "component-ref">;
  readonly xPx: number;
  readonly yPx: number;
  readonly widthPx?: number;
  readonly heightPx?: number;
  readonly cxPx?: number;
  readonly cyPx?: number;
  readonly rPx?: number;
  readonly x1Px?: number;
  readonly y1Px?: number;
  readonly x2Px?: number;
  readonly y2Px?: number;
  readonly d?: string;
  readonly text?: string;
  readonly fontSizePx?: number;
  readonly fontFamily?: string;
  readonly fontWeight?: number;
  readonly textAnchor?: "start" | "middle" | "end";
  readonly letterSpacingPx?: number;
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidthPx?: number;
  readonly cornerRadiusPx?: number;
  readonly opacityNorm: number;
  readonly rotationDeg: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly fit?: "cover" | "contain";
  readonly assetId?: string;
  readonly src?: string;
  readonly hostWidgetId?: string;
  readonly widgetProps?: ComponentProps;
  readonly threeScene?: ThreeSceneSpec;
  readonly children: readonly RenderNode[];
}

export interface RenderScene {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly durationInFrames: number;
  readonly frameIndex: number;
  readonly children: readonly RenderNode[];
}

function assertId(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)) {
    throw new RangeError(`${label} must match [A-Za-z0-9][A-Za-z0-9._-]*.`);
  }
  if (value.length > MAX_COMPONENT_ID_CHARS) {
    throw new RangeError(`${label} exceeds ${MAX_COMPONENT_ID_CHARS} characters.`);
  }
  return value;
}

export { assertId as assertComponentId };

/** Recursively clones and freezes plain JSON data (components, props, AST). */
export function freezeJsonClone<T>(value: T): T {
  const cloned: unknown = JSON.parse(JSON.stringify(value));
  const stack: unknown[] = [cloned];
  const seen = new WeakSet<object>();
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === null || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    Object.freeze(current);
    for (const child of Object.values(current)) stack.push(child);
  }
  return cloned as T;
}

export type ComponentValidationResult = ValidationResult;
