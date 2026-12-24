import type { IAudioClockReader } from "@muejam/media-engine/audio-worklet";
import type { KeyboardEvent, MouseEvent, RefObject } from "react";
import { resolveTimelineKeyboard } from "../timeline/timeline-shortcuts";
import type { TimelineArtwork, TimelineViewModel } from "../timeline/types";
import type { IStudioPlaybackBridge, StudioMediaBinItem } from "../viewport/types";
import type { TimelineController } from "./timeline-controller";
import { resolveContextMenuClip, type TimelineContextClip } from "./timeline-panel-helpers";

export const TIMELINE_TRANSPORT_STEP_FLICKS = 705_600_000;

export function buildTimelineArtworkMap(
  binItems: readonly StudioMediaBinItem[],
): Record<string, TimelineArtwork> {
  const map: Record<string, TimelineArtwork> = {};
  for (const item of binItems) {
    map[item.id] = {
      kind: item.kind,
      title: item.title,
      sourceDurationFlicks: item.durationFlicks,
      ...(item.thumbnailUrl !== undefined ? { thumbnailUrl: item.thumbnailUrl } : {}),
      ...(item.sourceUrl !== undefined ? { sourceUrl: item.sourceUrl } : {}),
      ...(item.sourceBlob !== undefined ? { sourceBlob: item.sourceBlob } : {}),
    };
  }
  return map;
}

export function createTransportHandlers(args: {
  readonly bridge: IStudioPlaybackBridge;
  readonly clockReader: IAudioClockReader;
  readonly durationFlicks: number;
  readonly setPlaying: (playing: boolean) => void;
  readonly onAnnounce: (message: string) => void;
}) {
  const togglePlay = (): void => {
    args.bridge.togglePlay();
    const next = args.bridge.isPlaying();
    args.setPlaying(next);
    args.onAnnounce(next ? "Playing" : "Paused");
  };
  const stepBy = (deltaSec: number): void => {
    const target = args.clockReader.getPlayheadFlicks() + deltaSec * TIMELINE_TRANSPORT_STEP_FLICKS;
    const maxFlicks = Math.max(TIMELINE_TRANSPORT_STEP_FLICKS, args.durationFlicks);
    args.bridge.seekToFlicks(Math.min(Math.max(0, target), maxFlicks));
    args.onAnnounce(deltaSec < 0 ? "Stepped back 1 second" : "Stepped forward 1 second");
  };
  return { togglePlay, stepBy };
}

export interface TimelineCanvasInputArgs {
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly model: TimelineViewModel;
  readonly selectedClipId: string | null;
  readonly zoomPxPerSec: number;
  readonly controller: TimelineController;
  readonly onSelectClip: (clipId: string | null) => void;
  readonly onCancelDrag: () => void;
  readonly onMenuClipChange: (clip: TimelineContextClip | null) => void;
}

export function createCanvasInputHandlers(args: TimelineCanvasInputArgs) {
  const handleKeyDown = (event: KeyboardEvent<HTMLCanvasElement>): void => {
    const command = resolveTimelineKeyboard(event, args.selectedClipId);
    if (command === null) return;
    event.preventDefault();
    if (command.kind === "escape") {
      args.onCancelDrag();
      args.onMenuClipChange(null);
    }
    args.controller.handleKeyboard(command);
  };
  const handleContextMenu = (event: MouseEvent<HTMLCanvasElement>): void => {
    const hit = resolveContextMenuClip(
      event,
      args.canvasRef.current,
      args.model,
      args.zoomPxPerSec,
    );
    if (hit === null) {
      args.onMenuClipChange(null);
      return;
    }
    event.preventDefault();
    args.onSelectClip(hit.id);
    args.onMenuClipChange(hit);
  };
  return { handleKeyDown, handleContextMenu };
}
