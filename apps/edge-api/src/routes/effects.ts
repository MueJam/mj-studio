import type { Context, Hono } from "hono";
import { z } from "zod";
import { CAPTION_TEMPLATES } from "../../../../packages/sdk/src/caption-templates";
import { MOTION_PACKS } from "../../../../packages/sdk/src/motion-packs";
import { TRANSITION_REGISTRY } from "../../../../packages/sdk/src/transitions";
import { utf8Decode, utf8Encode } from "../auth/crypto";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";

/** Maximum UTF-8 byte length for a custom effect/filter `paramsJson` object (`16 KiB`). */
export const MAX_EFFECT_PARAMS_BYTES = 16_384;

export interface BuiltinEffectDescriptor {
  readonly id: string;
  readonly kind: "effect" | "filter";
  readonly nameEn: string;
  readonly nameAr: string;
  readonly defaultIntensityNorm: number;
  readonly gpuShaderKey: string;
}

export const BUILTIN_EFFECTS: readonly BuiltinEffectDescriptor[] = Object.freeze([
  Object.freeze({
    id: "vignette",
    kind: "effect",
    nameEn: "Vignette",
    nameAr: "تعتيم الحواف",
    defaultIntensityNorm: 0.35,
    gpuShaderKey: "fx.vignette",
  }),
  Object.freeze({
    id: "gaussian-blur",
    kind: "effect",
    nameEn: "Gaussian Blur",
    nameAr: "تمويه غاوسي",
    defaultIntensityNorm: 0.25,
    gpuShaderKey: "fx.gaussian_blur",
  }),
  Object.freeze({
    id: "film-grain",
    kind: "effect",
    nameEn: "Film Grain",
    nameAr: "تحبب سينمائي",
    defaultIntensityNorm: 0.2,
    gpuShaderKey: "fx.film_grain",
  }),
  Object.freeze({
    id: "chromatic-aberration",
    kind: "effect",
    nameEn: "Chromatic Aberration",
    nameAr: "انزياح لوني",
    defaultIntensityNorm: 0.3,
    gpuShaderKey: "fx.chromatic",
  }),
  Object.freeze({
    id: "glow-bloom",
    kind: "effect",
    nameEn: "Glow Bloom",
    nameAr: "توهج ضوئي",
    defaultIntensityNorm: 0.4,
    gpuShaderKey: "fx.bloom",
  }),
  Object.freeze({
    id: "sharpen",
    kind: "effect",
    nameEn: "Crisp Sharpen",
    nameAr: "زيادة الحدة",
    defaultIntensityNorm: 0.3,
    gpuShaderKey: "fx.sharpen",
  }),
]);

export const BUILTIN_FILTERS: readonly BuiltinEffectDescriptor[] = Object.freeze([
  Object.freeze({
    id: "cinematic-teal-orange",
    kind: "filter",
    nameEn: "Cinematic Teal & Orange",
    nameAr: "سينمائي أزرق وبرتقالي",
    defaultIntensityNorm: 0.65,
    gpuShaderKey: "lut.teal_orange",
  }),
  Object.freeze({
    id: "warm-desert",
    kind: "filter",
    nameEn: "Warm Desert",
    nameAr: "دفء الصحراء",
    defaultIntensityNorm: 0.55,
    gpuShaderKey: "lut.warm_desert",
  }),
  Object.freeze({
    id: "clean-editorial",
    kind: "filter",
    nameEn: "Clean Editorial",
    nameAr: "تحريري نقي",
    defaultIntensityNorm: 0.5,
    gpuShaderKey: "lut.clean_editorial",
  }),
  Object.freeze({
    id: "noir-mono",
    kind: "filter",
    nameEn: "Noir Monochrome",
    nameAr: "أبيض وأسود كلاسيكي",
    defaultIntensityNorm: 0.85,
    gpuShaderKey: "lut.noir_mono",
  }),
  Object.freeze({
    id: "vibrant-pop",
    kind: "filter",
    nameEn: "Vibrant Pop",
    nameAr: "ألوان نابضة",
    defaultIntensityNorm: 0.6,
    gpuShaderKey: "lut.vibrant_pop",
  }),
  Object.freeze({
    id: "soft-pastel",
    kind: "filter",
    nameEn: "Soft Pastel",
    nameAr: "باستيل ناعم",
    defaultIntensityNorm: 0.45,
    gpuShaderKey: "lut.soft_pastel",
  }),
]);

const createCustomEffectSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    kind: z.enum(["effect", "filter"]),
    baseEffectId: z.string().trim().min(1).max(128),
    intensityNorm: z.number().finite().min(0).max(1).default(0.5),
    paramsJson: z.record(z.unknown()).default({}),
  })
  .strict();

export type CreateCustomEffectInput = z.infer<typeof createCustomEffectSchema>;

export interface CustomEffectPresetDto {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly kind: "effect" | "filter";
  readonly baseEffectId: string;
  readonly intensityNorm: number;
  readonly paramsJson: Readonly<Record<string, unknown>>;
  readonly createdAt: string;
}

export interface IEffectsPresetRepository {
  listByOwner(ownerId: string): Promise<readonly CustomEffectPresetDto[]>;
  create(ownerId: string, input: CreateCustomEffectInput): Promise<CustomEffectPresetDto>;
}

export interface EffectsRouteDeps {
  readonly repo?: IEffectsPresetRepository;
}

function parseJson<T>(
  c: Context<EdgeEnv>,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
): T | Response {
  if (!isJsonContentType(c.req.header("content-type"))) {
    return jsonError(415, "unsupported_media_type", "Expected application/json body.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(utf8Decode(getValidatedBodyBytes(c)));
  } catch {
    return jsonError(400, "invalid_json", "Request body is not valid JSON.");
  }
  const parsed = schema.safeParse(raw);
  return parsed.success
    ? parsed.data
    : jsonError(400, "invalid_request", "Request body is invalid.");
}

function checkParamsSize(paramsJson: unknown): boolean {
  return utf8Encode(JSON.stringify(paramsJson)).byteLength <= MAX_EFFECT_PARAMS_BYTES;
}

export function registerEffectsRoutes(app: Hono<EdgeEnv>, deps: EffectsRouteDeps): void {
  app.get("/api/effects", async (c) => {
    const ownerId = getOwnerId(c);
    const customPresets = deps.repo !== undefined ? await deps.repo.listByOwner(ownerId) : [];
    return jsonResponse(200, {
      effects: BUILTIN_EFFECTS,
      filters: BUILTIN_FILTERS,
      transitions: TRANSITION_REGISTRY,
      captionTemplates: CAPTION_TEMPLATES,
      motionPacks: MOTION_PACKS,
      customPresets,
    });
  });

  app.post("/api/effects", async (c) => {
    if (deps.repo === undefined) {
      return jsonError(503, "effects_store_unavailable", "Custom effect presets are not enabled.");
    }
    const body = parseJson(c, createCustomEffectSchema);
    if (body instanceof Response) return body;
    if (!checkParamsSize(body.paramsJson)) {
      return jsonError(413, "payload_too_large", "Effect paramsJson exceeds 16 KiB limit.");
    }
    const preset = await deps.repo.create(getOwnerId(c), {
      ...body,
      paramsJson: JSON.parse(JSON.stringify(body.paramsJson)) as Record<string, unknown>,
    });
    return jsonResponse(201, { preset });
  });
}
