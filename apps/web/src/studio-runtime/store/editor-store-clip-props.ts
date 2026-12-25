import { clipId, FLICKS_PER_SECOND, nonNegativeFlicks, trackId } from "@muejam/sdk";
import { type AudioDuckingConfig, clampAudioDucking } from "../extensions/inspector/ducking-config";
import {
  findClipLocation,
  findTrack,
  fitModeCode,
  trackKindCode,
  transformF64,
  uniqueTrackId,
} from "../timeline/timeline-queries";
import type { TimelineTrackView, TimelineTransformView } from "../timeline/types";
import { StudioEditorStoreKernelCore } from "./editor-store-kernel-core";
import { planExtractAudioFromVideo } from "./extract-audio-plan";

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

  public setClipTransformValuesAction(clip: string, next: TimelineTransformView): Promise<boolean> {
    const values = transformF64(next);
    const fit = fitModeCode(next.fitMode);
    return this.executeKernelEdit({
      label: "set_clip_transform",
      configure: (builder) => builder.setTransform(clipId(clip), next as never),
      mutate: (port) => port.setClipTransform(clip, values, fit),
    });
  }

  public setClipCaptionStyleAction(
    clip: string,
    fontFamily: string,
    fontSizePx: number,
  ): Promise<boolean> {
    const family = fontFamily.trim().slice(0, 64) || "system-ui";
    const size = Math.max(8, Math.min(256, Number.isFinite(fontSizePx) ? fontSizePx : 36));
    return this.executeKernelEdit({
      label: "set_clip_caption_style",
      configure: (builder) =>
        builder.setCaptionText(
          clipId(clip),
          findClipLocation(this.snapshot.project.timeline, clip)?.item.captionText ?? "",
        ),
      mutate: (port) => port.setClipCaptionStyle(clip, family, size),
    });
  }

  public extractAudioFromClipAction(videoClipId: string): Promise<string | null> {
    const doc = this.snapshot.project;
    const plan = planExtractAudioFromVideo(doc.timeline, videoClipId, doc.binItems);
    if (plan === null) return Promise.resolve(null);
    return this.executeKernelEdit({
      label: "extract_audio",
      configure: (builder) =>
        builder.setGain(clipId(videoClipId), plan.mutedSourceVideo.gainLinear ?? 1),
      mutate: (port) =>
        port.extractAudioBatch({
          sourceTrackId: plan.sourceTrackId,
          sourceClipId: plan.sourceClipId,
          targetTrackId: plan.targetTrackId,
          createTrack: plan.createTrack,
          targetTrackLabel: plan.targetTrackLabel,
          audioClip: plan.extractedClip,
          opsCbor: plan.opsCbor,
          binItems: doc.binItems,
        }),
      hints: { [plan.extractedClip.id]: plan.extractedClip },
    }).then((ok) => (ok ? plan.extractedClip.id : null));
  }

  /** Persists project-level music ducking bus config (outside kernel CBOR undo history). */
  public setAudioDuckingAction(patch: Partial<AudioDuckingConfig>): Promise<boolean> {
    return this.runProjectOperation(async () => {
      await this.ensurePersistence();
      const doc = this.snapshot.project;
      const merged = clampAudioDucking({ ...(doc.audioDucking ?? {}), ...patch });
      this.commitDocument({ ...doc, audioDucking: merged, updatedAtMs: this.now() }, true, {
        keepKernel: true,
      });
      await this.persistChain;
      return true;
    });
  }

  /** Lazily extracts a standalone stereo 16-bit PCM .wav Blob in media-ingest.worker.ts. */
  public async exportClipWavAction(
    clip: string,
  ): Promise<{ readonly blob: Blob; readonly fileName: string } | null> {
    await this.ensurePersistence();
    const doc = this.snapshot.project;
    const loc = findClipLocation(doc.timeline, clip);
    if (loc === null || loc.item.assetId === undefined || this.persistence === null) return null;
    const bin = doc.binItems.find((entry) => entry.assetId === loc.item.assetId);
    const raw = await this.persistence.assetStore.readOriginal(doc.id, loc.item.assetId);
    if (raw === null) return null;
    const owned = new Uint8Array(new ArrayBuffer(raw.byteLength));
    owned.set(raw);
    const file = new File([owned], bin?.fileName ?? `${loc.item.label}.webm`, {
      type: bin?.mimeType ?? "video/webm",
    });
    const durationSec = Math.max(0.01, loc.item.durationFlicks / FLICKS_PER_SECOND);
    const { runExtractAudioWav } = await import("../media/media-ingest-client");
    const result = await runExtractAudioWav(file, durationSec);
    const safeName =
      loc.item.label.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "audio";
    return { blob: result.blob, fileName: `${safeName}.wav` };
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
    const videoCount = model.tracks.filter((t) => t.kind === "main" || t.kind === "overlay").length;
    const label =
      kind === "overlay" ? `Video ${videoCount + 1}` : kind === "audio" ? "Audio" : "Captions";
    return this.executeKernelEdit({
      label: "add_track",
      configure: (builder) => builder.addTrack(trackId(id), kind, label),
      mutate: (port) => port.addTrack(id, trackKindCode(kind), label),
    }).then((ok) => (ok ? id : null));
  }

  /** Reorders a layer row in the project document (custom layer stacking, e.g. audio above video). */
  public moveTrackOrderAction(track: string, direction: "up" | "down"): Promise<boolean> {
    return this.runProjectOperation(async () => {
      await this.ensurePersistence();
      const doc = this.snapshot.project;
      const tracks = [...doc.timeline.tracks];
      const index = tracks.findIndex((candidate) => candidate.trackId === track);
      const swapWith = direction === "up" ? index - 1 : index + 1;
      if (index < 0 || swapWith < 0 || swapWith >= tracks.length) return false;
      const current = tracks[index];
      const neighbor = tracks[swapWith];
      if (current === undefined || neighbor === undefined) return false;
      tracks[index] = neighbor;
      tracks[swapWith] = current;
      this.commitDocument(
        {
          ...doc,
          timeline: { ...doc.timeline, tracks },
          updatedAtMs: this.now(),
        },
        true,
        { keepKernel: true },
      );
      await this.persistChain;
      return true;
    });
  }

  /** Drag-and-drop layer reorder: moves `track` into the target row's slot. */
  public reorderTrackAction(track: string, targetTrack: string): Promise<boolean> {
    return this.runProjectOperation(async () => {
      await this.ensurePersistence();
      if (track === targetTrack) return false;
      const doc = this.snapshot.project;
      const tracks = [...doc.timeline.tracks];
      const from = tracks.findIndex((candidate) => candidate.trackId === track);
      const to = tracks.findIndex((candidate) => candidate.trackId === targetTrack);
      if (from < 0 || to < 0) return false;
      const [moved] = tracks.splice(from, 1);
      if (moved === undefined) return false;
      tracks.splice(to, 0, moved);
      this.commitDocument(
        { ...doc, timeline: { ...doc.timeline, tracks }, updatedAtMs: this.now() },
        true,
        { keepKernel: true },
      );
      await this.persistChain;
      return true;
    });
  }

  public removeTrackAction(track: string): Promise<boolean> {
    return this.executeKernelEdit({
      label: "remove_track",
      configure: (builder) => builder.removeTrack(trackId(track)),
      mutate: (port) => port.removeTrack(track),
    });
  }
}
