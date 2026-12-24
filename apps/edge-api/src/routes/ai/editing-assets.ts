import { type ILedgerSqlExecutor, reserveCredits, settleOrReleaseCredits } from "@muejam/db";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { randomUuid, utf8Decode } from "../../auth/crypto";
import { STOCK_EGRESS_HOSTS, validateEgressUrl } from "../../egress/url-policy";
import { jsonError, jsonResponse } from "../../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../../middleware/json-body-limit";
import { getOwnerId } from "../../middleware/ownership";
import type { EdgeEnv } from "../../middleware/types";

export const DEFAULT_EDITING_IMAGE_CREDITS = 2;

export interface EditingStockItem {
  readonly id: string;
  readonly provider: string;
  readonly kind: "image" | "video" | "sfx";
  readonly previewUrl: string;
  readonly mediaUrl: string;
  readonly widthPx?: number;
  readonly heightPx?: number;
  readonly durationMs?: number;
  readonly tags: readonly string[];
}

export interface IEditingStockPort {
  searchAssets(input: {
    readonly query: string;
    readonly kind: "image" | "video";
    readonly limit: number;
  }): Promise<readonly EditingStockItem[]>;
  searchCandidates(input: {
    readonly slots: readonly { readonly slotId: string; readonly query: string }[];
    readonly kind: "image" | "video";
  }): Promise<Readonly<Record<string, readonly EditingStockItem[]>>>;
  searchSfx(input: {
    readonly query: string;
    readonly limit: number;
  }): Promise<readonly EditingStockItem[]>;
}

export interface IEditingWasabiIngestPort {
  ingestFromUrl(input: {
    readonly ownerId: string;
    readonly projectId: string;
    readonly sourceUrl: string;
    readonly kind: "image" | "video" | "sfx";
    readonly label: string;
    readonly redirectPolicy: "error";
  }): Promise<{
    readonly assetId: string;
    readonly storageKey: string;
    readonly mimeType: string;
    readonly sizeBytes: number;
  }>;
}

export interface IEditingImageGenPort {
  generateImage(input: {
    readonly ownerId: string;
    readonly projectId: string;
    readonly prompt: string;
    readonly widthPx: number;
    readonly heightPx: number;
  }): Promise<{
    readonly assetId: string;
    readonly widthPx: number;
    readonly heightPx: number;
    readonly mimeType: string;
  }>;
}

export interface IEditingSfxPreviewPort {
  previewSfx(input: {
    readonly ownerId: string;
    readonly sourceUrl: string;
    readonly maxDurationMs: number;
    readonly redirectPolicy: "error";
  }): Promise<{
    readonly previewUrl: string;
    readonly durationMs: number;
    readonly mimeType: string;
  }>;
}

export interface EditingAssetsRouteDeps {
  readonly stock: IEditingStockPort;
  readonly wasabiIngest: IEditingWasabiIngestPort;
  readonly imageGen: IEditingImageGenPort;
  readonly sfxPreview: IEditingSfxPreviewPort;
  readonly sql: ILedgerSqlExecutor;
  readonly allowedEgressHosts?: ReadonlySet<string>;
  readonly credits?: { readonly generateImage?: number };
}

const SearchAssetsBodySchema = z
  .object({
    query: z.string().trim().min(1).max(160),
    kind: z.enum(["image", "video"]).default("video"),
    limit: z.number().int().min(1).max(50).default(12),
  })
  .strict();

