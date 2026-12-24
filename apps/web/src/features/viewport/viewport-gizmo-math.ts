import type { TimelineItemView, TimelineTrackView, TimelineTransformView } from "../timeline/types";
import { createIdentityTransform } from "../timeline/types";
import type { StudioMediaBinItem } from "./types";

export interface GizmoRect {
  readonly cx: number;
  readonly cy: number;
  readonly width: number;
  readonly height: number;
  readonly rotationRad: number;
}

export interface GizmoBaseSize {
  readonly widthPx: number;
  readonly heightPx: number;
}

export type GizmoHandle = "move" | "nw" | "ne" | "sw" | "se" | "rotate";

export interface GizmoSnapResult {
  readonly xNorm: number;
  readonly yNorm: number;
  readonly guideX: number | null;
  readonly guideY: number | null;
}

export const SNAP_THRESHOLD_PX = 8;
export const ROTATE_HANDLE_OFFSET_PX = 24;
export const HANDLE_HIT_RADIUS_PX = 10;

export function canEditClipOnTrack(
  track: TimelineTrackView | null,
  item: TimelineItemView | null,
): boolean {
  if (track === null || item === null || item.kind !== "clip") return false;
  if (track.locked === true || track.hidden === true) return false;
  return item.mediaKind !== "audio";
}

export function resolveTransform(item: TimelineItemView): TimelineTransformView {
  return item.transform ?? createIdentityTransform("contain");
}

/** Resolve the fitted source rectangle so selection handles hug real media, not a fixed box. */
export function resolveGizmoBaseSize(
  item: TimelineItemView,
  bin: StudioMediaBinItem | undefined,
  canvasWidthPx: number,
  canvasHeightPx: number,
): GizmoBaseSize {
  const sourceWidthPx = bin?.widthPx ?? 0;
  const sourceHeightPx = bin?.heightPx ?? 0;
  if (
    item.mediaKind === "caption" ||
    item.mediaKind === "audio" ||
    sourceWidthPx <= 0 ||
    sourceHeightPx <= 0
  ) {
    return { widthPx: canvasWidthPx, heightPx: canvasHeightPx };
  }
  const fit = item.transform?.fitMode ?? "contain";
  if (fit === "native") return { widthPx: sourceWidthPx, heightPx: sourceHeightPx };
  const scale =
    fit === "cover"
      ? Math.max(canvasWidthPx / sourceWidthPx, canvasHeightPx / sourceHeightPx)
      : Math.min(canvasWidthPx / sourceWidthPx, canvasHeightPx / sourceHeightPx);
  return { widthPx: sourceWidthPx * scale, heightPx: sourceHeightPx * scale };
}

export function computeGizmoRect(
  transform: TimelineTransformView,
  widthPx: number,
  heightPx: number,
  baseSize: GizmoBaseSize = { widthPx, heightPx },
): GizmoRect {
  return {
    cx: transform.positionNorm.xNorm * widthPx,
    cy: transform.positionNorm.yNorm * heightPx,
    width: Math.max(24, Math.abs(baseSize.widthPx * transform.scale.x)),
    height: Math.max(24, Math.abs(baseSize.heightPx * transform.scale.y)),
    rotationRad: transform.rotationRad,
  };
}

export function getHandlePoints(
  rect: GizmoRect,
): Readonly<Record<Exclude<GizmoHandle, "move">, { x: number; y: number }>> {
  const hw = rect.width * 0.5;
  const hh = rect.height * 0.5;
  const cos = Math.cos(rect.rotationRad);
  const sin = Math.sin(rect.rotationRad);
  const rot = (lx: number, ly: number) => ({
    x: rect.cx + lx * cos - ly * sin,
    y: rect.cy + lx * sin + ly * cos,
  });
  return {
    nw: rot(-hw, -hh),
    ne: rot(hw, -hh),
    sw: rot(-hw, hh),
    se: rot(hw, hh),
    rotate: rot(0, -hh - ROTATE_HANDLE_OFFSET_PX),
  };
}

