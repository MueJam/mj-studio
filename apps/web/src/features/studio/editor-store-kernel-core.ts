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
import { planMergeWithNeighbor } from "../timeline/timeline-merge-plan";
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
import {
  type MainMoveContext,
  moveMainClipAction,
  moveOverlayClip,
  moveOverlayClipToMain,
} from "./editor-store-main-move";
import type { KernelApplyOutcome } from "./timeline-kernel-bridge";

interface KernelEditArgs {
  readonly label: string;
  readonly configure: (builder: TransactionBuilder) => void;
  readonly mutate: (port: TimelineKernelPort) => void;
  readonly hints?: Readonly<Record<string, Partial<TimelineItemView>>>;
}

export interface MergeClipsResult {
  readonly ok: boolean;
  readonly keptClipId: string | null;
  readonly message: string;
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

  private mainMoveContext(): MainMoveContext {
    return {
      model: this.snapshot.project.timeline,
      binItems: this.snapshot.project.binItems,
      executeKernelEdit: (args) => this.executeKernelEdit(args),
      reorderMainClip: (clip, trackIdValue, requested) =>
        this.reorderMainClip(clip, trackIdValue, requested),
    };
  }

  public moveClipAction(clip: string, targetTrack: string, startFlicks: number): Promise<boolean> {
    const model = this.snapshot.project.timeline;
    const location = findClipLocation(model, clip);
    const target = findTrack(model, targetTrack);
    if (location === null || target === null) return Promise.resolve(false);
    const requested = quantizeToFrame(clampTimelineFlicks(startFlicks, MAX_FLICKS_INT53), model);
    const ctx = this.mainMoveContext();
    if (target.locked === true) {
      return Promise.resolve(
        this.rejectWithNotice("Unlock that track before moving clips onto it."),
      );
    }
    if (location.track.kind === "main") {
      return moveMainClipAction(ctx, clip, location, target, requested, (message) =>
        this.rejectWithNotice(message),
      );
    }
    if (target.kind === "main") {
      return moveOverlayClipToMain(ctx, clip, location.track, target, location.item, requested);
    }
    return moveOverlayClip(ctx, clip, target, location.item.durationFlicks, requested);
  }

  public nudgeClipAction(clip: string, deltaFlicks: number): Promise<boolean> {
    const model = this.snapshot.project.timeline;
    const location = findClipLocation(model, clip);
    if (location === null) return Promise.resolve(false);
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
    // Audio is mix-stackable: clips may overlap in time on the same audio track so users can
    // trim and slide voice/music beds freely. Overlay and caption tracks keep visual lanes clean.
    if (
      location.track.kind !== "audio" &&
      overlapsOtherClip(location.track, safeStart, safeDuration, clip)
    ) {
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

  public async mergeClipWithNeighborAction(clip: string): Promise<MergeClipsResult> {
    const plan = planMergeWithNeighbor(this.snapshot.project.timeline, clip);
    if (!plan.ok) {
      this.setSnapshot({ notice: { tone: "error", message: plan.message } });
      return { ok: false, keptClipId: null, message: plan.message };
    }
    const earlier =
      plan.kind === "combine"
        ? this.snapshot.project.timeline.tracks
            .find((track) => track.trackId === plan.trackId)
            ?.items.find((item) => item.id === plan.keptClipId)
        : undefined;
    const ok = await this.executeKernelEdit({
      label: plan.kind === "combine" ? "merge_clips" : "join_clips",
      configure: (builder) => {
        if (plan.kind === "combine" && earlier !== undefined) {
          builder.trimClip(
            clipId(plan.keptClipId),
            nonNegativeFlicks(earlier.startFlicks),
            durationFlicks(Math.max(1, earlier.durationFlicks)),
            nonNegativeFlicks(earlier.sourceInFlicks ?? 0),
          );
          for (const removedId of plan.removedClipIds) builder.removeClip(clipId(removedId));
          return;
        }
        builder.moveClip(
          clipId(plan.movedClipId),
          trackId(plan.trackId),
          nonNegativeFlicks(plan.partnerStartFlicks),
        );
      },
      mutate: (port) =>
        port.replaceTracksBatch(
          [{ trackId: plan.trackId, trackKind: plan.trackKind, items: plan.items }],
          this.snapshot.project.binItems,
        ),
      ...(Object.keys(plan.hint).length > 0 ? { hints: { [plan.keptClipId]: plan.hint } } : {}),
    });
    if (!ok) return { ok: false, keptClipId: null, message: "Could not merge those clips." };
    return { ok: true, keptClipId: plan.keptClipId, message: plan.message };
  }

  public duplicateClipAction(clip: string): Promise<string | null> {
    const model = this.snapshot.project.timeline;
    const location = findClipLocation(model, clip);
    if (location === null || location.item.kind !== "clip") return Promise.resolve(null);
    const newId = uniqueTimelineId(model, clip, "copy");
    const adjacentStart = location.item.startFlicks + location.item.durationFlicks;
    const start =
      location.track.kind === "main"
        ? trackEndFlicks(location.track)
        : location.track.kind === "audio"
          ? adjacentStart
          : findNonOverlappingTrackStart(
              location.track,
              adjacentStart,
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
