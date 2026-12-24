import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../auth/access-token";
import { utf8Decode } from "../auth/crypto";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";
import type { ProjectAssetRecord } from "./media/repository";
import { ASSET_MEDIA_TYPES, type AssetMediaType, PRESIGN_GET_TTL_SEC } from "./media/schemas";
import type { IObjectStorageAdapter } from "./media/wasabi-adapter";

export const FLICKS_PER_SECOND = 705_600_000;
export const MAX_FLICKS_INT53 = Number.MAX_SAFE_INTEGER;
const FLICKS_BI = BigInt(FLICKS_PER_SECOND);
const MAX_BI = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_BI = BigInt(Number.MIN_SAFE_INTEGER);

/** Converts float seconds to exact signed `int53` Flicks (`705,600,000 Hz`, `ADR-0001`). */
export function secondsToFlicks(seconds: number): number {
  if (!Number.isFinite(seconds)) throw new RangeError(`seconds must be finite, got ${seconds}.`);
  const whole = Math.trunc(seconds);
  const total =
    BigInt(whole) * FLICKS_BI + BigInt(Math.round((seconds - whole) * FLICKS_PER_SECOND));
  if (total < MIN_BI || total > MAX_BI) throw new RangeError("secondsToFlicks overflowed int53.");
  const n = Number(total);
  return Object.is(n, -0) ? 0 : n;
}

const uuid = () => z.string().uuid();
const VoiceSettingsSchema = z
  .object({
    voiceId: z.string().trim().min(1).max(128),
    provider: z.enum(["elevenlabs", "muejam"]).default("elevenlabs"),
    speed: z.number().min(0.25).max(4.0).default(1.0),
    stability: z.number().min(0).max(1).default(0.5),
    similarityBoost: z.number().min(0).max(1).default(0.75),
    style: z.number().min(0).max(1).default(0),
    dialect: z.string().trim().min(1).max(64).optional(),
    customParams: z.record(z.unknown()).optional(),
  })
  .strict();

const RawBlockSchema = z
  .object({
    blockIndex: z.number().int().min(0).max(100_000),
    title: z.string().max(240).default(""),
    contentJson: z.record(z.unknown()).default({}),
    voiceId: z.string().trim().min(1).max(128).nullable().optional(),
    audioAssetId: uuid().nullable().optional(),
    durationSec: z.number().optional(),
    durationFlicks: z.number().int().min(1).max(MAX_FLICKS_INT53).nullable().optional(),
  })
  .strict();

const BlocksBatchSchema = z
  .object({ projectId: uuid(), blocks: z.array(RawBlockSchema).max(500) })
  .strict();
const MergedBlockSchema = RawBlockSchema.extend({
  projectId: uuid(),
  sourceBlockIndices: z.array(z.number().int().min(0)).max(500).optional(),
}).strict();

const LegacyTimelineItemSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    trackId: z.string().trim().min(1).max(128),
    kind: z.enum(["video", "audio", "image", "text", "caption"]).default("video"),
    assetId: uuid().nullable().optional(),
    startSec: z.number(),
    durationSec: z.number(),
    sourceInSec: z.number().default(0),
    speed: z.number().min(0.0625).max(64).default(1),
    metadata: z.record(z.unknown()).default({}),
  })
  .strict();

const SaveTimelineSchema = z
  .object({
    projectId: uuid(),
    expectedRev: z.number().int().min(0).optional(),
    items: z.array(LegacyTimelineItemSchema).max(2_000),
  })
  .strict();

const ManageAssetsSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("list"),
      projectId: uuid(),
      mediaType: z.enum(ASSET_MEDIA_TYPES).optional(),
    })
    .strict(),
  z.object({ action: z.literal("delete"), projectId: uuid(), assetId: uuid() }).strict(),
  z.object({ action: z.literal("attach"), projectId: uuid(), assetId: uuid() }).strict(),
]);

