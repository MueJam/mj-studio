import {
  estimateDefaultIntentCredits,
  type GenerateIntent,
  GenerateIntentKind,
  generateIntentId,
  nonNegativeFlicks,
  secondsToFlicks,
  trackId,
  validateGenerateIntent,
} from "@muejam/sdk";
import { z } from "zod";
import { AspectRatioSchema, sceneSecondsToFlicks } from "./creative-brain";

const SafeIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);

export const AnalyzeAssetRequestSchema = z
  .object({
    assetId: SafeIdSchema,
    mediaKind: z.enum(["video", "image", "audio"]),
    goal: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export type AnalyzeAssetRequest = z.infer<typeof AnalyzeAssetRequestSchema>;

export interface AssetAnalysisResult {
  readonly assetId: string;
  readonly summary: string;
  readonly tags: readonly string[];
  readonly mood: string;
  readonly suggestedUse: string;
}

export const AnalyzeReferenceVideoRequestSchema = z
  .object({
    assetId: SafeIdSchema.optional(),
    referenceNotes: z.string().trim().min(1).max(2_000).optional(),
    targetAspectRatio: AspectRatioSchema.default("16:9"),
  })
  .strict()
  .refine((v) => v.assetId !== undefined || v.referenceNotes !== undefined, {
    message: "Either assetId or referenceNotes is required.",
  });

export type AnalyzeReferenceVideoRequest = z.infer<typeof AnalyzeReferenceVideoRequestSchema>;

export interface ReferenceVideoAnalysisResult {
  readonly pacingStyle: string;
  readonly averageShotSec: number;
  readonly hookPattern: string;
  readonly suggestedSceneCount: number;
  readonly notes: string;
}

export const SceneImageIntentRequestSchema = z
  .object({
    sceneId: SafeIdSchema,
    prompt: z.string().trim().min(1).max(1_000),
    aspectRatio: AspectRatioSchema.default("16:9"),
    durationSec: z.number().finite().positive().max(600).default(5),
    startSec: z.number().finite().min(0).default(0),
    targetTrackId: SafeIdSchema.default("track:main"),
  })
  .strict();

export type SceneImageIntentRequest = z.infer<typeof SceneImageIntentRequestSchema>;

export const VoiceoverIntentRequestSchema = z
  .object({
    sceneId: SafeIdSchema,
    voiceId: SafeIdSchema,
    text: z.string().trim().min(1).max(2_000),
    durationSec: z.number().finite().positive().max(600).default(5),
    startSec: z.number().finite().min(0).default(0),
    targetTrackId: SafeIdSchema.default("track:audio:vo"),
  })
  .strict();

export type VoiceoverIntentRequest = z.infer<typeof VoiceoverIntentRequestSchema>;

/** Narrow dependency-inverted port for Scene Director analysis operations. */
export interface ISceneDirectorAnalyzer {
  analyzeAsset(ownerId: string, req: AnalyzeAssetRequest): Promise<AssetAnalysisResult>;
  analyzeReferenceVideo(
    ownerId: string,
    req: AnalyzeReferenceVideoRequest,
  ): Promise<ReferenceVideoAnalysisResult>;
}

/** Build a pure validated `GenerateIntent` for a scene image generation request. */
export function buildSceneImageIntent(input: SceneImageIntentRequest): GenerateIntent {
  const duration = sceneSecondsToFlicks(input.durationSec);
  const start = nonNegativeFlicks(Math.max(0, secondsToFlicks(input.startSec)));
  const intent: GenerateIntent = {
    intentId: generateIntentId(`gen:img:${input.sceneId}`),
    kind: GenerateIntentKind.ImageAsset,
    targetTrackId: trackId(input.targetTrackId),
    startFlicks: start,
    durationFlicks: duration,
    prompt: input.prompt,
    estimatedCreditsMax: estimateDefaultIntentCredits(GenerateIntentKind.ImageAsset, duration),
    metadata: { aspectRatio: input.aspectRatio, sceneId: input.sceneId },
  };
  const check = validateGenerateIntent(intent);
  if (!check.ok) {
    throw new RangeError(`Invalid scene image intent: ${check.errors.join("; ")}`);
  }
  return intent;
}

/** Build a pure validated `GenerateIntent` for a scene voiceover TTS request. */
export function buildVoiceoverIntent(input: VoiceoverIntentRequest): GenerateIntent {
  const duration = sceneSecondsToFlicks(input.durationSec);
  const start = nonNegativeFlicks(Math.max(0, secondsToFlicks(input.startSec)));
  const intent: GenerateIntent = {
    intentId: generateIntentId(`gen:vo:${input.sceneId}`),
    kind: GenerateIntentKind.VoiceoverTts,
    targetTrackId: trackId(input.targetTrackId),
    startFlicks: start,
    durationFlicks: duration,
    prompt: input.text,
    estimatedCreditsMax: estimateDefaultIntentCredits(GenerateIntentKind.VoiceoverTts, duration),
    metadata: { voiceId: input.voiceId, sceneId: input.sceneId },
  };
  const check = validateGenerateIntent(intent);
  if (!check.ok) {
    throw new RangeError(`Invalid voiceover intent: ${check.errors.join("; ")}`);
  }
  return intent;
}
