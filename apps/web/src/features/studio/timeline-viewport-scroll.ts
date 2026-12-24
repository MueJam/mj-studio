import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { flicksToCanvasX } from "../timeline/time-format";

export interface PlayheadAnchoredScrollArgs {
  readonly nextZoom: number;
  readonly currentZoom: number;
  readonly previousScroll: number;
  readonly playheadFlicks: number;
  readonly canvasWidthPx: number;
}

/** Keeps the playhead at the same screen position when zooming from the toolbar. */
export function playheadAnchoredScroll(args: PlayheadAnchoredScrollArgs): number {
  const current = Math.max(1, args.currentZoom);
  const playheadXPx = flicksToCanvasX(args.playheadFlicks, current, args.previousScroll);
  const anchorXPx =
    playheadXPx >= 0 && playheadXPx <= args.canvasWidthPx ? playheadXPx : args.canvasWidthPx * 0.5;
  const nextScroll = (args.playheadFlicks / FLICKS_PER_SECOND) * args.nextZoom - anchorXPx;
  return Math.max(0, Math.round(nextScroll));
}
