// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: bounded render/scene builder glue
import type { RenderNode } from "@muejam/sdk";
import type { ReactNode } from "react";

export function visualTransform(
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

function shapeCenter(node: RenderNode): { readonly x: number; readonly y: number } {
  if (node.type === "circle") return { x: node.cxPx ?? 0, y: node.cyPx ?? 0 };
  if (node.type === "line") return { x: 0, y: 0 };
  return {
    x: node.xPx + (node.widthPx ?? 0) / 2,
    y: node.yPx + (node.heightPx ?? 0) / 2,
  };
}

function shapeMarkup(node: RenderNode, common: Record<string, unknown>): ReactNode {
  switch (node.type) {
    case "rect":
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
    case "circle":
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
    case "line":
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
    case "path":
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
    case "text":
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
    case "image":
    case "video": {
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
    default:
      return null;
  }
}

export function renderShape(node: RenderNode): ReactNode {
  const center = shapeCenter(node);
  return shapeMarkup(node, {
    opacity: node.opacityNorm,
    transform: visualTransform(node, center.x, center.y),
    "data-node-id": node.id,
    "data-node-type": node.type,
  });
}
