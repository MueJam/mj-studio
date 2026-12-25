import { decodeTimelineSnapshotCbor, encodeTimelineSnapshotCbor } from "../cbor-snapshot";
import { TimelineKernelError } from "../kernel-types";
import type { TimelineViewModel } from "../types";
import { cloneItem, type DraftItem, type DraftModel, type DraftTrack } from "./draft-types";

const MAX_HISTORY = 200;

export interface KernelState {
  model: DraftModel;
  history: DraftModel[];
  redoStack: DraftModel[];
  rev: number;
  disposed: boolean;
}

export function createKernelState(): KernelState {
  return {
    model: {
      durationFlicks: 0,
      fpsNum: 30,
      fpsDen: 1,
      widthPx: 1920,
      heightPx: 1080,
      colorSpace: "rec709",
      audioSampleRateHz: 48_000,
      tracks: [],
    },
    history: [],
    redoStack: [],
    rev: 0,
    disposed: false,
  };
}

export function cloneModel(model: DraftModel): DraftModel {
  return JSON.parse(JSON.stringify(model)) as DraftModel;
}

function hashHex(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = bytes[index] ?? 0;
    h1 = Math.imul(h1 ^ byte, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (byte + index), 0x85ebca6b) >>> 0;
  }
  let out = "";
  for (let index = 0; index < 8; index += 1) {
    h1 = Math.imul(h1 ^ (h2 >>> (index % 13)), 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (h1 >>> (index % 7)), 0x85ebca6b) >>> 0;
    out += h1.toString(16).padStart(8, "0");
    out += h2.toString(16).padStart(8, "0");
  }
  return out.slice(0, 64);
}

export function endOfTrack(track: DraftTrack): number {
  return track.items.reduce(
    (end, item) => Math.max(end, item.startFlicks + item.durationFlicks),
    0,
  );
}

export function normalizeModel(model: DraftModel): DraftModel {
  let durationFlicks = 0;
  for (const track of model.tracks) durationFlicks = Math.max(durationFlicks, endOfTrack(track));
  model.durationFlicks = durationFlicks;
  return model;
}

export function findTrack(model: DraftModel, trackId: string): DraftTrack | undefined {
  return model.tracks.find((track) => track.trackId === trackId);
}

export function requireTrack(model: DraftModel, trackId: string): DraftTrack {
  const track = findTrack(model, trackId);
  if (track === undefined) throw new TimelineKernelError("track id not found in timeline");
  return track;
}

export function findClipLocation(
  model: DraftModel,
  clipId: string,
): { readonly track: DraftTrack; readonly index: number; readonly item: DraftItem } {
  for (const track of model.tracks) {
    const index = track.items.findIndex((item) => item.id === clipId);
    if (index >= 0) {
      const item = track.items[index];
      if (item !== undefined) return { track, index, item };
    }
  }
  throw new TimelineKernelError("clip or gap id not found on track");
}

export function requireUnlocked(track: DraftTrack): void {
  if (track.locked === true) throw new TimelineKernelError("cannot mutate a locked track");
}

function assertClipFitsTrack(track: DraftTrack, item: DraftItem): void {
  if (item.mediaKind === "audio" && track.kind !== "audio") {
    throw new TimelineKernelError("audio clip requires an audio track");
  }
  if (item.mediaKind === "caption" && track.kind !== "caption") {
    throw new TimelineKernelError("caption clip requires a caption track");
  }
}

function assertTrackAcceptsKind(track: DraftTrack, item: DraftItem): void {
  const allowed =
    track.kind === "audio"
      ? item.mediaKind === "audio" || item.mediaKind === "generator"
      : track.kind === "caption"
        ? item.mediaKind === "caption" || item.mediaKind === "generator"
        : true;
  if (!allowed) throw new TimelineKernelError("track kind does not accept clip payload");
}

export function assertTrackCompatibility(track: DraftTrack, item: DraftItem): void {
  if (item.kind === "gap" && track.kind !== "main") {
    throw new TimelineKernelError("explicit gap items are not allowed on this track");
  }
  assertClipFitsTrack(track, item);
  assertTrackAcceptsKind(track, item);
  if (track.kind === "main" && item.anchor !== undefined) {
    throw new TimelineKernelError("main track clips cannot carry a content anchor");
  }
}

export function ensureUniqueItemId(model: DraftModel, id: string): void {
  for (const track of model.tracks) {
    if (track.items.some((item) => item.id === id)) {
      throw new TimelineKernelError("duplicate clip or gap id across timeline");
    }
  }
}

export function repackMain(track: DraftTrack): DraftTrack {
  let cursor = 0;
  track.items = track.items.map((item) => {
    const next = { ...item, startFlicks: cursor };
    cursor += item.durationFlicks;
    return next;
  });
  return track;
}

export function shiftedPayload(item: DraftItem, sourceInFlicks: number): DraftItem {
  if (item.mediaKind !== "video" && item.mediaKind !== "audio") return item;
  item.sourceInFlicks = sourceInFlicks;
  return item;
}

export function findClipById(model: DraftModel, clipId: string): DraftItem | undefined {
  for (const track of model.tracks) {
    const found = track.items.find((item) => item.id === clipId && item.kind === "clip");
    if (found !== undefined) return found;
  }
  return undefined;
}

export function trimAnchor(item: DraftItem): void {
  delete (item as { anchor?: unknown }).anchor;
}

