// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: bounded AST/validator helpers keep invariants co-located
import {
  type ComponentDefinition,
  type ComponentProps,
  evaluateComposition,
  type RenderNode,
  type RenderScene,
} from "@muejam/sdk";
import type { ReactNode } from "react";
import { ThreeSceneCanvas } from "./three-scene-canvas";

export type HostWidgetRenderer = (
  props: Readonly<Record<string, unknown>>,
  frame: number,
) => ReactNode;

export interface ComponentRendererProps {
  readonly definition: ComponentDefinition;
  readonly frame: number;
  readonly props?: ComponentProps;
  readonly library?: readonly ComponentDefinition[];
  readonly hostWidgets?: Readonly<Record<string, HostWidgetRenderer>>;
  readonly className?: string;
}

function visualTransform(
  node: RenderNode,
  centerXPx: number,
  centerYPx: number,
): string | undefined {
  const parts: string[] = [];
  if (node.rotationDeg !== 0) parts.push(`rotate(${node.rotationDeg} ${centerXPx} ${centerYPx})`);
  if (node.scaleX !== 1 || node.scaleY !== 1) {
    parts.push(
      `translate(${centerXPx} ${centerYPx}) scale(${node.scaleX} ${node.scaleY}) translate(${-centerXPx} ${-centerYPx})`,
    );
  }
  return parts.length > 0 ? parts.join(" ") : undefined;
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
  const transform = visualTransform(node, width / 2, height / 2);
  return (
    <g
      key={node.id}
      data-node-id={node.id}
      data-node-type={node.type}
      transform={`translate(${node.xPx} ${node.yPx})`}
      opacity={node.opacityNorm}
    >
      <g transform={transform}>{renderChildren(node.children, hostWidgets, frame)}</g>
    </g>
  );
}

function renderLeaf(
  node: RenderNode,
  hostWidgets: Readonly<Record<string, HostWidgetRenderer>>,
  frame: number,
): ReactNode {
  if (node.type === "audio") return null;
  if (node.type === "three-scene") {
    const scene = node.threeScene;
    if (scene === undefined) return null;
    return (
      <foreignObject
        key={node.id}
        data-node-id={node.id}
        data-node-type="three-scene"
        x={node.xPx}
        y={node.yPx}
        width={Math.max(1, node.widthPx ?? 0)}
        height={Math.max(1, node.heightPx ?? 0)}
        opacity={node.opacityNorm}
      >
        <ThreeSceneCanvas
          scene={scene}
          frame={frame}
          widthPx={node.widthPx ?? 1}
          heightPx={node.heightPx ?? 1}
        />
      </foreignObject>
    );
  }
  if (node.type === "host-widget") {
    const renderer = hostWidgets[node.hostWidgetId ?? ""];
    if (renderer === undefined) return null;
    return (
      <g
        key={node.id}
        data-node-id={node.id}
        data-node-type="host-widget"
        data-host-widget={node.hostWidgetId}
      >
        {renderer((node.widgetProps ?? {}) as Readonly<Record<string, unknown>>, frame)}
      </g>
    );
  }
  const centerX =
    node.type === "circle"
      ? (node.cxPx ?? 0)
      : node.type === "line"
        ? 0
        : node.xPx + (node.widthPx ?? 0) / 2;
  const centerY =
    node.type === "circle"
      ? (node.cyPx ?? 0)
      : node.type === "line"
        ? 0
        : node.yPx + (node.heightPx ?? 0) / 2;
  const transform = visualTransform(node, centerX, centerY);
  const common = {
    opacity: node.opacityNorm,
    transform,
    "data-node-id": node.id,
    "data-node-type": node.type,
  };
  if (node.type === "rect") {
    return (
      <rect
        key={node.id}
        {...common}
        x={node.xPx}
        y={node.yPx}
        width={node.widthPx ?? 0}
        height={node.heightPx ?? 0}
        rx={node.cornerRadiusPx ?? 0}
        fill={node.fill ?? "#000000"}
        stroke={node.stroke}
        strokeWidth={node.strokeWidthPx ?? 0}
      />
    );
  }
  if (node.type === "circle") {
    return (
      <circle
        key={node.id}
        {...common}
        cx={node.cxPx ?? 0}
        cy={node.cyPx ?? 0}
        r={node.rPx ?? 0}
        fill={node.fill ?? "#000000"}
        stroke={node.stroke}
        strokeWidth={node.strokeWidthPx ?? 0}
      />
    );
  }
  if (node.type === "line") {
    return (
      <line
        key={node.id}
        {...common}
        x1={node.x1Px ?? 0}
        y1={node.y1Px ?? 0}
        x2={node.x2Px ?? 0}
        y2={node.y2Px ?? 0}
        stroke={node.stroke ?? "#000000"}
        strokeWidth={node.strokeWidthPx ?? 1}
      />
    );
  }
  if (node.type === "path") {
    return (
      <path
        key={node.id}
        {...common}
        d={node.d ?? ""}
        fill={node.fill ?? "none"}
        stroke={node.stroke}
        strokeWidth={node.strokeWidthPx ?? 0}
      />
    );
  }
  if (node.type === "text") {
    return (
      <text
        key={node.id}
        {...common}
        x={node.xPx}
        y={node.yPx}
        fill={node.fill ?? "#ffffff"}
        stroke={node.stroke}
        strokeWidth={node.strokeWidthPx ?? 0}
        fontSize={node.fontSizePx ?? 32}
        fontFamily={node.fontFamily ?? "Inter"}
        fontWeight={node.fontWeight ?? 400}
        textAnchor={node.textAnchor ?? "start"}
        letterSpacing={node.letterSpacingPx ?? 0}
      >
        {node.text ?? ""}
      </text>
    );
  }
  if (node.type === "image" || node.type === "video") {
    const href =
      node.src ??
      (node.assetId !== undefined ? `/api/asset-proxy/${encodeURIComponent(node.assetId)}` : "");
    if (href.length === 0) return null;
    return (
      <image
        key={node.id}
        {...common}
        x={node.xPx}
        y={node.yPx}
        width={node.widthPx ?? 0}
        height={node.heightPx ?? 0}
        href={href}
        preserveAspectRatio={node.fit === "contain" ? "xMidYMid meet" : "xMidYMid slice"}
      />
    );
  }
  return null;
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
