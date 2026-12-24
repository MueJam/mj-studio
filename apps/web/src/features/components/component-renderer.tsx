import {
  type ComponentDefinition,
  type ComponentProps,
  evaluateComposition,
  type RenderNode,
  type RenderScene,
} from "@muejam/sdk";
import type { ReactNode } from "react";
import { type HostWidgetRenderer, renderLeaf, visualTransform } from "./component-renderer-leaf";

export type { HostWidgetRenderer };

export interface ComponentRendererProps {
  readonly definition: ComponentDefinition;
  readonly frame: number;
  readonly props?: ComponentProps;
  readonly library?: readonly ComponentDefinition[];
  readonly hostWidgets?: Readonly<Record<string, HostWidgetRenderer>>;
  readonly className?: string;
}

function renderChildren(
  nodes: readonly RenderNode[],
  hostWidgets: Readonly<Record<string, HostWidgetRenderer>>,
  frame: number,
): ReactNode[] {
  return nodes.map((node) => renderNode(node, hostWidgets, frame));
}

function renderGroup(
  node: RenderNode,
  hostWidgets: Readonly<Record<string, HostWidgetRenderer>>,
  frame: number,
): ReactNode {
  const width = node.widthPx ?? 0;
  const height = node.heightPx ?? 0;
  return (
    <g
      key={node.id}
      data-node-id={node.id}
      data-node-type={node.type}
      transform={`translate(${node.xPx} ${node.yPx})`}
      opacity={node.opacityNorm}
    >
      <g transform={visualTransform(node, width / 2, height / 2)}>
        {renderChildren(node.children, hostWidgets, frame)}
      </g>
    </g>
  );
}

function renderNode(
  node: RenderNode,
  hostWidgets: Readonly<Record<string, HostWidgetRenderer>>,
  frame: number,
): ReactNode {
  return node.type === "group"
    ? renderGroup(node, hostWidgets, frame)
    : renderLeaf(node, hostWidgets, frame);
}

/** Renders an AI-authored declarative component as CSP-safe React SVG elements. */
export function ComponentRenderer(p: ComponentRendererProps) {
  const scene: RenderScene = evaluateComposition(p.definition, {
    frame: p.frame,
    ...(p.props !== undefined ? { props: p.props } : {}),
    ...(p.library !== undefined ? { library: p.library } : {}),
  });
  return (
    <svg
      className={["component-renderer", p.className ?? ""].filter(Boolean).join(" ")}
      viewBox={`0 0 ${scene.widthPx} ${scene.heightPx}`}
      width={scene.widthPx}
      height={scene.heightPx}
      role="img"
      aria-label={`${p.definition.name} preview`}
      data-component-id={p.definition.id}
      data-frame={scene.frameIndex}
      xmlns="http://www.w3.org/2000/svg"
    >
      {renderChildren(scene.children, p.hostWidgets ?? {}, p.frame)}
    </svg>
  );
}
