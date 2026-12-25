import type { TimelineOp } from "@muejam/sdk";
import type { TimelineItemView } from "../../timeline/types";
import {
  clipSpecToItem,
  findClip,
  findTrack,
  markBlocked,
  type ProjectionState,
  rangeOf,
  reconcileRemovedParentAnchors,
  repackMain,
  replaceTrackItems,
  sortItems,
  tc,
  toTransformView,
} from "./diff-op-core";

export function projectAddTrack(
  s: ProjectionState,
  op: Extract<TimelineOp, { op: "add_track" }>,
  opIndex: number,
): void {
  markBlocked(
    s,
    op.trackId,
    opIndex,
    `add_track "${op.name}" is preview-only; add the track before batch commit.`,
  );
}

export function projectRemoveOrUpdateTrack(
  s: ProjectionState,
  op: Extract<TimelineOp, { op: "remove_track" | "set_track_state" }>,
  opIndex: number,
): void {
  const existing = findTrack(s, op.trackId);
  if (existing === undefined) {
    markBlocked(s, op.trackId, opIndex, `Track "${op.trackId}" not found.`);
    return;
  }
  markBlocked(
    s,
    op.trackId,
    opIndex,
    `${op.op} on "${existing.label}" is preview-only and not applied via track batch commit.`,
  );
}

export function projectAddClipOrGap(
  s: ProjectionState,
  op: Extract<TimelineOp, { op: "add_clip" | "insert_gap" }>,
  opIndex: number,
): void {
  const targetId = op.op === "add_clip" ? op.clip.trackId : op.gap.trackId;
  const track = findTrack(s, targetId);
  if (track === undefined) {
    markBlocked(s, targetId, opIndex, `Track "${targetId}" missing.`);
    return;
  }
  if (track.locked === true) {
    markBlocked(s, targetId, opIndex, `Unlock "${track.label}" before adding items.`);
    return;
  }
  const item: TimelineItemView =
    op.op === "add_clip"
      ? clipSpecToItem(op.clip)
      : {
          id: op.gap.gapId,
          kind: "gap",
          label: "Gap",
          startFlicks: op.gap.startFlicks,
          durationFlicks: op.gap.durationFlicks,
        };
  const next = sortItems([...track.items, item]);
  replaceTrackItems(s, track.trackId, track.kind === "main" ? repackMain(next) : next);
  s.hints[item.id] = { label: item.label };
  s.addedCount += 1;
  s.rows.push({
    id: `op-${opIndex}`,
    kind: "add",
    trackId: track.trackId,
    clipId: item.id,
    summary: `Add ${item.kind} "${item.label}" at ${tc(item.startFlicks, s)}`,
    afterRangeFlicks: rangeOf(item),
    opIndex,
    severity: "info",
  });
}

export function projectRemoveClip(
  s: ProjectionState,
  op: Extract<TimelineOp, { op: "remove_clip" | "ripple_delete" }>,
  opIndex: number,
): void {
  const found = findClip(s, op.clipId);
  if (found === undefined) {
    markBlocked(s, "", opIndex, `Clip "${op.clipId}" not found.`);
    return;
  }
  if (found.track.locked === true) {
    markBlocked(s, found.track.trackId, opIndex, `Unlock "${found.track.label}" to delete.`);
    return;
  }
  const remaining = found.track.items.filter((i) => i.id !== op.clipId);
  const repack = found.track.kind === "main" && op.op === "ripple_delete";
  replaceTrackItems(s, found.track.trackId, repack ? repackMain(remaining) : remaining);
  reconcileRemovedParentAnchors(s, op.clipId, op.orphanPolicy, opIndex);
  s.removedCount += 1;
  s.rows.push({
    id: `op-${opIndex}`,
    kind: op.op === "ripple_delete" ? "ripple_delete" : "remove",
    trackId: found.track.trackId,
    clipId: op.clipId,
    summary: `${op.op === "ripple_delete" ? "Ripple delete" : "Remove"} "${found.item.label}"`,
    beforeRangeFlicks: rangeOf(found.item),
    opIndex,
    severity: op.op === "ripple_delete" ? "warn" : "info",
  });
}

function commitTrackMove(
  s: ProjectionState,
  track: { readonly trackId: string; readonly kind: string },
  items: readonly TimelineItemView[],
): void {
  const sorted = sortItems(items);
  replaceTrackItems(s, track.trackId, track.kind === "main" ? repackMain(sorted) : sorted);
}

