import { type ClipSpec, clipId, durationFlicks, nonNegativeFlicks, trackId } from "@muejam/sdk";
import { buildClipItemFromBin } from "../projects/project-model";
import type { InsertBatchOp } from "../timeline/kernel-types";
import type { TimelineClipboardPayload } from "../timeline/timeline-clipboard";
import {
  findNonOverlappingStart,
  findNonOverlappingTrackStart,
  type TimelineInterval,
} from "../timeline/timeline-overlap";
import {
  findTrack,
  findTrackByKind,
  mediaTrackKindFor,
  quantizeToFrame,
  trackEndFlicks,
  uniqueTimelineId,
} from "../timeline/timeline-queries";
import { buildClipSpec } from "../timeline/transaction-compiler";
import type { TimelineItemView, TimelineViewModel } from "../timeline/types";
import type { StudioMediaBinItem } from "../viewport/types";

export interface PastePlan {
  readonly ops: InsertBatchOp[];
  readonly specs: ClipSpec[];
  readonly gaps: {
    readonly gapId: string;
    readonly track: string;
    readonly start: number;
    readonly duration: number;
  }[];
  readonly hints: Record<string, Partial<TimelineItemView>>;
  readonly mainCursor: number;
}

interface PasteStepState {
  readonly model: TimelineViewModel;
  readonly payload: TimelineClipboardPayload;
  readonly createdAt: number;
  readonly plan: PastePlan;
  readonly occupied: Map<string, TimelineInterval[]>;
  mainCursor: number;
  opIndex: number;
}

function specForPastedItem(
  entry: TimelineClipboardPayload["entries"][number],
  newId: string,
  targetTrackId: string,
  item: TimelineItemView,
  stripAnchor: boolean,
): ClipSpec {
  return buildClipSpec({
    clipId: newId,
    trackId: targetTrackId,
    mediaKind: entry.item.mediaKind ?? "video",
    assetId: entry.item.assetId ?? "0".repeat(64),
    startFlicks: item.startFlicks,
    durationFlicks: item.durationFlicks,
    sourceInFlicks: entry.item.sourceInFlicks ?? 0,
    speedMultiplier: entry.item.speedMultiplier ?? 1,
    gainLinear: entry.item.gainLinear ?? 1,
    ...(entry.item.transform !== undefined ? { transform: entry.item.transform as never } : {}),
    ...(entry.item.captionText !== undefined ? { captionText: entry.item.captionText } : {}),
    ...(entry.item.anchor !== undefined && !stripAnchor
      ? {
          anchor: {
            clipId: entry.item.anchor.clipId,
            sourcePtsFlicks: entry.item.anchor.sourcePtsFlicks,
          },
        }
      : {}),
  });
}

function initialOccupied(model: TimelineViewModel): Map<string, TimelineInterval[]> {
  const occupied = new Map<string, TimelineInterval[]>();
  for (const track of model.tracks) {
    occupied.set(
      track.trackId,
      track.items.map((item) => ({
        id: item.id,
        startFlicks: item.startFlicks,
        durationFlicks: item.durationFlicks,
      })),
    );
  }
  return occupied;
}

function resolvePasteStart(
  state: PasteStepState,
  trackIdValue: string,
  trackKind: TimelineViewModel["tracks"][number]["kind"],
  requestedStartFlicks: number,
  durationFlicksValue: number,
): number {
  if (trackKind === "main") {
    if (state.mainCursor === 0) {
      const mainTrack = findTrack(state.model, trackIdValue);
      state.mainCursor = mainTrack === null ? 0 : trackEndFlicks(mainTrack);
    }
    const start = state.mainCursor;
    state.mainCursor += durationFlicksValue;
    return start;
  }
  const intervals = state.occupied.get(trackIdValue) ?? [];
  // Audio layers may overlap freely; video overlays and captions remain collision-free.
  const start =
    trackKind === "audio"
      ? Math.max(0, requestedStartFlicks)
      : findNonOverlappingStart({
          intervals,
          startFlicks: requestedStartFlicks,
          durationFlicks: durationFlicksValue,
        });
  state.occupied.set(trackIdValue, [
    ...intervals,
    { id: `paste-${state.opIndex}`, startFlicks: start, durationFlicks: durationFlicksValue },
  ]);
  return start;
}

function addPastedEntry(
  state: PasteStepState,
  entry: TimelineClipboardPayload["entries"][number],
): void {
  const targetTrack =
    findTrack(state.model, entry.trackId) ?? findTrackByKind(state.model, entry.trackKind);
  if (targetTrack === null) return;
  state.opIndex += 1;
  const newId = uniqueTimelineId(state.model, entry.item.id, `paste${state.opIndex}`);
  const relative = Math.max(0, entry.item.startFlicks - state.payload.originFlicks);
  const startFlicks = resolvePasteStart(
    state,
    targetTrack.trackId,
    targetTrack.kind,
    state.createdAt + relative,
    entry.item.durationFlicks,
  );
  const item: TimelineItemView = { ...entry.item, id: newId, startFlicks };
  if (targetTrack.kind === "main") delete (item as { anchor?: unknown }).anchor;
  state.plan.hints[newId] = {
    label: entry.item.label,
    ...(entry.item.sourceId !== undefined ? { sourceId: entry.item.sourceId } : {}),
    ...(entry.item.peaks !== undefined ? { peaks: entry.item.peaks } : {}),
  };
  if (entry.item.kind === "gap") {
    if (targetTrack.kind !== "main") return;
    state.plan.ops.push({ op: "insert_gap", trackId: targetTrack.trackId, item });
    state.plan.gaps.push({
      gapId: newId,
      track: targetTrack.trackId,
      start: startFlicks,
      duration: item.durationFlicks,
    });
    return;
  }
  state.plan.ops.push({
    op: "insert_clip",
    trackId: targetTrack.trackId,
    trackKind: targetTrack.kind,
    item,
  });
  state.plan.specs.push(
    specForPastedItem(entry, newId, targetTrack.trackId, item, targetTrack.kind === "main"),
  );
}

