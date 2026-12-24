import {
  clipId,
  durationFlicks,
  MAX_FLICKS_INT53,
  nonNegativeFlicks,
  type Transaction,
  type TransactionBuilder,
  trackId,
} from "@muejam/sdk";
import type { TimelineKernelPort } from "../timeline/kernel-types";
import { findNonOverlappingTrackStart, overlapsOtherClip } from "../timeline/timeline-overlap";
import {
  clampTimelineFlicks,
  findClipLocation,
  findMainReorderTarget,
  findTrack,
  frameDurationFlicks,
  quantizeToFrame,
  stepFlicksFor,
  trackEndFlicks,
  uniqueTimelineId,
} from "../timeline/timeline-queries";
import type { TimelineItemView } from "../timeline/types";
import { StudioEditorStoreBase } from "./editor-store-base";
import type { KernelApplyOutcome } from "./timeline-kernel-bridge";

function resolveTrimMediaKind(
  doc: import("../projects/project-migrations").StudioProjectDocument,
  location: import("../timeline/timeline-queries").ClipLocation,
): import("../timeline/types").TimelineMediaKind {
  if (location.item.mediaKind !== undefined) return location.item.mediaKind;
  const sourceId = location.item.sourceId ?? location.item.id;
  const binItem = doc.binItems.find((item) => item.id === sourceId);
  if (binItem !== undefined) return binItem.kind;
  if (location.track.kind === "audio") return "audio";
  if (location.track.kind === "caption") return "caption";
  if (location.track.kind === "overlay") return "image";
  return "video";
}

function _resolveTrimTimeBased(
  doc: import("../projects/project-migrations").StudioProjectDocument,
  location: import("../timeline/timeline-queries").ClipLocation,
): boolean {
  const kind = resolveTrimMediaKind(doc, location);
  return kind === "video" || kind === "audio";
}

interface KernelEditArgs {
  readonly label: string;
  readonly configure: (builder: TransactionBuilder) => void;
  readonly mutate: (port: TimelineKernelPort) => void;
  readonly hints?: Readonly<Record<string, Partial<TimelineItemView>>>;
}

export class StudioEditorStoreKernelCore extends StudioEditorStoreBase {
  public getLastTransaction(): Transaction | null {
    return this.lastTransaction;
  }

  protected async executeKernelEdit(args: KernelEditArgs): Promise<boolean> {
    return this.runProjectOperation(async () => {
      try {
        await this.ensurePersistence();
        const doc = this.snapshot.project;
        const outcome: KernelApplyOutcome = await this.kernel.apply({
          projectId: doc.id,
          model: doc.timeline,
          binItems: doc.binItems,
          label: args.label,
          configure: args.configure,
          mutate: args.mutate,
          ...(args.hints !== undefined ? { hints: args.hints } : {}),
        });
        this.lastTransaction = outcome.transaction;
        const nextDoc = {
          ...doc,
          timeline: outcome.timeline,
          updatedAtMs: this.now(),
        };
        this.commitDocument(nextDoc, true, { keepKernel: true });
        this.setSnapshot({
          kernelKind: outcome.kernelKind,
          timelineRev: outcome.rev,
          canUndo: outcome.canUndo,
          canRedo: outcome.canRedo,
        });
        await this.persistChain;
        return true;
      } catch (error) {
        this.reportTimelineError(error);
        return false;
      }
    });
  }

  private reportTimelineError(error: unknown): void {
    const message = error instanceof Error ? error.message : "Timeline edit failed.";
    this.setSnapshot({ notice: { tone: "error", message } });
  }

  private rejectWithNotice(message: string): false {
    this.setSnapshot({ notice: { tone: "error", message } });
    return false;
  }

  private reorderMainClip(
    clip: string,
    mainTrackId: string,
    requestedStartFlicks: number,
  ): Promise<boolean> {
    const track = findTrack(this.snapshot.project.timeline, mainTrackId);
    if (track === null) return Promise.resolve(false);
    const reorder = findMainReorderTarget(track, clip, requestedStartFlicks);
    if (reorder === null || reorder.targetIndex === reorder.originalIndex) {
      return Promise.resolve(true);
    }
    return this.executeKernelEdit({
      label: "ripple_move",
      configure: (builder) =>
        builder.moveClip(
          clipId(clip),
          trackId(mainTrackId),
          nonNegativeFlicks(reorder.slotStartFlicks),
        ),
      mutate: (port) => port.rippleMove(mainTrackId, clip, reorder.targetIndex, 0),
    });
  }