export function projectMoveClip(
  s: ProjectionState,
  op: Extract<TimelineOp, { op: "move_clip" }>,
  opIndex: number,
): void {
  const found = findClip(s, op.clipId);
  const dest = findTrack(s, op.targetTrackId);
  if (found === undefined || dest === undefined) {
    markBlocked(s, op.targetTrackId, opIndex, `Cannot move "${op.clipId}".`);
    return;
  }
  if (found.track.locked === true) {
    markBlocked(s, found.track.trackId, opIndex, `Unlock "${found.track.label}" before moving.`);
    return;
  }
  if (dest.locked === true) {
    markBlocked(s, dest.trackId, opIndex, `Unlock "${dest.label}" before moving.`);
    return;
  }
  const before = rangeOf(found.item);
  const moved = { ...found.item, startFlicks: op.startFlicks };
  if (dest.trackId === found.track.trackId) {
    commitTrackMove(
      s,
      dest,
      found.track.items.map((i) => (i.id === op.clipId ? moved : i)),
    );
  } else {
    commitTrackMove(
      s,
      found.track,
      found.track.items.filter((i) => i.id !== op.clipId),
    );
    commitTrackMove(s, dest, [...dest.items, moved]);
  }
  s.modifiedCount += 1;
  s.rows.push({
    id: `op-${opIndex}`,
    kind: "move",
    trackId: dest.trackId,
    clipId: op.clipId,
    summary: `Move "${found.item.label}" ${tc(before[0], s)} -> ${tc(op.startFlicks, s)}`,
    beforeRangeFlicks: before,
    afterRangeFlicks: rangeOf(moved),
    opIndex,
    severity: "info",
  });
}

export function projectTrimClip(
  s: ProjectionState,
  op: Extract<TimelineOp, { op: "trim_clip" }>,
  opIndex: number,
): void {
  const found = findClip(s, op.clipId);
  if (found === undefined || found.track.locked === true) {
    markBlocked(s, "", opIndex, `Cannot trim "${op.clipId}".`);
    return;
  }
  const trimmed = {
    ...found.item,
    startFlicks: op.startFlicks,
    durationFlicks: op.durationFlicks,
    sourceInFlicks: op.sourceInFlicks,
  };
  const items = found.track.items.map((i) => (i.id === op.clipId ? trimmed : i));
  replaceTrackItems(
    s,
    found.track.trackId,
    found.track.kind === "main" ? repackMain(items) : items,
  );
  s.modifiedCount += 1;
  s.rows.push({
    id: `op-${opIndex}`,
    kind: "trim",
    trackId: found.track.trackId,
    clipId: op.clipId,
    summary: `Trim "${found.item.label}" to ${tc(op.durationFlicks, s)}`,
    beforeRangeFlicks: rangeOf(found.item),
    afterRangeFlicks: rangeOf(trimmed),
    opIndex,
    severity: "info",
  });
}

export function projectDuplicateClip(
  s: ProjectionState,
  op: Extract<TimelineOp, { op: "duplicate_clip" }>,
  opIndex: number,
): void {
  const found = findClip(s, op.clipId);
  const dest = findTrack(s, op.targetTrackId);
  if (found === undefined || dest === undefined || dest.locked === true) {
    markBlocked(s, op.targetTrackId, opIndex, `Cannot duplicate "${op.clipId}".`);
    return;
  }
  const copy = { ...found.item, id: op.newClipId, startFlicks: op.startFlicks };
  replaceTrackItems(s, dest.trackId, sortItems([...dest.items, copy]));
  s.hints[copy.id] = { label: copy.label };
  s.addedCount += 1;
  s.rows.push({
    id: `op-${opIndex}`,
    kind: "add",
    trackId: dest.trackId,
    clipId: copy.id,
    summary: `Duplicate "${found.item.label}" at ${tc(op.startFlicks, s)}`,
    afterRangeFlicks: rangeOf(copy),
    opIndex,
    severity: "info",
  });
}

