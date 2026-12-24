import type { RenderNode } from "@muejam/sdk";
import type { ReactNode } from "react";
import { renderShape, visualTransform } from "./component-renderer-shapes";
import { ThreeSceneCanvas } from "./three-scene-canvas";

export { visualTransform };
export type HostWidgetRenderer = (
  props: Readonly<Record<string, unknown>>,
  frame: number,
) => ReactNode;

function renderThreeScene(node: RenderNode, frame: number): ReactNode {
  if (node.threeScene === undefined) return null;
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
        scene={node.threeScene}
        frame={frame}
        widthPx={node.widthPx ?? 1}
        heightPx={node.heightPx ?? 1}
      />
    </foreignObject>
  );
}

function renderHostWidget(
  node: RenderNode,
  hostWidgets: Readonly<Record<string, HostWidgetRenderer>>,
  frame: number,
): ReactNode {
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

export function renderLeaf(
  node: RenderNode,
  hostWidgets: Readonly<Record<string, HostWidgetRenderer>>,
  frame: number,
): ReactNode {
  if (node.type === "audio") return null;
  if (node.type === "three-scene") return renderThreeScene(node, frame);
  if (node.type === "host-widget") return renderHostWidget(node, hostWidgets, frame);
  return renderShape(node);
}