export type VoiceSettingsDto = z.infer<typeof VoiceSettingsSchema>;
export interface ProjectBlockInput {
  readonly blockIndex: number;
  readonly title: string;
  readonly contentJson: Readonly<Record<string, unknown>>;
  readonly voiceId: string | null;
  readonly audioAssetId: string | null;
  readonly durationFlicks: number | null;
}
export interface ProjectBlockDto extends ProjectBlockInput {
  readonly id: string;
  readonly projectId: string;
  readonly ownerId: string;
  readonly updatedAt: string;
}
export interface TimelineItemFlicks {
  readonly id: string;
  readonly trackId: string;
  readonly kind: "video" | "audio" | "image" | "text" | "caption";
  readonly assetId: string | null;
  readonly startFlicks: number;
  readonly durationFlicks: number;
  readonly sourceInFlicks: number;
  readonly speed: number;
  readonly metadata: Readonly<Record<string, unknown>>;
}
export interface SavedTimelineResult {
  readonly projectId: string;
  readonly timelineRev: number;
  readonly itemCount: number;
  readonly items: readonly TimelineItemFlicks[];
  readonly savedAt: string;
}
export interface ProjectMediaRecordDto extends ProjectAssetRecord {
  readonly downloadUrl: string;
  readonly expiresAtMs: number;
  readonly proxyUrl: string;
}
export type SaveTimelineOutcome =
  | { readonly ok: true; readonly timeline: SavedTimelineResult }
  | { readonly ok: false; readonly reason: "not_found" | "conflict"; readonly currentRev?: number };

export interface IProjectCompatRepository {
  projectExistsForOwner(projectId: string, ownerId: string): Promise<boolean>;
  getVoiceSettings(ownerId: string, projectId: string): Promise<VoiceSettingsDto | null>;
  saveVoiceSettings(
    ownerId: string,
    projectId: string,
    s: VoiceSettingsDto,
  ): Promise<VoiceSettingsDto | null>;
  upsertBlocks(
    ownerId: string,
    projectId: string,
    blocks: readonly ProjectBlockInput[],
    replaceAll: boolean,
  ): Promise<readonly ProjectBlockDto[] | null>;
  saveTimeline(
    ownerId: string,
    projectId: string,
    items: readonly TimelineItemFlicks[],
    expectedRev?: number,
  ): Promise<SaveTimelineOutcome>;
  listProjectAssets(
    ownerId: string,
    projectId: string,
    mediaType?: AssetMediaType,
  ): Promise<readonly ProjectAssetRecord[] | null>;
  attachAssetToProject(
    ownerId: string,
    projectId: string,
    assetId: string,
  ): Promise<ProjectAssetRecord | null>;
  deleteProjectAsset(
    ownerId: string,
    projectId: string,
    assetId: string,
  ): Promise<ProjectAssetRecord | null>;
}

export interface ProjectCompatDeps {
  readonly repo: IProjectCompatRepository;
  readonly storage: IObjectStorageAdapter;
  readonly nowFn?: () => number;
}

const notFound = () => jsonError(404, "not_found", "Project not found.");

function parseJson<T>(
  c: Context<EdgeEnv>,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
): T | Response {
  if (!isJsonContentType(c.req.header("content-type"))) {
    return jsonError(415, "unsupported_media_type", "Expected application/json body.");
  }
  try {
    const parsed = schema.safeParse(JSON.parse(utf8Decode(getValidatedBodyBytes(c))));
    return parsed.success
      ? parsed.data
      : jsonError(400, "invalid_request", "Invalid request body.");
  } catch {
    return jsonError(400, "invalid_json", "Invalid JSON body.");
  }
}

function toFlicks(sec: number, minFlicks: 0 | 1): number | null {
  if (!Number.isFinite(sec) || sec < 0 || (minFlicks === 1 && sec <= 0)) return null;
  try {
    const f = secondsToFlicks(sec);
    return f >= minFlicks ? f : null;
  } catch {
    return null;
  }
}