export function buildPastePlan(
  model: TimelineViewModel,
  payload: TimelineClipboardPayload,
  atFlicks: number,
): PastePlan {
  const state: PasteStepState = {
    model,
    payload,
    createdAt: Math.max(0, quantizeToFrame(atFlicks, model)),
    plan: { ops: [], specs: [], gaps: [], hints: {}, mainCursor: 0 },
    occupied: initialOccupied(model),
    mainCursor: 0,
    opIndex: 0,
  };
  for (const entry of payload.entries) addPastedEntry(state, entry);
  return { ...state.plan, mainCursor: state.mainCursor };
}

export function configurePasteBuilder(
  builder: import("@muejam/sdk").TransactionBuilder,
  plan: PastePlan,
): void {
  for (const spec of plan.specs) builder.addClip(spec);
  for (const gap of plan.gaps) {
    builder.insertGap({
      gapId: clipId(gap.gapId),
      trackId: trackId(gap.track),
      startFlicks: nonNegativeFlicks(gap.start),
      durationFlicks: durationFlicks(Math.max(1, gap.duration)),
    });
  }
}

export interface BinTimelineInsertPlan {
  readonly op: InsertBatchOp;
  readonly spec: ClipSpec;
  readonly hints: Record<string, Partial<TimelineItemView>>;
}

function resolveInsertTrack(
  model: TimelineViewModel,
  binItem: StudioMediaBinItem,
  requestedTrackId?: string,
) {
  if (requestedTrackId !== undefined) {
    const hit = findTrack(model, requestedTrackId);
    const isVisual = binItem.kind === "video" || binItem.kind === "image";
    const compatible =
      hit !== null &&
      hit.locked !== true &&
      ((isVisual && (hit.kind === "overlay" || hit.kind === "main")) ||
        (binItem.kind === "audio" && hit.kind === "audio") ||
        (binItem.kind === "caption" && hit.kind === "caption"));
    if (compatible) return hit;
  }
  return findTrackByKind(model, mediaTrackKindFor(binItem.kind));
}

function resolveBinInsertStart(
  targetTrack: TimelineViewModel["tracks"][number],
  startFlicks: number | undefined,
  model: TimelineViewModel,
  durationFlicks: number,
): number {
  const end = trackEndFlicks(targetTrack);
  const requested = Math.max(
    0,
    startFlicks === undefined ? end : quantizeToFrame(startFlicks, model),
  );
  if (targetTrack.kind === "main") return end;
  if (targetTrack.kind === "caption") {
    return findNonOverlappingTrackStart(targetTrack, requested, durationFlicks);
  }
  // Audio and overlay lanes support free stacking/overlap at the requested time.
  return requested;
}

export function buildBinTimelineInsertPlan(
  model: TimelineViewModel,
  binItem: StudioMediaBinItem,
  startFlicks?: number,
  requestedTrackId?: string,
): BinTimelineInsertPlan | null {
  const targetTrack = resolveInsertTrack(model, binItem, requestedTrackId);
  if (targetTrack === null) return null;
  const computedStart = resolveBinInsertStart(
    targetTrack,
    startFlicks,
    model,
    binItem.durationFlicks,
  );
  const newId = uniqueTimelineId(model, binItem.id, "clip");
  const item = buildClipItemFromBin(binItem, newId, computedStart, binItem.id);
  const op: InsertBatchOp = {
    op: "insert_clip",
    trackId: targetTrack.trackId,
    trackKind: targetTrack.kind,
    item,
  };
  const spec = buildClipSpec({
    clipId: newId,
    trackId: targetTrack.trackId,
    mediaKind: item.mediaKind ?? binItem.kind,
    assetId: item.assetId ?? "0".repeat(64),
    startFlicks: computedStart,
    durationFlicks: item.durationFlicks,
    sourceInFlicks: 0,
    speedMultiplier: item.speedMultiplier ?? 1,
    gainLinear: item.gainLinear ?? 1,
    ...(item.transform !== undefined ? { transform: item.transform as never } : {}),
    ...(item.captionText !== undefined ? { captionText: item.captionText } : {}),
  });
  return {
    op,
    spec,
    hints: {
      [newId]: {
        label: binItem.title,
        sourceId: binItem.id,
        ...(binItem.waveform !== undefined ? { peaks: binItem.waveform } : {}),
      },
    },
  };
}
