import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../auth/access-token";
import { utf8Decode, utf8Encode } from "../auth/crypto";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";

/** Maximum UTF-8 byte length for a serialized template `snapshotJson` payload (`64 KiB`). */
export const MAX_TEMPLATE_SNAPSHOT_BYTES = 65_536;

export const TEMPLATE_CATEGORIES = [
  "video",
  "shorts",
  "podcast",
  "education",
  "marketing",
  "motion",
  "captions",
  "thumbnail",
  "general",
] as const;

export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];
export type TemplateListScope = "public" | "mine" | "all";

const TEMPLATE_SCOPES: readonly TemplateListScope[] = ["public", "mine", "all"];

const flicksDurationSchema = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);

const createTemplateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().max(1_000).default(""),
    category: z.enum(TEMPLATE_CATEGORIES).default("general"),
    isPublic: z.boolean().default(false),
    durationFlicks: flicksDurationSchema,
    widthPx: z.number().int().min(16).max(8_192).default(1920),
    heightPx: z.number().int().min(16).max(8_192).default(1080),
    fpsNum: z.number().int().min(1).max(240_000).default(30),
    fpsDen: z.number().int().min(1).max(10_000).default(1),
    snapshotJson: z.record(z.unknown()),
  })
  .strict();

const updateTemplateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().max(1_000).optional(),
    category: z.enum(TEMPLATE_CATEGORIES).optional(),
    isPublic: z.boolean().optional(),
    durationFlicks: flicksDurationSchema.optional(),
    widthPx: z.number().int().min(16).max(8_192).optional(),
    heightPx: z.number().int().min(16).max(8_192).optional(),
    fpsNum: z.number().int().min(1).max(240_000).optional(),
    fpsDen: z.number().int().min(1).max(10_000).optional(),
    snapshotJson: z.record(z.unknown()).optional(),
  })
  .strict();

const duplicateTemplateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export type CreateTemplateInput = z.infer<typeof createTemplateSchema>;
export type UpdateTemplateInput = z.infer<typeof updateTemplateSchema>;