function normalizeBlock(raw: z.infer<typeof RawBlockSchema>): ProjectBlockInput | Response {
  let durationFlicks: number | null = raw.durationFlicks ?? null;
  if (raw.durationSec !== undefined) {
    const converted = toFlicks(raw.durationSec, 1);
    if (converted === null) return jsonError(400, "invalid_block", "durationSec must be > 0.");
    durationFlicks = converted;
  }
  return {
    blockIndex: raw.blockIndex,
    title: raw.title,
    contentJson: raw.contentJson,
    voiceId: raw.voiceId ?? null,
    audioAssetId: raw.audioAssetId ?? null,
    durationFlicks,
  };
}

function convertTimelineItem(
  raw: z.infer<typeof LegacyTimelineItemSchema>,
): TimelineItemFlicks | Response {
  const startFlicks = toFlicks(raw.startSec, 0);
  const sourceInFlicks = toFlicks(raw.sourceInSec, 0);
  const durationFlicks = toFlicks(raw.durationSec, 1);
  if (startFlicks === null || sourceInFlicks === null || durationFlicks === null) {
    return jsonError(
      400,
      "invalid_timeline_item",
      "Timeline seconds must convert to valid Flicks.",
    );
  }
  return {
    id: raw.id,
    trackId: raw.trackId,
    kind: raw.kind,
    assetId: raw.assetId ?? null,
    startFlicks,
    durationFlicks,
    sourceInFlicks,
    speed: raw.speed,
    metadata: raw.metadata,
  };
}

async function handleBlocksBatch(
  c: Context<EdgeEnv>,
  deps: ProjectCompatDeps,
  replaceAll: boolean,
) {
  const body = parseJson(c, BlocksBatchSchema);
  if (body instanceof Response) return body;
  const blocks: ProjectBlockInput[] = [];
  for (const raw of body.blocks) {
    const norm = normalizeBlock(raw);
    if (norm instanceof Response) return norm;
    blocks.push(norm);
  }
  const saved = await deps.repo.upsertBlocks(getOwnerId(c), body.projectId, blocks, replaceAll);
  return saved === null
    ? notFound()
    : jsonResponse(200, { projectId: body.projectId, blocks: saved });
}

async function handleSaveMergedBlock(c: Context<EdgeEnv>, deps: ProjectCompatDeps) {
  const body = parseJson(c, MergedBlockSchema);
  if (body instanceof Response) return body;
  const norm = normalizeBlock(body);
  if (norm instanceof Response) return norm;
  const saved = await deps.repo.upsertBlocks(getOwnerId(c), body.projectId, [norm], false);
  if (saved === null) return notFound();
  const block = saved.find((b) => b.blockIndex === norm.blockIndex) ?? saved[0] ?? null;
  return jsonResponse(200, { projectId: body.projectId, block, blocks: saved });
}

async function handleSaveTimeline(c: Context<EdgeEnv>, deps: ProjectCompatDeps) {
  const body = parseJson(c, SaveTimelineSchema);
  if (body instanceof Response) return body;
  const items: TimelineItemFlicks[] = [];
  for (const raw of body.items) {
    const item = convertTimelineItem(raw);
    if (item instanceof Response) return item;
    items.push(item);
  }
  const saved = await deps.repo.saveTimeline(
    getOwnerId(c),
    body.projectId,
    items,
    body.expectedRev,
  );
  if (saved.ok) return jsonResponse(200, { timeline: saved.timeline });
  return saved.reason === "conflict"
    ? jsonResponse(409, {
        error: { code: "revision_conflict", message: "Timeline revision conflict." },
        currentRev: saved.currentRev,
      })
    : notFound();
}

