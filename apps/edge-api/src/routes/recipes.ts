import type { Context, Hono } from "hono";
import { z } from "zod";
import { utf8Decode, utf8Encode } from "../auth/crypto";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";

export const RECIPE_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
export const MAX_RECIPE_PAYLOAD_BYTES = 32_768;

const createRecipeSchema = z
  .object({
    slug: z.string().regex(RECIPE_SLUG_REGEX),
    name: z.string().trim().min(1).max(120),
    description: z.string().max(1_000).default(""),
    presetJson: z.record(z.unknown()),
    isPublic: z.boolean().default(false),
  })
  .strict();

const updateRecipeSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().max(1_000).optional(),
    presetJson: z.record(z.unknown()).optional(),
    isPublic: z.boolean().optional(),
  })
  .strict();

const forkRecipeSchema = z
  .object({
    newSlug: z.string().regex(RECIPE_SLUG_REGEX),
    name: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export interface RecipeDto {
  readonly slug: string;
  readonly ownerId: string;
  readonly name: string;
  readonly description: string;
  readonly presetJson: Readonly<Record<string, unknown>>;
  readonly isPublic: boolean;
  readonly updatedAt: string;
}

export interface IRecipesRepository {
  listForOwner(ownerId: string): Promise<readonly RecipeDto[]>;
  findReadable(ownerId: string, slug: string): Promise<RecipeDto | null>;
  create(ownerId: string, input: z.infer<typeof createRecipeSchema>): Promise<RecipeDto>;
  update(
    ownerId: string,
    slug: string,
    input: z.infer<typeof updateRecipeSchema>,
  ): Promise<RecipeDto | null>;
  remove(ownerId: string, slug: string): Promise<boolean>;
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

function checkPresetSize(presetJson: unknown): boolean {
  return utf8Encode(JSON.stringify(presetJson)).byteLength <= MAX_RECIPE_PAYLOAD_BYTES;
}

export function registerRecipesRoutes(app: Hono<EdgeEnv>, repo: IRecipesRepository): void {
  app.get("/api/recipes", async (c) => {
    return jsonResponse(200, { recipes: await repo.listForOwner(getOwnerId(c)) });
  });
  app.post("/api/recipes", async (c) => {
    const body = parseJson(c, createRecipeSchema);
    if (body instanceof Response) return body;
    if (!checkPresetSize(body.presetJson)) {
      return jsonError(413, "payload_too_large", "Recipe preset exceeds 32 KiB limit.");
    }
    return jsonResponse(201, { recipe: await repo.create(getOwnerId(c), body) });
  });
  app.patch("/api/recipes/:slug", async (c) => {
    const slug = c.req.param("slug") ?? "";
    if (!RECIPE_SLUG_REGEX.test(slug)) return jsonError(404, "not_found", "Recipe not found.");
    const body = parseJson(c, updateRecipeSchema);
    if (body instanceof Response) return body;
    if (body.presetJson !== undefined && !checkPresetSize(body.presetJson)) {
      return jsonError(413, "payload_too_large", "Recipe preset exceeds 32 KiB limit.");
    }
    const updated = await repo.update(getOwnerId(c), slug, body);
    return updated === null
      ? jsonError(404, "not_found", "Recipe not found.")
      : jsonResponse(200, { recipe: updated });
  });
  app.delete("/api/recipes/:slug", async (c) => {
    const slug = c.req.param("slug") ?? "";
    if (!RECIPE_SLUG_REGEX.test(slug)) return jsonError(404, "not_found", "Recipe not found.");
    const ok = await repo.remove(getOwnerId(c), slug);
    return ok
      ? jsonResponse(200, { deleted: true, slug })
      : jsonError(404, "not_found", "Recipe not found.");
  });
  app.post("/api/recipes/:slug/fork", async (c) => {
    const ownerId = getOwnerId(c);
    const slug = c.req.param("slug") ?? "";
    if (!RECIPE_SLUG_REGEX.test(slug)) return jsonError(404, "not_found", "Recipe not found.");
    const body = parseJson(c, forkRecipeSchema);
    if (body instanceof Response) return body;
    const source = await repo.findReadable(ownerId, slug);
    if (source === null) return jsonError(404, "not_found", "Recipe not found.");
    const forked = await repo.create(ownerId, {
      slug: body.newSlug,
      name: body.name ?? `${source.name} (Copy)`,
      description: source.description,
      presetJson: source.presetJson,
      isPublic: false,
    });
    return jsonResponse(201, { recipe: forked });
  });
}
