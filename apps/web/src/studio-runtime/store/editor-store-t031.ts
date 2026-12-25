import {
  type BrandKit,
  clipId,
  type EditingRecipe,
  type TransactionBuilder,
  trackId,
  validateBrandKit,
  validateEditingRecipe,
} from "@muejam/sdk";
import { buildBrandKitCaptionUpdates } from "../extensions/brand-kits/brand-kit-apply";
import { applyRecipeToProject } from "../extensions/recipes/recipe-apply";
import type { ReplaceTrackUpdate } from "../timeline/kernel-types";
import type { TimelineItemView, TimelineTrackView } from "../timeline/types";
import { StudioEditorStoreTimeline } from "./editor-store-timeline";

function configureBatchEnvelope(
  builder: TransactionBuilder,
  updates: readonly ReplaceTrackUpdate[],
  tracks: readonly TimelineTrackView[],
): void {
  const first = updates[0];
  if (first === undefined) return;
  const firstClip = first.items.find((item) => item.kind === "clip");
  if (firstClip !== undefined && firstClip.mediaKind === "caption") {
    builder.setCaptionText(clipId(firstClip.id), firstClip.captionText ?? "");
    return;
  }
  const track = tracks.find((candidate) => candidate.trackId === first.trackId);
  builder.setTrackState(trackId(first.trackId), {
    muted: track?.muted ?? false,
    locked: track?.locked ?? false,
    hidden: track?.hidden ?? false,
  });
}

export class StudioEditorStoreT031 extends StudioEditorStoreTimeline {
  public applyRoughCutBatchAction(
    updates: readonly ReplaceTrackUpdate[],
    hints: Readonly<Record<string, Partial<TimelineItemView>>>,
    label = "transcript_rough_cut",
  ): Promise<boolean> {
    if (updates.length === 0) return Promise.resolve(false);
    const tracks = this.snapshot.project.timeline.tracks;
    return this.executeKernelEdit({
      label,
      configure: (builder) => configureBatchEnvelope(builder, updates, tracks),
      mutate: (port) => port.replaceTracksBatch(updates, this.snapshot.project.binItems),
      hints,
    });
  }

  public async applyRecipeAction(recipe: EditingRecipe): Promise<boolean> {
    const valid = validateEditingRecipe(recipe);
    if (!valid.ok) return false;
    const plan = applyRecipeToProject(this.snapshot.project.timeline, recipe);
    if (!plan.ok) return false;
    await this.setAudioDuckingAction(plan.duckingPatch);
    if (plan.updates.length === 0) return true;
    return this.applyRoughCutBatchAction(plan.updates, {}, "apply_recipe");
  }

  public applyBrandKitAction(kit: BrandKit): Promise<boolean> {
    if (!validateBrandKit(kit).ok) return Promise.resolve(false);
    const updates = buildBrandKitCaptionUpdates(this.snapshot.project.timeline, kit);
    if (updates.length === 0) return Promise.resolve(true);
    return this.applyRoughCutBatchAction(updates, {}, "apply_brand_kit");
  }
}