  public moveClipAction(clip: string, targetTrack: string, startFlicks: number): Promise<boolean> {
    const model = this.snapshot.project.timeline;
    const location = findClipLocation(model, clip);
    const target = findTrack(model, targetTrack);
    if (location === null || target === null) return Promise.resolve(false);
    const requested = quantizeToFrame(clampTimelineFlicks(startFlicks, MAX_FLICKS_INT53), model);
    if (location.track.kind === "main") {
      if (target.kind !== "main" || target.trackId !== location.track.trackId) {
        return Promise.resolve(
          this.rejectWithNotice("Main track clips can only be reordered on the Main track."),
        );
      }
      return this.reorderMainClip(clip, location.track.trackId, requested);
    }
    if (target.kind === "main") {
      return Promise.resolve(this.rejectWithNotice("Drag non-Main clips onto non-Main tracks."));
    }
    const start = findNonOverlappingTrackStart(
      target,
      requested,
      location.item.durationFlicks,
      clip,
    );
    return this.executeKernelEdit({
      label: "move_clip_free",
      configure: (builder) =>
        builder.moveClip(clipId(clip), trackId(targetTrack), nonNegativeFlicks(start)),
      mutate: (port) => port.moveClipFree(clip, targetTrack, start, 0),
    });
  }

  public nudgeClipAction(clip: string, deltaFlicks: number): Promise<boolean> {
    const model = this.snapshot.project.timeline;
    const location = findClipLocation(model, clip);
    if (location === null) return Promise.resolve(false);
    if (location.track.kind === "main") {
      return Promise.resolve(this.rejectWithNotice("Main track clips cannot be nudged freely."));
    }
    const start = Math.max(0, Math.round(location.item.startFlicks + deltaFlicks));
    return this.moveClipAction(clip, location.track.trackId, start);
  }

  public trimClipAction(
    clip: string,
    startFlicks: number,
    duration: number,
    sourceInFlicks: number,
  ): Promise<boolean> {
    const model = this.snapshot.project.timeline;
    const location = findClipLocation(model, clip);
    if (location === null) return Promise.resolve(false);
    const minDuration = Math.max(1, frameDurationFlicks(model));
    const safeDuration = Math.max(minDuration, Math.round(duration));
    const safeStart = Math.max(0, Math.round(startFlicks));
    const safeSourceIn = Math.max(0, Math.round(sourceInFlicks));
    const isTimeBased = location.item.mediaKind === "video" || location.item.mediaKind === "audio";
    const configure = (builder: TransactionBuilder): void => {
      builder.trimClip(
        clipId(clip),
        nonNegativeFlicks(safeStart),
        durationFlicks(safeDuration),
        nonNegativeFlicks(isTimeBased ? safeSourceIn : 0),
      );
    };
    if (location.track.kind === "main") {
      return this.executeKernelEdit({
        label: "ripple_trim",
        configure,
        mutate: (port) =>
          port.rippleTrim(
            location.track.trackId,
            clip,
            safeDuration,
            isTimeBased ? safeSourceIn : Number.NaN,
            0,
          ),
      });
    }
    if (overlapsOtherClip(location.track, safeStart, safeDuration, clip)) {
      return Promise.resolve(
        this.rejectWithNotice("Trim would overlap another clip on that track."),
      );
    }
    return this.executeKernelEdit({
      label: "trim_clip_free",
      configure,
      mutate: (port) =>
        port.trimClipFree(clip, safeStart, safeDuration, isTimeBased ? safeSourceIn : 0, 0),
    });
  }

  public async splitClipAction(clip: string, splitAtFlicks: number): Promise<string | null> {
    const model = this.snapshot.project.timeline;
    const location = findClipLocation(model, clip);
    if (location === null || location.item.kind !== "clip") return null;
    const start = location.item.startFlicks;
    const end = start + location.item.durationFlicks;
    const step = stepFlicksFor(model);
    const split = Math.min(
      end - step,
      Math.max(start + step, quantizeToFrame(splitAtFlicks, model)),
    );
    if (split <= start || split >= end) return null;
    const rightId = uniqueTimelineId(model, clip, "right");
    const mutate = (port: TimelineKernelPort): void => {
      if (location.track.kind === "main") {
        port.rippleSplit(location.track.trackId, clip, split, rightId, 0);
      } else {
        port.splitClipFree(clip, split, rightId, 0);
      }
    };
    const ok = await this.executeKernelEdit({
      label: "split_clip",
      configure: (builder) =>
        builder.splitClip(clipId(clip), nonNegativeFlicks(split), clipId(rightId)),
      mutate,
      hints: {
        [rightId]: {
          label: location.item.label,
          ...(location.item.sourceId !== undefined ? { sourceId: location.item.sourceId } : {}),
          ...(location.item.peaks !== undefined ? { peaks: location.item.peaks } : {}),
        },
      },
    });
    return ok ? rightId : null;
  }