export interface TemplateDto {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly description: string;
  readonly category: TemplateCategory;
  readonly isPublic: boolean;
  readonly useCount: number;
  readonly durationFlicks: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly snapshotJson: Readonly<Record<string, unknown>>;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface TemplateListFilter {
  readonly scope: TemplateListScope;
  readonly category?: TemplateCategory;
}

export interface ITemplatesRepository {
  list(ownerId: string, filter: TemplateListFilter): Promise<readonly TemplateDto[]>;
  findById(id: string): Promise<TemplateDto | null>;
  create(ownerId: string, input: CreateTemplateInput): Promise<TemplateDto>;
  updateForOwner(
    ownerId: string,
    id: string,
    input: UpdateTemplateInput,
  ): Promise<TemplateDto | null>;
  removeForOwner(ownerId: string, id: string): Promise<boolean>;
  incrementUseCount(id: string): Promise<TemplateDto | null>;
}

export interface TemplatesRouteDeps {
  readonly repo: ITemplatesRepository;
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

function parseOptionalDuplicateBody(
  c: Context<EdgeEnv>,
): z.infer<typeof duplicateTemplateSchema> | Response {
  const bytes = getValidatedBodyBytes(c);
  if (bytes.byteLength === 0) return {};
  return parseJson(c, duplicateTemplateSchema);
}

function checkSnapshotSize(snapshotJson: unknown): boolean {
  return utf8Encode(JSON.stringify(snapshotJson)).byteLength <= MAX_TEMPLATE_SNAPSHOT_BYTES;
}

function cloneJsonObject(value: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}

function parseListFilter(c: Context<EdgeEnv>): TemplateListFilter | Response {
  const rawScope = c.req.query("scope") ?? "all";
  if (!TEMPLATE_SCOPES.includes(rawScope as TemplateListScope)) {
    return jsonError(400, "invalid_scope", "Query parameter scope must be public, mine, or all.");
  }
  const rawCategory = c.req.query("category");
  if (
    rawCategory !== undefined &&
    rawCategory.length > 0 &&
    !TEMPLATE_CATEGORIES.includes(rawCategory as TemplateCategory)
  ) {
    return jsonError(400, "invalid_category", "Query parameter category is invalid.");
  }
  return {
    scope: rawScope as TemplateListScope,
    ...(rawCategory !== undefined && rawCategory.length > 0
      ? { category: rawCategory as TemplateCategory }
      : {}),
  };
}

function canReadTemplate(template: TemplateDto, ownerId: string): boolean {
  return template.isPublic || template.ownerId === ownerId;
}

async function resolveMutableTemplate(
  repo: ITemplatesRepository,
  ownerId: string,
  id: string,
): Promise<TemplateDto | Response> {
  if (!isUuid(id)) return jsonError(404, "not_found", "Template not found.");
  const existing = await repo.findById(id);
  if (existing === null) return jsonError(404, "not_found", "Template not found.");
  if (existing.ownerId !== ownerId) {
    return existing.isPublic
      ? jsonError(403, "forbidden", "Only the template owner can modify this template.")
      : jsonError(404, "not_found", "Template not found.");
  }
  return existing;
}

async function resolveReadableTemplate(
  repo: ITemplatesRepository,
  ownerId: string,
  id: string,
): Promise<TemplateDto | Response> {
  if (!isUuid(id)) return jsonError(404, "not_found", "Template not found.");
  const template = await repo.findById(id);
  if (template === null || !canReadTemplate(template, ownerId)) {
    return jsonError(404, "not_found", "Template not found.");
  }
  return template;
}

async function handlePatchTemplate(
  c: Context<EdgeEnv>,
  repo: ITemplatesRepository,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const existing = await resolveMutableTemplate(repo, ownerId, c.req.param("id") ?? "");
  if (existing instanceof Response) return existing;
  const body = parseJson(c, updateTemplateSchema);
  if (body instanceof Response) return body;
  if (body.snapshotJson !== undefined && !checkSnapshotSize(body.snapshotJson)) {
    return jsonError(413, "payload_too_large", "Template snapshotJson exceeds 64 KiB limit.");
  }
  const nextInput: UpdateTemplateInput =
    body.snapshotJson === undefined
      ? body
      : { ...body, snapshotJson: cloneJsonObject(body.snapshotJson) };
  const updated = await repo.updateForOwner(ownerId, existing.id, nextInput);
  return updated === null
    ? jsonError(404, "not_found", "Template not found.")
    : jsonResponse(200, { template: updated });
}

export function registerTemplatesRoutes(app: Hono<EdgeEnv>, deps: TemplatesRouteDeps): void {
  const { repo } = deps;

  app.get("/api/templates", async (c) => {
    const filter = parseListFilter(c);
    if (filter instanceof Response) return filter;
    const templates = await repo.list(getOwnerId(c), filter);
    return jsonResponse(200, { templates });
  });

  app.post("/api/templates", async (c) => {
    const body = parseJson(c, createTemplateSchema);
    if (body instanceof Response) return body;
    if (!checkSnapshotSize(body.snapshotJson)) {
      return jsonError(413, "payload_too_large", "Template snapshotJson exceeds 64 KiB limit.");
    }
    const created = await repo.create(getOwnerId(c), {
      ...body,
      snapshotJson: cloneJsonObject(body.snapshotJson),
    });
    return jsonResponse(201, { template: created });
  });

  app.get("/api/templates/:id", async (c) => {
    const resolved = await resolveReadableTemplate(repo, getOwnerId(c), c.req.param("id") ?? "");
    return resolved instanceof Response ? resolved : jsonResponse(200, { template: resolved });
  });

  app.patch("/api/templates/:id", (c) => handlePatchTemplate(c, repo));

  app.delete("/api/templates/:id", async (c) => {
    const ownerId = getOwnerId(c);
    const existing = await resolveMutableTemplate(repo, ownerId, c.req.param("id") ?? "");
    if (existing instanceof Response) return existing;
    const ok = await repo.removeForOwner(ownerId, existing.id);
    return ok
      ? jsonResponse(200, { deleted: true, id: existing.id })
      : jsonError(404, "not_found", "Template not found.");
  });

  app.post("/api/templates/:id/duplicate", async (c) => {
    const ownerId = getOwnerId(c);
    const source = await resolveReadableTemplate(repo, ownerId, c.req.param("id") ?? "");
    if (source instanceof Response) return source;
    const body = parseOptionalDuplicateBody(c);
    if (body instanceof Response) return body;
    const duplicated = await repo.create(ownerId, {
      name: body.name ?? `${source.name} (Copy)`,
      description: source.description,
      category: source.category,
      isPublic: false,
      durationFlicks: source.durationFlicks,
      widthPx: source.widthPx,
      heightPx: source.heightPx,
      fpsNum: source.fpsNum,
      fpsDen: source.fpsDen,
      snapshotJson: cloneJsonObject(source.snapshotJson),
    });
    return jsonResponse(201, { template: duplicated });
  });

  app.post("/api/templates/:id/use", async (c) => {
    const ownerId = getOwnerId(c);
    const source = await resolveReadableTemplate(repo, ownerId, c.req.param("id") ?? "");
    if (source instanceof Response) return source;
    const updated = await repo.incrementUseCount(source.id);
    if (updated === null) return jsonError(404, "not_found", "Template not found.");
    return jsonResponse(200, {
      template: updated,
      projectPayload: {
        sourceTemplateId: updated.id,
        title: updated.name,
        durationFlicks: updated.durationFlicks,
        widthPx: updated.widthPx,
        heightPx: updated.heightPx,
        fpsNum: updated.fpsNum,
        fpsDen: updated.fpsDen,
        snapshotJson: cloneJsonObject(updated.snapshotJson),
      },
    });
  });
}