export function projectSplitClip(
  s: ProjectionState,
  op: Extract<TimelineOp, { op: "split_clip" }>,
  opIndex: number,
): void {
  const found = findClip(s, op.clipId);
  if (found === undefined || found.track.locked === true) {
    markBlocked(s, "", opIndex, `Unlock or restore "${op.clipId}" before splitting.`);
    return;
  }
  const leftDur = op.splitAtFlicks - found.item.startFlicks;
  const rightDur = found.item.durationFlicks - leftDur;
  if (leftDur <= 0 || rightDur <= 0) {
    markBlocked(s, found.track.trackId, opIndex, `Split point outside "${found.item.label}".`);
    return;
  }
  const speed = found.item.speedMultiplier ?? 1;
  const left = { ...found.item, durationFlicks: leftDur };
  const right: TimelineItemView = {
    ...found.item,
    id: op.rightClipId,
    startFlicks: op.splitAtFlicks,
    durationFlicks: rightDur,
    sourceInFlicks: (found.item.sourceInFlicks ?? 0) + Math.round(leftDur * speed),
  };
  s.hints[right.id] = { label: right.label };
  replaceTrackItems(
    s,
    found.track.trackId,
    found.track.items.flatMap((i) => (i.id === op.clipId ? [left, right] : [i])),
  );
  s.addedCount += 1;
  s.rows.push({
    id: `op-${opIndex}`,
    kind: "split",
    trackId: found.track.trackId,
    clipId: op.clipId,
    summary: `Split "${found.item.label}" at ${tc(op.splitAtFlicks, s)}`,
    beforeRangeFlicks: rangeOf(found.item),
    afterRangeFlicks: rangeOf(right),
    opIndex,
    severity: "info",
  });
}

type PropOp = Extract<
  TimelineOp,
  { op: "set_transform" | "set_speed" | "set_anchor" | "set_caption_text" | "set_gain" }
>;

function applyPropPatch(item: TimelineItemView, op: PropOp): TimelineItemView {
  if (op.op === "set_transform") return { ...item, transform: toTransformView(op.transform) };
  if (op.op === "set_speed") return { ...item, speedMultiplier: op.speedMultiplier };
  if (op.op === "set_gain") return { ...item, gainLinear: op.gainLinear };
  if (op.op === "set_caption_text") {
    return { ...item, captionText: op.text, label: op.text.slice(0, 60) || item.label };
  }
  if (op.anchor === undefined) {
    const { anchor: _a, ...detached } = item;
    return detached;
  }
  return {
    ...item,
    anchor: { clipId: op.anchor.clipId, sourcePtsFlicks: op.anchor.sourcePtsFlicks },
  };
}

export function projectPropertyOp(s: ProjectionState, op: PropOp, opIndex: number): void {
  const found = findClip(s, op.clipId);
  if (found === undefined || found.track.locked === true) {
    markBlocked(s, "", opIndex, `Cannot edit "${op.clipId}".`);
    return;
  }
  const updated = applyPropPatch(found.item, op);
  replaceTrackItems(
    s,
    found.track.trackId,
    found.track.items.map((i) => (i.id === op.clipId ? updated : i)),
  );
  s.modifiedCount += 1;
  s.rows.push({
    id: `op-${opIndex}`,
    kind: "modify",
    trackId: found.track.trackId,
    clipId: op.clipId,
    summary: `Update ${op.op.replace("set_", "")} on "${found.item.label}"`,
    beforeRangeFlicks: rangeOf(found.item),
    opIndex,
    severity: "info",
  });
}

export function projectIntentOrRecipe(
  s: ProjectionState,
  op: Extract<TimelineOp, { op: "apply_recipe" | "add_generate_intent" }>,
  opIndex: number,
): void {
  if (op.op === "apply_recipe") {
    s.recipeAspect = op.recipe.targetAspect;
    markBlocked(
      s,
      "",
      opIndex,
      `apply_recipe "${op.recipe.name}" is preview-only; apply recipes from the Recipes tab.`,
    );
    return;
  }
  const intent = op.intent;
  s.rows.push({
    id: `op-${opIndex}`,
    kind: "generate_intent",
    trackId: intent.targetTrackId,
    clipId: intent.intentId,
    summary: `Generate ${intent.kind} (${tc(intent.startFlicks, s)}, ${tc(intent.durationFlicks, s)})`,
    afterRangeFlicks: [intent.startFlicks, intent.startFlicks + intent.durationFlicks],
    opIndex,
    estimatedCreditsMax: intent.estimatedCreditsMax,
    severity: intent.estimatedCreditsMax > 0 ? "warn" : "info",
  });
}
