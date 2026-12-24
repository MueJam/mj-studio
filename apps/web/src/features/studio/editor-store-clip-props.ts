import { clipId, nonNegativeFlicks, trackId } from "@muejam/sdk";
import {
  findClipLocation,
  findTrack,
  fitModeCode,
  trackKindCode,
  transformF64,
  uniqueTrackId,
} from "../timeline/timeline-queries";
import type { TimelineTrackView } from "../timeline/types";
import { StudioEditorStoreKernelCore } from "./editor-store-kernel-core";

export interface TrackStatePatch {
  readonly muted?: boolean;
  readonly locked?: boolean;
  readonly hidden?: boolean;
}

export class StudioEditorStoreClipProps extends StudioEditorStoreKernelCore {
  public setClipSpeedAction(clip: string, speed: number): Promise<boolean> {
    return this.executeKernelEdit({
      label: "set_clip_speed",
      configure: (builder) => builder.setSpeed(clipId(clip), speed),
      mutate: (port) => port.setClipSpeed(clip, speed),
    });
  }

  public setClipGainAction(
    clip: string,
    gainLinear: number,
    audioMuted?: boolean,
  ): Promise<boolean> {
    return this.executeKernelEdit({
      label: "set_clip_gain",
      configure: (builder) => builder.setGain(clipId(clip), gainLinear),
      mutate: (port) => port.setClipGain(clip, gainLinear, audioMuted),
    });
  }

  public setClipCaptionTextAction(clip: string, text: string): Promise<boolean> {
    return this.executeKernelEdit({
      label: "set_clip_caption_text",
      configure: (builder) => builder.setCaptionText(clipId(clip), text),
      mutate: (port) => port.setClipCaptionText(clip, text),
    });
  }

  public setClipAnchorAction(
    clip: string,
    parentClipId: string | null,
    sourcePtsFlicks: number,
  ): Promise<boolean> {
    return this.executeKernelEdit({
      label: "set_clip_anchor",
      configure: (builder) =>
        builder.setAnchor(
          clipId(clip),
          parentClipId === null
            ? undefined
            : {
                clipId: clipId(parentClipId),
                sourcePtsFlicks: nonNegativeFlicks(Math.max(0, Math.round(sourcePtsFlicks))),
              },
        ),
      mutate: (port) => port.setClipAnchor(clip, parentClipId, sourcePtsFlicks),
    });
  }

  public setClipTransformAction(clip: string): Promise<boolean> {
    const location = findClipLocation(this.snapshot.project.timeline, clip);
    if (location === null || location.item.transform === undefined) return Promise.resolve(false);
    const values = transformF64(location.item.transform);
    const fit = fitModeCode(location.item.transform.fitMode);
    return this.executeKernelEdit({
      label: "set_clip_transform",
      configure: (builder) => builder.setTransform(clipId(clip), location.item.transform as never),
      mutate: (port) => port.setClipTransform(clip, values, fit),
    });
  }

  private trackStatePatch(track: TimelineTrackView, patch: TrackStatePatch): TrackStatePatch {
    return {
      muted: patch.muted ?? track.muted ?? false,
      locked: patch.locked ?? track.locked ?? false,
      hidden: patch.hidden ?? track.hidden ?? false,
    };
  }

  public setTrackStateAction(track: string, patch: TrackStatePatch): Promise<boolean> {
    const model = this.snapshot.project.timeline;
    const trackView = findTrack(model, track);
    if (trackView === null) return Promise.resolve(false);
    const next = this.trackStatePatch(trackView, patch);
    return this.executeKernelEdit({
      label: "set_track_state",
      configure: (builder) => builder.setTrackState(trackId(track), next),
      mutate: (port) => port.setTrackState(track, next.muted, next.locked, next.hidden),
    });
  }

  public toggleTrackMutedAction(track: string): Promise<boolean> {
    const trackView = findTrack(this.snapshot.project.timeline, track);
    if (trackView === null) return Promise.resolve(false);
    return this.setTrackStateAction(track, { muted: !(trackView.muted === true) });
  }

  public toggleTrackLockedAction(track: string): Promise<boolean> {
    const trackView = findTrack(this.snapshot.project.timeline, track);
    if (trackView === null) return Promise.resolve(false);
    return this.setTrackStateAction(track, { locked: !(trackView.locked === true) });
  }

  public toggleTrackHiddenAction(track: string): Promise<boolean> {
    const trackView = findTrack(this.snapshot.project.timeline, track);
    if (trackView === null) return Promise.resolve(false);
    return this.setTrackStateAction(track, { hidden: !(trackView.hidden === true) });
  }

  public addTrackAction(kind: "overlay" | "audio" | "caption"): Promise<string | null> {
    const model = this.snapshot.project.timeline;
    const id = uniqueTrackId(model, kind);
    const label = kind === "overlay" ? "Overlay" : kind === "audio" ? "Audio" : "Captions";
    return this.executeKernelEdit({
      label: "add_track",
      configure: (builder) => builder.addTrack(trackId(id), kind, label),
      mutate: (port) => port.addTrack(id, trackKindCode(kind), label),
    }).then((ok) => (ok ? id : null));
  }

  public removeTrackAction(track: string): Promise<boolean> {
    return this.executeKernelEdit({
      label: "remove_track",
      configure: (builder) => builder.removeTrack(trackId(track)),
      mutate: (port) => port.removeTrack(track),
    });
  }
}