export function hitTestGizmo(rect: GizmoRect, px: number, py: number): GizmoHandle | null {
  const handles = getHandlePoints(rect);
  const r2 = HANDLE_HIT_RADIUS_PX * HANDLE_HIT_RADIUS_PX;
  for (const key of ["rotate", "nw", "ne", "sw", "se"] as const) {
    const pt = handles[key];
    const dx = px - pt.x;
    const dy = py - pt.y;
    if (dx * dx + dy * dy <= r2) return key;
  }
  const cos = Math.cos(-rect.rotationRad);
  const sin = Math.sin(-rect.rotationRad);
  const lx = (px - rect.cx) * cos - (py - rect.cy) * sin;
  const ly = (px - rect.cx) * sin + (py - rect.cy) * cos;
  if (Math.abs(lx) <= rect.width * 0.5 && Math.abs(ly) <= rect.height * 0.5) return "move";
  return null;
}

export function snapNormalizedPosition(
  xNorm: number,
  yNorm: number,
  widthPx: number,
  heightPx: number,
): GizmoSnapResult {
  const tx = SNAP_THRESHOLD_PX / Math.max(1, widthPx);
  const ty = SNAP_THRESHOLD_PX / Math.max(1, heightPx);
  let outX = xNorm;
  let guideX: number | null = null;
  for (const anchor of [0, 0.5, 1]) {
    if (Math.abs(xNorm - anchor) <= tx) {
      outX = anchor;
      guideX = anchor * widthPx;
      break;
    }
  }
  let outY = yNorm;
  let guideY: number | null = null;
  for (const anchor of [0, 0.5, 1]) {
    if (Math.abs(yNorm - anchor) <= ty) {
      outY = anchor;
      guideY = anchor * heightPx;
      break;
    }
  }
  return { xNorm: outX, yNorm: outY, guideX, guideY };
}

export function applyGizmoDrag(params: {
  readonly handle: GizmoHandle;
  readonly base: TimelineTransformView;
  readonly startPx: { readonly x: number; readonly y: number };
  readonly currentPx: { readonly x: number; readonly y: number };
  readonly widthPx: number;
  readonly heightPx: number;
  readonly baseWidthPx?: number;
  readonly baseHeightPx?: number;
}): {
  readonly transform: TimelineTransformView;
  readonly guideX: number | null;
  readonly guideY: number | null;
} {
  const { handle, base, startPx, currentPx, widthPx, heightPx } = params;
  const baseWidthPx = Math.max(1, params.baseWidthPx ?? widthPx);
  const baseHeightPx = Math.max(1, params.baseHeightPx ?? heightPx);
  const dx = currentPx.x - startPx.x;
  const dy = currentPx.y - startPx.y;
  if (handle === "move") {
    const snapped = snapNormalizedPosition(
      base.positionNorm.xNorm + dx / Math.max(1, widthPx),
      base.positionNorm.yNorm + dy / Math.max(1, heightPx),
      widthPx,
      heightPx,
    );
    return {
      transform: { ...base, positionNorm: { xNorm: snapped.xNorm, yNorm: snapped.yNorm } },
      guideX: snapped.guideX,
      guideY: snapped.guideY,
    };
  }
  if (handle === "rotate") {
    const cx = base.positionNorm.xNorm * widthPx;
    const cy = base.positionNorm.yNorm * heightPx;
    const startAngle = Math.atan2(startPx.y - cy, startPx.x - cx);
    const curAngle = Math.atan2(currentPx.y - cy, currentPx.x - cx);
    return {
      transform: { ...base, rotationRad: base.rotationRad + (curAngle - startAngle) },
      guideX: null,
      guideY: null,
    };
  }
  const signX = handle === "ne" || handle === "se" ? 1 : -1;
  const signY = handle === "sw" || handle === "se" ? 1 : -1;
  const deltaScaleX = (dx * signX * 2) / baseWidthPx;
  const deltaScaleY = (dy * signY * 2) / baseHeightPx;
  const clampScale = (value: number) => Math.max(0.1, Math.min(8, value));
  return {
    transform: {
      ...base,
      scale: {
        x: clampScale(base.scale.x + deltaScaleX),
        y: clampScale(base.scale.y + deltaScaleY),
      },
    },
    guideX: null,
    guideY: null,
  };
}