  public rippleDeleteClipAction(clip: string): Promise<boolean> {
    const model = this.snapshot.project.timeline;
    const location = findClipLocation(model, clip);
    if (location === null) return Promise.resolve(false);
    if (location.track.kind === "main") {
      return this.executeKernelEdit({
        label: "ripple_delete",
        configure: (builder) => builder.rippleDelete(clipId(clip)),
        mutate: (port) => port.rippleDelete(location.track.trackId, clip, 0),
      });
    }
    return this.executeKernelEdit({
      label: "remove_clip_free",
      configure: (builder) => builder.removeClip(clipId(clip)),
      mutate: (port) => port.removeClipFree(clip, 0),
    });
  }

  public liftDeleteClipAction(clip: string): Promise<boolean> {
    const model = this.snapshot.project.timeline;
    const location = findClipLocation(model, clip);
    if (location === null) return Promise.resolve(false);
    if (location.item.kind !== "clip") {
      return Promise.resolve(this.rejectWithNotice("Only clips can be lifted into a gap."));
    }
    if (location.track.kind !== "main") return this.rippleDeleteClipAction(clip);
    const gapId = uniqueTimelineId(model, clip, "gap");
    const gapStart = Math.max(0, location.item.startFlicks);
    return this.executeKernelEdit({
      label: "replace_clip_with_gap",
      configure: (builder) => {
        builder.removeClip(clipId(clip));
        builder.insertGap({
          gapId: clipId(gapId),
          trackId: trackId(location.track.trackId),
          startFlicks: nonNegativeFlicks(gapStart),
          durationFlicks: durationFlicks(Math.max(1, location.item.durationFlicks)),
        });
      },
      mutate: (port) => port.replaceClipWithGap(location.track.trackId, clip, gapId, 0),
      hints: { [gapId]: { label: "Gap" } },
    });
  }

  public duplicateClipAction(clip: string): Promise<string | null> {
    const model = this.snapshot.project.timeline;
    const location = findClipLocation(model, clip);
    if (location === null || location.item.kind !== "clip") return Promise.resolve(null);
    const newId = uniqueTimelineId(model, clip, "copy");
    const start =
      location.track.kind === "main"
        ? trackEndFlicks(location.track)
        : findNonOverlappingTrackStart(
            location.track,
            location.item.startFlicks + location.item.durationFlicks,
            location.item.durationFlicks,
            clip,
          );
    const hints = {
      [newId]: {
        label: location.item.label,
        ...(location.item.sourceId !== undefined ? { sourceId: location.item.sourceId } : {}),
        ...(location.item.peaks !== undefined ? { peaks: location.item.peaks } : {}),
      },
    };
    return this.executeKernelEdit({
      label: "duplicate_clip",
      configure: (builder) =>
        builder.duplicateClip(
          clipId(clip),
          clipId(newId),
          trackId(location.track.trackId),
          nonNegativeFlicks(Math.max(0, Math.round(start))),
        ),
      mutate: (port) =>
        port.duplicateClip(clip, newId, location.track.trackId, Math.max(0, Math.round(start))),
      hints,
    }).then((ok) => (ok ? newId : null));
  }

  public async undoAction(): Promise<boolean> {
    return this.runProjectOperation(async () => {
      try {
        await this.ensurePersistence();
        const doc = this.snapshot.project;
        const outcome = await this.kernel.undo({
          projectId: doc.id,
          model: doc.timeline,
          binItems: doc.binItems,
        });
        if (outcome === null) return false;
        this.lastTransaction = null;
        this.commitDocument({ ...doc, timeline: outcome.timeline, updatedAtMs: this.now() }, true, {
          keepKernel: true,
        });
        this.setSnapshot({
          kernelKind: outcome.kernelKind,
          timelineRev: outcome.rev,
          canUndo: outcome.canUndo,
          canRedo: outcome.canRedo,
          notice: { tone: "info", message: "Undid last edit." },
        });
        await this.persistChain;
        return true;
      } catch (error) {
        this.reportTimelineError(error);
        return false;
      }
    });
  }

  public async redoAction(): Promise<boolean> {
    return this.runProjectOperation(async () => {
      try {
        await this.ensurePersistence();
        const doc = this.snapshot.project;
        const outcome = await this.kernel.redo({
          projectId: doc.id,
          model: doc.timeline,
          binItems: doc.binItems,
        });
        if (outcome === null) return false;
        this.lastTransaction = null;
        this.commitDocument({ ...doc, timeline: outcome.timeline, updatedAtMs: this.now() }, true, {
          keepKernel: true,
        });
        this.setSnapshot({
          kernelKind: outcome.kernelKind,
          timelineRev: outcome.rev,
          canUndo: outcome.canUndo,
          canRedo: outcome.canRedo,
          notice: { tone: "info", message: "Redid last edit." },
        });
        await this.persistChain;
        return true;
      } catch (error) {
        this.reportTimelineError(error);
        return false;
      }
    });
  }
}