async function handleManageAssets(c: Context<EdgeEnv>, deps: ProjectCompatDeps) {
  const body = parseJson(c, ManageAssetsSchema);
  if (body instanceof Response) return body;
  const ownerId = getOwnerId(c);
  if (body.action === "list") {
    const assets = await deps.repo.listProjectAssets(ownerId, body.projectId, body.mediaType);
    return assets === null ? notFound() : jsonResponse(200, { projectId: body.projectId, assets });
  }
  if (body.action === "attach") {
    const asset = await deps.repo.attachAssetToProject(ownerId, body.projectId, body.assetId);
    return asset === null ? notFound() : jsonResponse(200, { attached: true, asset });
  }
  const deleted = await deps.repo.deleteProjectAsset(ownerId, body.projectId, body.assetId);
  if (deleted === null) return notFound();
  try {
    await deps.storage.deleteObject(deleted.r2Key);
  } catch {
    // Best-effort storage cleanup after DB deletion.
  }
  return jsonResponse(200, { deleted: true, assetId: deleted.id });
}

async function handleGetRecords(c: Context<EdgeEnv>, deps: ProjectCompatDeps) {
  const projectId = c.req.query("projectId") ?? "";
  if (!isUuid(projectId)) return jsonError(400, "invalid_request", "Invalid projectId.");
  const rawType = c.req.query("mediaType");
  if (rawType !== undefined && !ASSET_MEDIA_TYPES.includes(rawType as AssetMediaType)) {
    return jsonError(400, "invalid_request", "Invalid mediaType.");
  }
  const assets = await deps.repo.listProjectAssets(
    getOwnerId(c),
    projectId,
    rawType as AssetMediaType | undefined,
  );
  if (assets === null) return notFound();
  const nowMs = (deps.nowFn ?? Date.now)();
  const records: ProjectMediaRecordDto[] = [];
  for (const asset of assets) {
    const p = await deps.storage.presignGet({
      key: asset.r2Key,
      ttlSec: PRESIGN_GET_TTL_SEC,
      nowMs,
    });
    records.push({
      ...asset,
      downloadUrl: p.url,
      expiresAtMs: p.expiresAtMs,
      proxyUrl: `/api/asset-proxy?assetId=${asset.id}`,
    });
  }
  return jsonResponse(200, { projectId, records });
}

/** Registers Studio project compatibility endpoints (voice settings, blocks, timeline, assets, records). */
export function registerProjectCompatRoutes(app: Hono<EdgeEnv>, deps: ProjectCompatDeps): void {
  app.get("/api/projects/:projectId/voice-settings", async (c) => {
    const projectId = c.req.param("projectId") ?? "";
    const ownerId = getOwnerId(c);
    if (!isUuid(projectId) || !(await deps.repo.projectExistsForOwner(projectId, ownerId))) {
      return notFound();
    }
    const voiceSettings = await deps.repo.getVoiceSettings(ownerId, projectId);
    return jsonResponse(200, { projectId, voiceSettings });
  });
  app.put("/api/projects/:projectId/voice-settings", async (c) => {
    const projectId = c.req.param("projectId") ?? "";
    if (!isUuid(projectId)) return notFound();
    const body = parseJson(c, VoiceSettingsSchema);
    if (body instanceof Response) return body;
    const saved = await deps.repo.saveVoiceSettings(getOwnerId(c), projectId, body);
    return saved === null ? notFound() : jsonResponse(200, { projectId, voiceSettings: saved });
  });
  app.post("/api/projects/update-blocks", (c) => handleBlocksBatch(c, deps, false));
  app.post("/api/project/save-editor-blocks", (c) => handleBlocksBatch(c, deps, true));
  app.post("/api/project/save-merged-block", (c) => handleSaveMergedBlock(c, deps));
  app.post("/api/project/save-timeline", (c) => handleSaveTimeline(c, deps));
  app.post("/api/project/manage-assets", (c) => handleManageAssets(c, deps));
  app.get("/api/project/get-records", (c) => handleGetRecords(c, deps));
}
