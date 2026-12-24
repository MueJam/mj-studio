import type { IAudioClockReader } from "@muejam/media-engine/audio-worklet";
import { findClipLocation, frameDurationFlicks } from "../timeline/timeline-queries";
import type { TimelineKeyboardCommand } from "../timeline/timeline-shortcuts";
import type { StudioEditorStore } from "./editor-store";
import { canExtractAudioFromClip } from "./extract-audio-plan";

export interface TimelineControllerDeps {
  readonly store: StudioEditorStore;
  readonly clockReader: IAudioClockReader;
  readonly selectedClipId: string | null;
  readonly onSelectClip: (clipId: string | null) => void;
  readonly onSeekFlicks: (flicks: number) => void;
  readonly onAnnounce: (message: string) => void;
  readonly snapEnabled: boolean;
  readonly setSnapEnabled: (next: boolean) => void;
}

export interface TimelineController {
  readonly handleKeyboard: (command: TimelineKeyboardCommand) => void;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly split: () => void;
  readonly remove: () => void;
  readonly lift: () => void;
  readonly duplicate: () => void;
  readonly copy: () => void;
  readonly cut: () => void;
  readonly paste: () => void;
  readonly extractAudio: () => void;
  readonly addBookmark: () => void;
  readonly removeBookmark: (bookmarkId: string) => void;
  readonly toggleSnap: () => void;
  readonly addTrack: (kind: "overlay" | "audio" | "caption") => void;
  readonly toggleMute: (trackId: string) => void;
  readonly toggleLock: (trackId: string) => void;
  readonly toggleHidden: (trackId: string) => void;
  readonly removeTrack: (trackId: string) => void;
  readonly moveClip: (clipId: string, trackId: string, startFlicks: number) => void;
  readonly trimClip: (
    clipId: string,
    edge: "left" | "right",
    startFlicks: number,
    durationFlicks: number,
    sourceInFlicks: number,
  ) => void;
}

function currentModel(deps: TimelineControllerDeps) {
  return deps.store.getSnapshot().project.timeline;
}

