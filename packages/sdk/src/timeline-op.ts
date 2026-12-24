import type { ClipId, DurationFlicks, NonNegativeFlicks, TrackId } from "./flicks";
import type {
  ClipSpec,
  ContentAnchor,
  EditingRecipe,
  GapSpec,
  GenerateIntent,
  OrphanAnchorPolicy,
  SpatialTransform,
  TrackKind,
} from "./timeline";

/** Discriminated union of all 18 deterministic timeline mutation operations. */
export type TimelineOp =
  | {
      readonly op: "add_track";
      readonly trackId: TrackId;
      readonly kind: TrackKind;
      readonly name: string;
    }
  | {
      readonly op: "set_track_state";
      readonly trackId: TrackId;
      readonly muted?: boolean;
      readonly locked?: boolean;
      readonly hidden?: boolean;
    }
  | { readonly op: "add_clip"; readonly clip: ClipSpec }
  | {
      readonly op: "remove_clip";
      readonly clipId: ClipId;
      readonly orphanPolicy?: OrphanAnchorPolicy;
    }
  | {
      readonly op: "move_clip";
      readonly clipId: ClipId;
      readonly targetTrackId: TrackId;
      readonly startFlicks: NonNegativeFlicks;
    }
  | {
      readonly op: "trim_clip";
      readonly clipId: ClipId;
      readonly startFlicks: NonNegativeFlicks;
      readonly durationFlicks: DurationFlicks;
      readonly sourceInFlicks: NonNegativeFlicks;
      readonly orphanPolicy?: OrphanAnchorPolicy;
    }
  | {
      readonly op: "split_clip";
      readonly clipId: ClipId;
      readonly splitAtFlicks: NonNegativeFlicks;
      readonly rightClipId: ClipId;
    }
  | {
      readonly op: "ripple_delete";
      readonly clipId: ClipId;
      readonly orphanPolicy?: OrphanAnchorPolicy;
    }
  | { readonly op: "remove_track"; readonly trackId: TrackId }
  | {
      readonly op: "duplicate_clip";
      readonly clipId: ClipId;
      readonly newClipId: ClipId;
      readonly targetTrackId: TrackId;
      readonly startFlicks: NonNegativeFlicks;
    }
  | { readonly op: "insert_gap"; readonly gap: GapSpec }
  | {
      readonly op: "set_transform";
      readonly clipId: ClipId;
      readonly transform: SpatialTransform;
    }
  | { readonly op: "set_speed"; readonly clipId: ClipId; readonly speedMultiplier: number }
  | { readonly op: "set_anchor"; readonly clipId: ClipId; readonly anchor?: ContentAnchor }
  | { readonly op: "set_caption_text"; readonly clipId: ClipId; readonly text: string }
  | { readonly op: "set_gain"; readonly clipId: ClipId; readonly gainLinear: number }
  | { readonly op: "apply_recipe"; readonly recipe: EditingRecipe }
  | { readonly op: "add_generate_intent"; readonly intent: GenerateIntent };
