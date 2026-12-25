import type { TimelineOp } from "@muejam/sdk";
import type { ProjectionState } from "./diff-op-core";
import {
  projectAddClipOrGap,
  projectAddTrack,
  projectDuplicateClip,
  projectIntentOrRecipe,
  projectMoveClip,
  projectPropertyOp,
  projectRemoveClip,
  projectRemoveOrUpdateTrack,
  projectSplitClip,
  projectTrimClip,
} from "./diff-op-edit";

export { createProjectionState, type ProjectionState } from "./diff-op-core";

export function projectTimelineOp(s: ProjectionState, op: TimelineOp, opIndex: number): void {
  switch (op.op) {
    case "add_track":
      projectAddTrack(s, op, opIndex);
      return;
    case "remove_track":
    case "set_track_state":
      projectRemoveOrUpdateTrack(s, op, opIndex);
      return;
    case "add_clip":
    case "insert_gap":
      projectAddClipOrGap(s, op, opIndex);
      return;
    case "remove_clip":
    case "ripple_delete":
      projectRemoveClip(s, op, opIndex);
      return;
    case "move_clip":
      projectMoveClip(s, op, opIndex);
      return;
    case "trim_clip":
      projectTrimClip(s, op, opIndex);
      return;
    case "duplicate_clip":
      projectDuplicateClip(s, op, opIndex);
      return;
    case "split_clip":
      projectSplitClip(s, op, opIndex);
      return;
    case "set_transform":
    case "set_speed":
    case "set_anchor":
    case "set_caption_text":
    case "set_gain":
      projectPropertyOp(s, op, opIndex);
      return;
    case "apply_recipe":
    case "add_generate_intent":
      projectIntentOrRecipe(s, op, opIndex);
  }
}
