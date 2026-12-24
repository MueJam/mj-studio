import {
  AbsoluteFill,
  addFlicks,
  type ComponentDefinition,
  clipId,
  createDeltaBundle,
  type DeltaBundle,
  defineComponent,
  durationFlicks,
  ExecuteMode,
  estimateDefaultIntentCredits,
  FLICKS_PER_SECOND,
  flicks,
  GenerateIntentKind,
  MediaKind,
  nonNegativeFlicks,
  Rect,
  revisionNumber,
  Sequence,
  secondsToFlicks,
  Text,
  TrackKind,
  TransactionActor,
  TransactionBuilder,
  trackId,
  transactionId,
  validateComponentDefinition,
} from "@muejam/sdk";
import type { CreativePlan, CreativeScene } from "./creative-brain";

export const TRACK_MAIN_ID = "track:main";
export const TRACK_OVERLAY_ID = "track:overlay";
export const TRACK_VOICEOVER_ID = "track:audio:vo";
export const TRACK_CAPTION_ID = "track:captions";

export interface CompilePlanOptions {
  readonly bundleId?: string;
  readonly baseRev?: number;
  readonly mode?: ExecuteMode;
}

export interface CompiledCreativePlan {
  readonly bundle: DeltaBundle;
  readonly components: readonly ComponentDefinition[];
  readonly totalDurationFlicks: number;
  readonly sceneCount: number;
}

function addBaseTracks(tx: TransactionBuilder): void {
  tx.addTrack(trackId(TRACK_MAIN_ID), TrackKind.Main, "Main Visuals");
  tx.addTrack(trackId(TRACK_OVERLAY_ID), TrackKind.Overlay, "Overlays");
  tx.addTrack(trackId(TRACK_VOICEOVER_ID), TrackKind.Audio, "Voiceover");
  tx.addTrack(trackId(TRACK_CAPTION_ID), TrackKind.Caption, "Captions");
}

function appendSceneOps(tx: TransactionBuilder, scene: CreativeScene, startFlicks: number): void {
  const dur = durationFlicks(scene.durationFlicks);
  const start = nonNegativeFlicks(startFlicks);
  const primarySlot = scene.assetSlots.find((s) => s.kind === "video" || s.kind === "image");

  if (primarySlot?.resolvedAssetId !== undefined) {
    tx.addClip({
      clipId: clipId(`clip:${scene.sceneId}:visual`),
      trackId: trackId(TRACK_MAIN_ID),
      mediaKind: primarySlot.kind === "image" ? MediaKind.Image : MediaKind.Video,
      startFlicks: start,
      durationFlicks: dur,
      sourceInFlicks: nonNegativeFlicks(0),
      speedMultiplier: 1,
    });
  } else {
    const kind =
      primarySlot?.kind === "image" ? GenerateIntentKind.ImageAsset : GenerateIntentKind.BrollVideo;
    tx.generate({
      kind,
      targetTrackId: trackId(TRACK_MAIN_ID),
      startFlicks: start,
      durationFlicks: dur,
      prompt: scene.visualPrompt,
      estimatedCreditsMax: estimateDefaultIntentCredits(kind, dur),
      metadata: { sceneId: scene.sceneId },
    });
  }

  const narration = scene.narration.trim();
  if (narration.length > 0) {
    tx.generate({
      kind: GenerateIntentKind.VoiceoverTts,
      targetTrackId: trackId(TRACK_VOICEOVER_ID),
      startFlicks: start,
      durationFlicks: dur,
      prompt: narration,
      estimatedCreditsMax: estimateDefaultIntentCredits(GenerateIntentKind.VoiceoverTts, dur),
      metadata: {
        sceneId: scene.sceneId,
        ...(scene.voiceId !== undefined ? { voiceId: scene.voiceId } : {}),
      },
    });
    tx.addClip({
      clipId: clipId(`clip:${scene.sceneId}:caption`),
      trackId: trackId(TRACK_CAPTION_ID),
      mediaKind: MediaKind.Caption,
      startFlicks: start,
      durationFlicks: dur,
      sourceInFlicks: nonNegativeFlicks(0),
      speedMultiplier: 1,
      captionText: narration,
    });
  }
}

function buildSceneComponent(
  plan: CreativePlan,
  scene: CreativeScene,
  fps: number,
): ComponentDefinition {
  const durationInFrames = Math.max(
    1,
    Math.round((scene.durationFlicks / FLICKS_PER_SECOND) * fps),
  );
  const label = scene.overlayText?.trim() || scene.title;
  const component = defineComponent({
    id: `scene_${scene.sceneId.replace(/[^A-Za-z0-9._-]/g, "_")}`,
    name: scene.title,
    widthPx: plan.widthPx,
    heightPx: plan.heightPx,
    fpsNum: plan.fpsNum,
    fpsDen: plan.fpsDen,
    durationInFrames,
    root: AbsoluteFill({
      props: { fill: "#0b0d12" },
      children: [
        Sequence({
          from: 0,
          durationInFrames,
          children: [
            Rect({
              props: {
                x: Math.round(plan.widthPx * 0.06),
                y: Math.round(plan.heightPx * 0.72),
                width: Math.round(plan.widthPx * 0.88),
                height: Math.round(plan.heightPx * 0.16),
                fill: "#111827",
                opacity: 0.82,
                cornerRadius: 16,
              },
            }),
            Text({
              props: {
                text: label,
                x: Math.round(plan.widthPx * 0.1),
                y: Math.round(plan.heightPx * 0.78),
                fill: "#f8fafc",
                fontSizePx: Math.max(20, Math.round(plan.heightPx * 0.042)),
              },
            }),
          ],
        }),
      ],
    }),
  });
  const valid = validateComponentDefinition(component);
  if (!valid.ok) {
    throw new RangeError(
      `Compiled component invalid for scene ${scene.sceneId}: ${valid.errors.join("; ")}`,
    );
  }
  return component;
}

/**
 * Pure deterministic compiler converting a validated `CreativePlan` into an
 * `@muejam/sdk` `DeltaBundle` and validated Component AST descriptors (`0` side effects).
 */
export function compileCreativePlanToDeltaBundle(
  plan: CreativePlan,
  options: CompilePlanOptions = {},
): CompiledCreativePlan {
  const bId = transactionId(options.bundleId ?? `bundle:${plan.planId}`);
  const baseRev = revisionNumber(options.baseRev ?? 0);
  const mode = options.mode ?? ExecuteMode.Propose;

  const tx = new TransactionBuilder({
    txId: transactionId(`tx:${plan.planId}`),
    baseRev,
    provenance: {
      actor: TransactionActor.Agent,
      label: `Creative Brain: ${plan.title}`,
    },
  });

  addBaseTracks(tx);

  const fps = plan.fpsNum / plan.fpsDen;
  let cursorFlicks = secondsToFlicks(0);
  const components: ComponentDefinition[] = [];

  for (const scene of plan.scenes) {
    appendSceneOps(tx, scene, cursorFlicks);
    components.push(buildSceneComponent(plan, scene, fps));
    cursorFlicks = addFlicks(cursorFlicks, flicks(scene.durationFlicks));
  }

  const transaction = tx.build();
  const bundle = createDeltaBundle({
    bundleId: bId,
    baseRev,
    mode,
    transactions: [transaction],
    components,
  });

  return Object.freeze({
    bundle,
    components: Object.freeze(components),
    totalDurationFlicks: cursorFlicks,
    sceneCount: plan.scenes.length,
  });
}
