import { FLICKS_PER_SECOND } from "@muejam/sdk";
import type { ClipLocation } from "../timeline/timeline-queries";
import type { TimelineViewModel } from "../timeline/types";
import type { IStudioPlaybackBridge, StudioBinTab } from "../viewport/types";
import type { EditorSnapshot } from "./editor-store-types";

export interface ImportOutcome {
  readonly changedProject: boolean;
  readonly added: readonly EditorSnapshot["project"]["binItems"][number][];
  readonly failed: readonly EditorSnapshot["imports"][number][];
}

export function summarizeImportOutcome(
  before: EditorSnapshot,
  after: EditorSnapshot,
): ImportOutcome {
  const knownItems = new Set(before.project.binItems.map((item) => item.id));
  const knownTasks = new Set(before.imports.map((task) => task.id));
  return {
    changedProject: after.project.id !== before.project.id,
    added: after.project.binItems.filter((item) => !knownItems.has(item.id)),
    failed: after.imports.filter((task) => !knownTasks.has(task.id) && task.state === "error"),
  };
}

function importDoneMessage(addedCount: number, failedCount: number): string {
  const noun = addedCount === 1 ? "file" : "files";
  const failureNote = failedCount > 0 ? ` ${failedCount} failed.` : "";
  return `Imported ${addedCount} ${noun}${failureNote}`;
}

export interface ImportApplyUi {
  readonly setActiveBinTab: (tab: StudioBinTab) => void;
  readonly setSelectedMediaId: (id: string) => void;
  readonly setSelectedClipId: (id: string | null) => void;
  readonly bridge: IStudioPlaybackBridge;
}

function findTimelineClipBySource(
  timeline: TimelineViewModel,
  sourceId: string,
): ClipLocation | null {
  for (let trackIndex = 0; trackIndex < timeline.tracks.length; trackIndex += 1) {
    const track = timeline.tracks[trackIndex];
    if (track === undefined) continue;
    const item = track.items.find((candidate) => candidate.sourceId === sourceId);
    if (item !== undefined) return { track, trackIndex, item };
  }
  return null;
}

export function applyImportOutcome(
  outcome: ImportOutcome,
  snapshotAfter: EditorSnapshot,
  ui: ImportApplyUi,
): string {
  if (outcome.changedProject) return "Import finished in the original project.";
  const lastAdded = outcome.added.at(-1);
  if (lastAdded === undefined) return outcome.failed.at(-1)?.message ?? "Import failed.";
  ui.setActiveBinTab("media");
  ui.setSelectedMediaId(lastAdded.id);
  const clip = findTimelineClipBySource(snapshotAfter.project.timeline, lastAdded.id);
  if (clip !== null) {
    ui.setSelectedClipId(clip.item.id);
    ui.bridge.setDuration?.(
      Math.max(FLICKS_PER_SECOND, snapshotAfter.project.timeline.durationFlicks),
    );
    ui.bridge.seekToFlicks(clip.item.startFlicks);
  }
  return importDoneMessage(outcome.added.length, outcome.failed.length);
}
