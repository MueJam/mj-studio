import {
  addFlicks,
  type DurationFlicks,
  durationFlicks,
  FLICKS_PER_SECOND,
  flicks,
  secondsToFlicks,
} from "@muejam/sdk";
import { z } from "zod";
import { StreamingSha256 } from "../asr/sha256";

export const MAX_CREATIVE_SCENES = 32;
export const MAX_ASSET_SLOTS_PER_SCENE = 8;
export const MAX_CREATIVE_PLAN_PROMPT_CHARS = 4_000;
export const MAX_SCENE_DURATION_SEC = 600;

export const AspectRatioSchema = z.enum(["16:9", "9:16", "1:1", "4:5"]);
export type CreativeAspectRatio = z.infer<typeof AspectRatioSchema>;

export const AssetSlotKindSchema = z.enum(["video", "image", "audio", "voiceover", "music", "sfx"]);
export type AssetSlotKind = z.infer<typeof AssetSlotKindSchema>;

export const AssetSlotSourceSchema = z.enum(["owned", "stock", "generate"]);
export type AssetSlotSource = z.infer<typeof AssetSlotSourceSchema>;

const SafeIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);

/** Returns true only for public `https:` URLs, blocking SSRF loopback/private/link-local hosts. */
export function isSafeHttpsAssetUrl(raw: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" || parsed.username !== "" || parsed.password !== "") {
    return false;
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
    return false;
  }
  if (isPrivateOrLocalIp(host)) {
    return false;
  }
  return host.length > 0;
}

function isPrivateOrLocalIp(host: string): boolean {
  if (host === "::" || host === "::1" || host.startsWith("fe80:") || host.startsWith("::ffff:")) {
    return true;
  }
  if (/^f[cd][0-9a-f]{2}:/.test(host)) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!ipv4) return false;
  const a = Number(ipv4[1]);
  const b = Number(ipv4[2]);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

export const CreativeAssetSlotSchema = z
  .object({
    slotId: SafeIdSchema,
    kind: AssetSlotKindSchema,
    query: z.string().trim().min(1).max(300),
    aspectRatio: AspectRatioSchema.optional(),
    durationSec: z.number().finite().positive().max(MAX_SCENE_DURATION_SEC).optional(),
    resolvedAssetId: SafeIdSchema.optional(),
    resolvedUrl: z
      .string()
      .url()
      .max(2_048)
      .refine(isSafeHttpsAssetUrl, { message: "resolvedUrl must be a public HTTPS URL." })
      .optional(),
    source: AssetSlotSourceSchema.optional(),
  })
  .strict();

export type CreativeAssetSlot = z.infer<typeof CreativeAssetSlotSchema>;

export const CreativeSceneSchema = z
  .object({
    sceneId: SafeIdSchema,
    title: z.string().trim().min(1).max(160),
    narration: z.string().max(2_000).default(""),
    visualPrompt: z.string().trim().min(1).max(1_000),
    durationSec: z.number().finite().positive().max(MAX_SCENE_DURATION_SEC),
    durationFlicks: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    assetSlots: z.array(CreativeAssetSlotSchema).max(MAX_ASSET_SLOTS_PER_SCENE).default([]),
    voiceId: SafeIdSchema.optional(),
    overlayText: z.string().max(240).optional(),
  })
  .strict();

export type CreativeScene = z.infer<typeof CreativeSceneSchema>;

export const CreativePlanSchema = z
  .object({
    planId: SafeIdSchema,
    title: z.string().trim().min(1).max(160),
    summary: z.string().trim().min(1).max(1_000),
    aspectRatio: AspectRatioSchema,
    widthPx: z.number().int().min(16).max(8_192),
    heightPx: z.number().int().min(16).max(8_192),
    fpsNum: z.number().int().min(1).max(240_000).default(30),
    fpsDen: z.number().int().min(1).max(10_000).default(1),
    totalDurationFlicks: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    scenes: z.array(CreativeSceneSchema).min(1).max(MAX_CREATIVE_SCENES),
  })
  .strict();

export type CreativePlan = z.infer<typeof CreativePlanSchema>;

export const CreativePlanRequestSchema = z
  .object({
    prompt: z.string().trim().min(1).max(MAX_CREATIVE_PLAN_PROMPT_CHARS),
    projectId: z.string().uuid().optional(),
    idempotencyKey: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/)
      .optional(),
    aspectRatio: AspectRatioSchema.default("16:9"),
    targetDurationSec: z.number().finite().positive().max(1_800).optional(),
    maxScenes: z.number().int().min(1).max(MAX_CREATIVE_SCENES).default(6),
    voiceId: SafeIdSchema.optional(),
    isExplicitRegeneration: z.boolean().default(false),
  })
  .strict();

export type CreativePlanRequest = z.infer<typeof CreativePlanRequestSchema>;

export interface CreativeSceneDraft {
  readonly sceneId: string;
  readonly title: string;
  readonly narration?: string;
  readonly visualPrompt: string;
  readonly durationSec: number;
  readonly assetSlots?: readonly CreativeAssetSlot[];
  readonly voiceId?: string;
  readonly overlayText?: string;
}

export interface CreativePlanDraft {
  readonly planId: string;
  readonly title: string;
  readonly summary: string;
  readonly aspectRatio: CreativeAspectRatio;
  readonly widthPx?: number;
  readonly heightPx?: number;
  readonly fpsNum?: number;
  readonly fpsDen?: number;
  readonly scenes: readonly CreativeSceneDraft[];
}