export function splitPointPayload(
  item: DraftItem,
  deltaFlicks: number,
): { readonly left: DraftItem; readonly right: DraftItem } {
  const right = cloneItem(item);
  const speed = item.speedMultiplier ?? 1;
  if (item.mediaKind === "video" || item.mediaKind === "audio") {
    const sourceIn = Math.max(0, Math.round((item.sourceInFlicks ?? 0) + deltaFlicks * speed));
    shiftedPayload(right, sourceIn);
  }
  return { left: item, right };
}

export function insertDraftItem(draft: DraftModel, trackId: string, item: DraftItem): void {
  const track = requireTrack(draft, trackId);
  requireUnlocked(track);
  assertTrackCompatibility(track, item);
  ensureUniqueItemId(draft, item.id);
  if (track.kind === "main" && item.startFlicks !== endOfTrack(track)) {
    throw new TimelineKernelError("main track items must be contiguous from 0");
  }
  track.items.push(cloneItem(item));
}

function isOrphanedAnchor(item: DraftItem, parent: DraftItem | undefined): boolean {
  if (item.anchor === undefined) return false;
  const parentIn = parent?.sourceInFlicks ?? 0;
  const parentSpeed = parent?.speedMultiplier ?? 1;
  const parentOut = parentIn + Math.round((parent?.durationFlicks ?? 0) * parentSpeed);
  const sourcePts = item.anchor.sourcePtsFlicks;
  return (
    parent === undefined ||
    item.anchor.clipId === item.id ||
    sourcePts < parentIn ||
    sourcePts > parentOut
  );
}

function resolveAnchoredItem(
  current: DraftModel,
  item: DraftItem,
  policy: number,
): { readonly item: DraftItem | null; readonly changed: boolean } {
  if (item.kind === "gap" || item.anchor === undefined) return { item, changed: false };
  const parent = findClipById(current, item.anchor.clipId);
  if (isOrphanedAnchor(item, parent)) {
    if (policy === 1) return { item: null, changed: true };
    const detached = { ...item };
    trimAnchor(detached);
    return { item: detached, changed: true };
  }
  const parentIn = parent?.sourceInFlicks ?? 0;
  const parentSpeed = parent?.speedMultiplier ?? 1;
  const parentStart = parent?.startFlicks ?? 0;
  const sourcePts = item.anchor.sourcePtsFlicks;
  const targetStart = parentStart + Math.round((sourcePts - parentIn) / parentSpeed);
  if (targetStart === item.startFlicks) return { item, changed: false };
  return { item: { ...item, startFlicks: targetStart }, changed: true };
}

function sortTrackItems(items: DraftItem[]): void {
  items.sort((a, b) =>
    a.startFlicks !== b.startFlicks ? a.startFlicks - b.startFlicks : a.id.localeCompare(b.id),
  );
}

function reconcileTrack(current: DraftModel, track: DraftTrack, policy: number): boolean {
  let trackChanged = false;
  const nextItems: DraftItem[] = [];
  for (const item of track.items) {
    const resolved = resolveAnchoredItem(current, item, policy);
    if (resolved.changed) trackChanged = true;
    if (resolved.item !== null) nextItems.push(resolved.item);
  }
  if (!trackChanged) return false;
  sortTrackItems(nextItems);
  track.items = nextItems;
  return true;
}

function reconcilePass(
  current: DraftModel,
  policy: number,
): { readonly model: DraftModel; readonly changed: boolean } {
  let changed = false;
  for (const track of current.tracks) {
    if (track.kind === "main") continue;
    if (reconcileTrack(current, track, policy)) changed = true;
  }
  return { model: normalizeModel(current), changed };
}

export function detachOrphanAnchors(model: DraftModel, policy: number): DraftModel {
  let current = model;
  for (let pass = 0; pass < 6; pass += 1) {
    const result = reconcilePass(current, policy);
    current = result.model;
    if (!result.changed) break;
  }
  return current;
}

export function assertAlive(state: KernelState): void {
  if (state.disposed) throw new TimelineKernelError("Kernel port is disposed.");
}

export function mutateState(
  state: KernelState,
  label: string,
  updater: (draft: DraftModel) => void,
  policyCode?: number,
): void {
  void label;
  assertAlive(state);
  const draft = cloneModel(state.model);
  updater(draft);
  let candidate = normalizeModel(draft);
  if (policyCode !== undefined) candidate = detachOrphanAnchors(candidate, policyCode);
  if (JSON.stringify(candidate) === JSON.stringify(state.model)) return;
  state.history.push(cloneModel(state.model));
  if (state.history.length > MAX_HISTORY) state.history.shift();
  state.redoStack = [];
  state.model = candidate;
  state.rev += 1;
}

export function loadSnapshotState(state: KernelState, bytes: Uint8Array): void {
  assertAlive(state);
  const decoded = decodeTimelineSnapshotCbor(bytes) as unknown as DraftModel;
  state.model = cloneModel(decoded);
  state.history = [];
  state.redoStack = [];
  state.rev = 0;
}

export function canonicalStateCbor(state: KernelState): Uint8Array {
  assertAlive(state);
  return encodeTimelineSnapshotCbor(state.model as unknown as TimelineViewModel);
}

export function stateDocHashHex(state: KernelState): string {
  return hashHex(canonicalStateCbor(state));
}