export function createTimelineController(deps: TimelineControllerDeps): TimelineController {
  const announce = deps.onAnnounce;
  const selected = deps.selectedClipId;

  const stepPlayhead = (deltaFrames: number): void => {
    const model = currentModel(deps);
    const step = frameDurationFlicks(model);
    const target = Math.min(
      Math.max(0, deps.clockReader.getPlayheadFlicks() + deltaFrames * step),
      model.durationFlicks,
    );
    deps.onSeekFlicks(target);
  };

  const undo = (): void => {
    void deps.store
      .undoAction()
      .then((ok) => announce(ok ? "Undid last edit." : "Nothing to undo."));
  };
  const redo = (): void => {
    void deps.store
      .redoAction()
      .then((ok) => announce(ok ? "Redid last edit." : "Nothing to redo."));
  };
  const split = (): void => {
    if (selected === null) {
      announce("Select a clip to split.");
      return;
    }
    const model = currentModel(deps);
    const location = findClipLocation(model, selected);
    const playhead = deps.clockReader.getPlayheadFlicks();
    if (
      location === null ||
      location.item.kind !== "clip" ||
      playhead <= location.item.startFlicks ||
      playhead >= location.item.startFlicks + location.item.durationFlicks
    ) {
      announce("Move the playhead inside the selected clip to split.");
      return;
    }
    void deps.store.splitClipAction(selected, playhead).then((rightId) => {
      if (rightId !== null) {
        deps.onSelectClip(rightId);
        announce("Split clip.");
      } else {
        announce("Could not split clip.");
      }
    });
  };
  const remove = (): void => {
    runDelete(deps, false);
  };
  const lift = (): void => {
    runDelete(deps, true);
  };
  const copy = (): void => {
    if (selected === null) return;
    announce(deps.store.copyClipAction(selected) ? "Copied clip." : "Could not copy clip.");
  };
  const cut = (): void => {
    if (selected === null) return;
    void deps.store.cutClipAction(selected).then((ok) => {
      if (ok) deps.onSelectClip(null);
      announce(ok ? "Cut clip." : "Could not cut clip.");
    });
  };
  const paste = (): void => {
    const atFlicks = deps.clockReader.getPlayheadFlicks();
    void deps.store.pasteClipboardAction(atFlicks).then((ok) => {
      announce(ok ? "Pasted clip." : "Clipboard is empty or paste failed.");
    });
  };
  const duplicate = (): void => {
    if (selected === null) return;
    void deps.store.duplicateClipAction(selected).then((newId) => {
      if (newId !== null) deps.onSelectClip(newId);
      announce(newId !== null ? "Duplicated clip." : "Could not duplicate clip.");
    });
  };
  const addBookmark = (): void => {
    const flicks = deps.clockReader.getPlayheadFlicks();
    void deps.store.addBookmarkAction(flicks).then((id) => {
      announce(id !== null ? "Bookmark added." : "Could not add bookmark.");
    });
  };
  const removeBookmark = (bookmarkId: string): void => {
    void deps.store.removeBookmarkAction(bookmarkId).then((ok) => {
      announce(ok ? "Bookmark deleted." : "Could not delete bookmark.");
    });
  };
  const toggleSnap = (): void => {
    deps.setSnapEnabled(!deps.snapEnabled);
    announce(deps.snapEnabled ? "Snapping off." : "Snapping on.");
  };

  const handleKeyboard = (command: TimelineKeyboardCommand): void => {
    const actions: Record<TimelineKeyboardCommand["kind"], () => void> = {
      "playhead-step": () => {
        if (command.kind === "playhead-step") stepPlayhead(command.deltaFrames);
      },
      "seek-boundary": () => {
        if (command.kind === "seek-boundary") {
          deps.onSeekFlicks(command.edge === "start" ? 0 : currentModel(deps).durationFlicks);
        }
      },
      nudge: () => {
        if (command.kind === "nudge") nudgeSelected(deps, command.deltaFrames);
      },
      delete: () => {
        if (command.kind === "delete") command.lift ? lift() : remove();
      },
      split,
      duplicate,
      copy,
      cut,
      paste,
      undo,
      redo,
      bookmark: addBookmark,
      snap: toggleSnap,
      escape: () => announce("Edit cancelled."),
    };
    actions[command.kind]();
  };

  return {
    handleKeyboard,
    undo,
    redo,
    split,
    remove,
    lift,
    duplicate,
    copy,
    cut,
    paste,
    extractAudio: () => {
      if (selected === null || !canExtractAudioFromClip(currentModel(deps), selected)) {
        announce("Select a video clip with embedded audio to extract.");
        return;
      }
      void deps.store.extractAudioFromClipAction(selected).then((extractedId) => {
        if (extractedId !== null) {
          deps.onSelectClip(extractedId);
          announce("Extracted audio to audio track.");
        } else {
          announce("Could not extract audio from this clip.");
        }
      });
    },
    addBookmark,
    removeBookmark,
    toggleSnap,
    addTrack: (kind) => {
      void deps.store
        .addTrackAction(kind)
        .then((id) => announce(id !== null ? `Added ${kind} track.` : "Could not add track."));
    },
    toggleMute: (trackId) => {
      void deps.store
        .toggleTrackMutedAction(trackId)
        .then((ok) => announce(ok ? "Track muted toggled." : "Could not update track."));
    },
    toggleLock: (trackId) => {
      void deps.store
        .toggleTrackLockedAction(trackId)
        .then((ok) => announce(ok ? "Track lock toggled." : "Could not update track."));
    },
    toggleHidden: (trackId) => {
      void deps.store
        .toggleTrackHiddenAction(trackId)
        .then((ok) => announce(ok ? "Track visibility toggled." : "Could not update track."));
    },
    removeTrack: (trackId) => {
      void deps.store
        .removeTrackAction(trackId)
        .then((ok) => announce(ok ? "Track removed." : "Could not remove track."));
    },
    moveClip: (clipId, trackId, startFlicks) => {
      void deps.store.moveClipAction(clipId, trackId, startFlicks).then((ok) => {
        if (ok) announce("Moved clip.");
      });
    },
    trimClip: (clipId, _edge, startFlicks, durationFlicks, sourceInFlicks) => {
      void deps.store
        .trimClipAction(clipId, startFlicks, durationFlicks, sourceInFlicks)
        .then((ok) => {
          if (ok) announce("Trimmed clip.");
        });
    },
  };
}

function runDelete(deps: TimelineControllerDeps, liftToGap: boolean): void {
  const clipId = deps.selectedClipId;
  if (clipId === null) {
    deps.onAnnounce("Select a clip to delete.");
    return;
  }
  const location = findClipLocation(currentModel(deps), clipId);
  const preservesGap = liftToGap || location?.track.kind === "main";
  const action = preservesGap
    ? deps.store.liftDeleteClipAction(clipId)
    : deps.store.rippleDeleteClipAction(clipId);
  void action.then((ok) => {
    if (ok) deps.onSelectClip(null);
    deps.onAnnounce(
      ok ? (liftToGap ? "Lifted clip to gap." : "Deleted clip.") : "Could not delete clip.",
    );
  });
}

function nudgeSelected(deps: TimelineControllerDeps, deltaFrames: number): void {
  const clipId = deps.selectedClipId;
  if (clipId === null) {
    deps.onAnnounce("Select a clip to nudge.");
    return;
  }
  const model = currentModel(deps);
  const deltaFlicks = deltaFrames * frameDurationFlicks(model);
  void deps.store.nudgeClipAction(clipId, deltaFlicks).then((ok) => {
    if (ok) deps.onAnnounce(deltaFrames < 0 ? "Nudged clip left." : "Nudged clip right.");
  });
}

export function toolbarActionsFromController(
  controller: TimelineController,
): import("./studio-timeline-toolbar").TimelineToolbarActions {
  return {
    onUndo: controller.undo,
    onRedo: controller.redo,
    onSplit: controller.split,
    onDelete: controller.remove,
    onLift: controller.lift,
    onDuplicate: controller.duplicate,
    onCopy: controller.copy,
    onCut: controller.cut,
    onPaste: controller.paste,
    onExtractAudio: controller.extractAudio,
    onAddBookmark: controller.addBookmark,
    onToggleSnap: controller.toggleSnap,
    onAddTrack: controller.addTrack,
  };
}