export interface ResolvedAssetSlot {
  readonly slotId: string;
  readonly source: AssetSlotSource;
  readonly resolvedAssetId?: string;
  readonly resolvedUrl?: string;
}

export interface ResolvePlanAssetsResult {
  readonly plan: CreativePlan;
  readonly stats: {
    readonly total: number;
    readonly owned: number;
    readonly stock: number;
    readonly generate: number;
  };
}

/** Dependency-inverted planner contract for Creative Brain plan generation. */
export interface ICreativeBrainPlanner {
  plan(request: CreativePlanRequest): Promise<CreativePlanDraft>;
}

/** Dependency-inverted resolver mapping abstract scene slots to owned/stock/generated assets. */
export interface IAssetSlotResolver {
  resolveSlot(ownerId: string, slot: CreativeAssetSlot): Promise<ResolvedAssetSlot>;
}

const DEFAULT_DIMS: Readonly<Record<CreativeAspectRatio, readonly [number, number]>> = {
  "16:9": [1920, 1080],
  "9:16": [1080, 1920],
  "1:1": [1080, 1080],
  "4:5": [1080, 1350],
};

/** Compute a deterministic Web-standard SHA-256 fingerprint for idempotency checks. */
export function computeRequestFingerprint(input: CreativePlanRequest): string {
  const canonical = JSON.stringify({
    aspectRatio: input.aspectRatio,
    maxScenes: input.maxScenes,
    projectId: input.projectId ?? null,
    prompt: input.prompt.trim(),
    targetDurationSec: input.targetDurationSec ?? null,
    voiceId: input.voiceId ?? null,
  });
  const hasher = new StreamingSha256();
  hasher.update(new TextEncoder().encode(canonical));
  return hasher.digestHex();
}

/** Convert scene duration seconds to strictly positive exact `int53` `DurationFlicks`. */
export function sceneSecondsToFlicks(seconds: number): DurationFlicks {
  const raw = secondsToFlicks(seconds);
  return durationFlicks(Math.max(1, Math.min(raw, Number.MAX_SAFE_INTEGER)));
}

/** Validate and normalize a planner draft into exact Flicks durations with bounded scenes. */
export function normalizeCreativePlan(draft: CreativePlanDraft): CreativePlan {
  if (draft.scenes.length === 0 || draft.scenes.length > MAX_CREATIVE_SCENES) {
    throw new RangeError(`CreativePlan scenes must be in 1..${MAX_CREATIVE_SCENES}.`);
  }
  const [defaultWidth, defaultHeight] = DEFAULT_DIMS[draft.aspectRatio];
  let total = secondsToFlicks(0);
  const scenes: CreativeScene[] = draft.scenes.map((scene) => {
    const durFlicks = sceneSecondsToFlicks(scene.durationSec);
    total = addFlicks(total, flicks(durFlicks));
    return {
      sceneId: scene.sceneId,
      title: scene.title,
      narration: scene.narration ?? "",
      visualPrompt: scene.visualPrompt,
      durationSec: durFlicks / FLICKS_PER_SECOND,
      durationFlicks: durFlicks,
      assetSlots: (scene.assetSlots ?? []).slice(0, MAX_ASSET_SLOTS_PER_SCENE),
      ...(scene.voiceId !== undefined ? { voiceId: scene.voiceId } : {}),
      ...(scene.overlayText !== undefined ? { overlayText: scene.overlayText } : {}),
    };
  });
  return CreativePlanSchema.parse({
    planId: draft.planId,
    title: draft.title,
    summary: draft.summary,
    aspectRatio: draft.aspectRatio,
    widthPx: draft.widthPx ?? defaultWidth,
    heightPx: draft.heightPx ?? defaultHeight,
    fpsNum: draft.fpsNum ?? 30,
    fpsDen: draft.fpsDen ?? 1,
    totalDurationFlicks: total,
    scenes,
  });
}

function mergeResolvedSlot(
  slot: CreativeAssetSlot,
  resolved: ResolvedAssetSlot,
): CreativeAssetSlot {
  return {
    ...slot,
    source: resolved.source,
    ...(resolved.resolvedAssetId !== undefined
      ? { resolvedAssetId: resolved.resolvedAssetId }
      : {}),
    ...(resolved.resolvedUrl !== undefined ? { resolvedUrl: resolved.resolvedUrl } : {}),
  };
}

/** Resolve all asset slots in a validated `CreativePlan` against owned/stock adapters. */
export async function resolvePlanAssets(
  ownerId: string,
  plan: CreativePlan,
  resolver: IAssetSlotResolver,
): Promise<ResolvePlanAssetsResult> {
  const stats = { total: 0, owned: 0, stock: 0, generate: 0 };
  const scenes: CreativeScene[] = [];
  for (const scene of plan.scenes) {
    const slots: CreativeAssetSlot[] = [];
    for (const slot of scene.assetSlots) {
      const resolved = await resolver.resolveSlot(ownerId, slot);
      stats.total += 1;
      stats[resolved.source] += 1;
      slots.push(mergeResolvedSlot(slot, resolved));
    }
    scenes.push({ ...scene, assetSlots: slots });
  }
  return { plan: { ...plan, scenes }, stats };
}