const SearchCandidatesBodySchema = z
  .object({
    kind: z.enum(["image", "video"]).default("video"),
    slots: z
      .array(
        z
          .object({
            slotId: z.string().trim().min(1).max(128),
            query: z.string().trim().min(1).max(160),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();

const SearchSfxBodySchema = z
  .object({
    query: z.string().trim().min(1).max(160),
    limit: z.number().int().min(1).max(50).default(12),
  })
  .strict();

const ImportAssetBodySchema = z
  .object({
    projectId: z.string().uuid(),
    sourceUrl: z.string().trim().min(8).max(2_048),
    kind: z.enum(["image", "video"]),
    label: z.string().trim().min(1).max(120).default("Stock asset"),
  })
  .strict();

const ImportSfxBodySchema = z
  .object({
    projectId: z.string().uuid(),
    sourceUrl: z.string().trim().min(8).max(2_048),
    label: z.string().trim().min(1).max(120).default("SFX asset"),
  })
  .strict();

const GenerateImageBodySchema = z
  .object({
    projectId: z.string().uuid(),
    prompt: z.string().trim().min(1).max(1_000),
    widthPx: z.number().int().min(256).max(2048).default(1024),
    heightPx: z.number().int().min(256).max(2048).default(1024),
  })
  .strict();

const PreviewSfxBodySchema = z
  .object({
    sourceUrl: z.string().trim().min(8).max(2_048),
    maxDurationMs: z.number().int().min(250).max(30_000).default(5_000),
  })
  .strict();

function parseJsonBody<T>(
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
  if (!parsed.success) {
    return jsonError(400, "invalid_request", "Editing asset request payload is invalid.");
  }
  return parsed.data;
}

function isAllowedHttpsUrl(rawUrl: string, allowlist: ReadonlySet<string>): boolean {
  try {
    validateEgressUrl(rawUrl, allowlist);
    return true;
  } catch {
    return false;
  }
}

function filterSafeItems(
  items: readonly EditingStockItem[],
  allowlist: ReadonlySet<string>,
): EditingStockItem[] {
  return items.filter(
    (item) =>
      isAllowedHttpsUrl(item.mediaUrl, allowlist) && isAllowedHttpsUrl(item.previewUrl, allowlist),
  );
}

async function handleSearchAssets(
  c: Context<EdgeEnv>,
  deps: EditingAssetsRouteDeps,
): Promise<Response> {
  getOwnerId(c);
  const body = parseJsonBody(c, SearchAssetsBodySchema);
  if (body instanceof Response) return body;
  const allowlist = deps.allowedEgressHosts ?? STOCK_EGRESS_HOSTS;
  try {
    const raw = await deps.stock.searchAssets(body);
    return jsonResponse(200, { items: filterSafeItems(raw, allowlist) });
  } catch {
    return jsonError(502, "stock_search_failed", "Stock asset search provider is unavailable.");
  }
}

async function handleSearchCandidates(
  c: Context<EdgeEnv>,
  deps: EditingAssetsRouteDeps,
): Promise<Response> {
  getOwnerId(c);
  const body = parseJsonBody(c, SearchCandidatesBodySchema);
  if (body instanceof Response) return body;
  const allowlist = deps.allowedEgressHosts ?? STOCK_EGRESS_HOSTS;
  try {
    const raw = await deps.stock.searchCandidates(body);
    const filtered: Record<string, readonly EditingStockItem[]> = {};
    for (const [slotId, items] of Object.entries(raw)) {
      filtered[slotId] = filterSafeItems(items, allowlist);
    }
    return jsonResponse(200, { candidates: filtered });
  } catch {
    return jsonError(502, "stock_candidates_failed", "Candidate search provider is unavailable.");
  }
}

async function handleSearchSfx(
  c: Context<EdgeEnv>,
  deps: EditingAssetsRouteDeps,
): Promise<Response> {
  getOwnerId(c);
  const body = parseJsonBody(c, SearchSfxBodySchema);
  if (body instanceof Response) return body;
  const allowlist = deps.allowedEgressHosts ?? STOCK_EGRESS_HOSTS;
  try {
    const raw = await deps.stock.searchSfx(body);
    return jsonResponse(200, { items: filterSafeItems(raw, allowlist) });
  } catch {
    return jsonError(502, "sfx_search_failed", "SFX search provider is unavailable.");
  }
}

async function handleIngestRemoteAsset(
  c: Context<EdgeEnv>,
  deps: EditingAssetsRouteDeps,
  input: {
    readonly projectId: string;
    readonly sourceUrl: string;
    readonly kind: "image" | "video" | "sfx";
    readonly label: string;
  },
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const allowlist = deps.allowedEgressHosts ?? STOCK_EGRESS_HOSTS;
  let validatedUrl: URL;
  try {
    validatedUrl = validateEgressUrl(input.sourceUrl, allowlist);
  } catch {
    return jsonError(
      400,
      "egress_url_blocked",
      "Source URL must be an allowlisted public HTTPS URL.",
    );
  }
  try {
    const ingested = await deps.wasabiIngest.ingestFromUrl({
      ownerId,
      projectId: input.projectId,
      sourceUrl: validatedUrl.toString(),
      kind: input.kind,
      label: input.label,
      redirectPolicy: "error",
    });
    return jsonResponse(201, { asset: ingested });
  } catch {
    return jsonError(502, "asset_ingest_failed", "Failed to ingest remote asset into storage.");
  }
}

async function handleImportStockAsset(
  c: Context<EdgeEnv>,
  deps: EditingAssetsRouteDeps,
): Promise<Response> {
  getOwnerId(c);
  const body = parseJsonBody(c, ImportAssetBodySchema);
  if (body instanceof Response) return body;
  return handleIngestRemoteAsset(c, deps, body);
}

async function handleImportSfxAsset(
  c: Context<EdgeEnv>,
  deps: EditingAssetsRouteDeps,
): Promise<Response> {
  getOwnerId(c);
  const body = parseJsonBody(c, ImportSfxBodySchema);
  if (body instanceof Response) return body;
  return handleIngestRemoteAsset(c, deps, { ...body, kind: "sfx" });
}

async function handleGenerateImage(
  c: Context<EdgeEnv>,
  deps: EditingAssetsRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, GenerateImageBodySchema);
  if (body instanceof Response) return body;

  const creditCost = deps.credits?.generateImage ?? DEFAULT_EDITING_IMAGE_CREDITS;
  const jobId = `editing-image:${ownerId}:${randomUuid()}`;
  const reserved = await reserveCredits(deps.sql, {
    userId: ownerId,
    jobId,
    credits: creditCost,
  });
  if (!reserved.ok) {
    return jsonError(402, "insufficient_credits", "Insufficient credits to generate image.");
  }
  try {
    const asset = await deps.imageGen.generateImage({
      ownerId,
      projectId: body.projectId,
      prompt: body.prompt,
      widthPx: body.widthPx,
      heightPx: body.heightPx,
    });
    await settleOrReleaseCredits(deps.sql, {
      userId: ownerId,
      jobId,
      action: "settle",
      actualCredits: creditCost,
    });
    return jsonResponse(201, { asset, creditsCharged: creditCost });
  } catch {
    await settleOrReleaseCredits(deps.sql, { userId: ownerId, jobId, action: "release" });
    return jsonError(502, "image_generation_failed", "Image generation provider failed.");
  }
}

async function handlePreviewSfx(
  c: Context<EdgeEnv>,
  deps: EditingAssetsRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const body = parseJsonBody(c, PreviewSfxBodySchema);
  if (body instanceof Response) return body;
  const allowlist = deps.allowedEgressHosts ?? STOCK_EGRESS_HOSTS;
  let validatedUrl: URL;
  try {
    validatedUrl = validateEgressUrl(body.sourceUrl, allowlist);
  } catch {
    return jsonError(400, "egress_url_blocked", "SFX URL must be an allowlisted public HTTPS URL.");
  }
  try {
    const preview = await deps.sfxPreview.previewSfx({
      ownerId,
      sourceUrl: validatedUrl.toString(),
      maxDurationMs: body.maxDurationMs,
      redirectPolicy: "error",
    });
    return jsonResponse(200, preview);
  } catch {
    return jsonError(502, "sfx_preview_failed", "Failed to generate SFX preview.");
  }
}

export function registerEditingAssetsRoutes(
  app: Hono<EdgeEnv>,
  deps: EditingAssetsRouteDeps,
): void {
  app.post("/api/ai/editing/search-assets", (c) => handleSearchAssets(c, deps));
  app.post("/api/ai/editing/search-candidates", (c) => handleSearchCandidates(c, deps));
  app.post("/api/ai/editing/search-sfx", (c) => handleSearchSfx(c, deps));
  app.post("/api/ai/editing/import-stock-asset", (c) => handleImportStockAsset(c, deps));
  app.post("/api/ai/editing/import-sfx-asset", (c) => handleImportSfxAsset(c, deps));
  app.post("/api/ai/editing/generate-image", (c) => handleGenerateImage(c, deps));
  app.post("/api/ai/editing/preview-sfx", (c) => handlePreviewSfx(c, deps));
}
