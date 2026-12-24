import {
  type AnimatableProperty,
  assertComponentId,
  COMPONENT_SCHEMA_VERSION,
  type ComponentDefinition,
  type ComponentElement,
  type ComponentProps,
  type ElementType,
  freezeJsonClone,
  type Keyframe,
  type KeyframesSpec,
} from "./components";
import type { ThreeSceneSpec } from "./components-three";
import { validateComponentDefinition } from "./components-validate";

interface ElementOptions {
  readonly id?: string;
  readonly from?: number;
  readonly durationInFrames?: number;
  readonly props?: ComponentProps;
  readonly animations?: Readonly<Partial<Record<AnimatableProperty, KeyframesSpec>>>;
  readonly children?: readonly ComponentElement[];
  readonly componentId?: string;
  readonly hostWidgetId?: string;
}

function makeElement(type: ElementType, options: ElementOptions = {}): ComponentElement {
  const node: ComponentElement = {
    type,
    ...(options.id !== undefined ? { id: options.id } : {}),
    ...(options.from !== undefined ? { from: options.from } : {}),
    ...(options.durationInFrames !== undefined
      ? { durationInFrames: options.durationInFrames }
      : {}),
    ...(options.props !== undefined ? { props: options.props } : {}),
    ...(options.animations !== undefined ? { animations: options.animations } : {}),
    ...(options.children !== undefined ? { children: options.children } : {}),
    ...(options.componentId !== undefined ? { componentId: options.componentId } : {}),
    ...(options.hostWidgetId !== undefined ? { hostWidgetId: options.hostWidgetId } : {}),
  };
  return node;
}

export function AbsoluteFill(
  options: Omit<ElementOptions, "componentId" | "hostWidgetId"> = {},
): ComponentElement {
  return makeElement("absolute-fill", options);
}

export function Group(
  options: Omit<ElementOptions, "componentId" | "hostWidgetId">,
): ComponentElement {
  return makeElement("group", options);
}

export function Sequence(
  options: Omit<ElementOptions, "componentId" | "hostWidgetId">,
): ComponentElement {
  return makeElement("sequence", options);
}

export function Rect(
  options: Omit<ElementOptions, "children" | "componentId" | "hostWidgetId">,
): ComponentElement {
  return makeElement("rect", options);
}

export function Circle(
  options: Omit<ElementOptions, "children" | "componentId" | "hostWidgetId">,
): ComponentElement {
  return makeElement("circle", options);
}

export function Line(
  options: Omit<ElementOptions, "children" | "componentId" | "hostWidgetId">,
): ComponentElement {
  return makeElement("line", options);
}

export function Path(
  options: Omit<ElementOptions, "children" | "componentId" | "hostWidgetId">,
): ComponentElement {
  return makeElement("path", options);
}

export function Text(
  options: Omit<ElementOptions, "children" | "componentId" | "hostWidgetId">,
): ComponentElement {
  return makeElement("text", options);
}

export function Image(
  options: Omit<ElementOptions, "children" | "componentId" | "hostWidgetId">,
): ComponentElement {
  return makeElement("image", options);
}

export function Video(
  options: Omit<ElementOptions, "children" | "componentId" | "hostWidgetId">,
): ComponentElement {
  return makeElement("video", options);
}

export function Audio(
  options: Omit<ElementOptions, "children" | "componentId" | "hostWidgetId">,
): ComponentElement {
  return makeElement("audio", options);
}

export function ComponentRef(
  componentId: string,
  options: Omit<ElementOptions, "componentId"> = {},
): ComponentElement {
  assertComponentId(componentId, "componentId");
  return makeElement("component-ref", { ...options, componentId });
}

export function HostWidget(
  hostWidgetId: string,
  options: Omit<ElementOptions, "hostWidgetId"> = {},
): ComponentElement {
  assertComponentId(hostWidgetId, "hostWidgetId");
  return makeElement("host-widget", { ...options, hostWidgetId });
}

/** Declarative 3D scene backed by three.js in the host preview/export renderer. */
export function ThreeScene(
  scene: ThreeSceneSpec,
  options: Omit<ElementOptions, "props" | "children" | "componentId" | "hostWidgetId"> = {},
): ComponentElement {
  return makeElement("three-scene", {
    ...options,
    props: { scene: scene as unknown as ComponentProps[string] },
  });
}

export function Keyframes(frames: readonly Keyframe[]): KeyframesSpec {
  return Object.freeze({
    frames: Object.freeze(frames.map((keyframe) => Object.freeze({ ...keyframe }))),
  });
}

export interface DefineComponentInput {
  readonly id: string;
  readonly name: string;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly fpsNum?: number;
  readonly fpsDen?: number;
  readonly durationInFrames: number;
  readonly root: ComponentElement;
  readonly metadata?: Readonly<Record<string, string | number | boolean>>;
}

/** Builds and validates a frozen, reusable component definition. */
export function defineComponent(input: DefineComponentInput): ComponentDefinition {
  assertComponentId(input.id, "component.id");
  const definition = freezeJsonClone<ComponentDefinition>({
    schemaVersion: COMPONENT_SCHEMA_VERSION,
    id: input.id,
    name: input.name,
    widthPx: input.widthPx,
    heightPx: input.heightPx,
    fpsNum: input.fpsNum ?? 30,
    fpsDen: input.fpsDen ?? 1,
    durationInFrames: input.durationInFrames,
    root: input.root,
    ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
  });
  const validation = validateComponentDefinition(definition);
  if (!validation.ok) {
    throw new RangeError(`Invalid component "${input.id}": ${validation.errors.join("; ")}`);
  }
  return definition;
}
