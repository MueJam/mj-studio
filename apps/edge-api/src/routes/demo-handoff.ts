import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../auth/access-token";
import { randomUuid, utf8Decode, utf8Encode } from "../auth/crypto";
import { STOCK_EGRESS_HOSTS, validateEgressUrl } from "../egress/url-policy";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";
import type { IObjectStorageAdapter } from "./media/wasabi-adapter";

export const DEFAULT_DEMO_ASSET_MAX_BYTES = 50 * 1024 * 1024;
const SAFE_FILE_NAME_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SAFE_VOICE_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const URL_IN_QUERY_REGEX = /(?:[a-z][a-z0-9+.-]*:|)\/\//i;

export interface DemoTtsResult {
  readonly audioBytes: Uint8Array;
  readonly mimeType: "audio/mpeg" | "audio/wav" | "audio/ogg";
  readonly sampleRateHz: number;
  readonly durationMs?: number;
}

export interface ITtsProviderPort {
  synthesize(input: {
    readonly text: string;
    readonly voiceId: string;
    readonly outputMimeType: "audio/mpeg" | "audio/wav" | "audio/ogg";
  }): Promise<DemoTtsResult>;
}

export interface DemoVoiceEntry {
  readonly voiceId: string;
  readonly displayNameAr: string;
  readonly displayNameEn: string;
  readonly dialect: string;
  readonly gender: "male" | "female" | "neutral";
  readonly styleTags: readonly string[];
}

export interface IVoiceCatalogPort {
  listVoices(filter?: { readonly dialect?: string }): Promise<readonly DemoVoiceEntry[]>;
}

export interface DemoStockItem {
  readonly id: string;
  readonly provider: string;
  readonly kind: "image" | "video" | "sfx";
  readonly previewUrl: string;
  readonly mediaUrl: string;
  readonly widthPx?: number;
  readonly heightPx?: number;
  readonly durationSec?: number;
  readonly tags: readonly string[];
  readonly author: string;
}

export interface IDemoStockSearchPort {
  search(input: {
    readonly query: string;
    readonly kind: "image" | "video" | "sfx";
    readonly page: number;
    readonly perPage: number;
  }): Promise<readonly DemoStockItem[]>;
}

export interface DemoHandoffRouteDeps {
  readonly storage: IObjectStorageAdapter;
  readonly projectExistsForOwner: (projectId: string, ownerId: string) => Promise<boolean>;
  readonly ttsProvider: ITtsProviderPort;
  readonly voiceCatalog: IVoiceCatalogPort;
  readonly stockSearch: IDemoStockSearchPort;
  readonly maxAssetBytes?: number;
  readonly nowFn?: () => number;
}

const DemoHandoffSceneSchema = z
  .object({
    sceneId: z.string().trim().min(1).max(64),
    narration: z.string().trim().min(1).max(2_000),
    visualQuery: z.string().trim().min(1).max(200),
    durationSec: z.number().positive().max(300),
  })
  .strict();

const CreateDemoHandoffSchema = z
  .object({
    projectId: z.string().uuid(),
    title: z.string().trim().min(1).max(200),
    prompt: z.string().trim().min(1).max(4_000),
    scenes: z.array(DemoHandoffSceneSchema).min(1).max(32),
  })
  .strict();

const PreparePromptFirstSchema = z
  .object({
    prompt: z.string().trim().min(1).max(4_000),
    script: z.string().trim().min(1).max(8_000).optional(),
    aspectRatio: z.enum(["16:9", "9:16", "1:1"]).default("16:9"),
    targetDurationSec: z.number().int().min(5).max(300).default(30),
    maxScenes: z.number().int().min(1).max(12).default(4),
  })
  .strict();

const PromptFirstTtsSchema = z
  .object({
    voiceId: z
      .string()
      .regex(SAFE_VOICE_ID_REGEX)
      .refine((v) => !v.includes("..")),
    text: z.string().trim().min(1).max(2_000),
    outputMimeType: z.enum(["audio/mpeg", "audio/wav", "audio/ogg"]).default("audio/mpeg"),
  })
  .strict();

const DemoStockMediaSchema = z
  .object({
    query: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine((v) => !URL_IN_QUERY_REGEX.test(v), "URLs are forbidden in stock queries."),
    kind: z.enum(["image", "video", "sfx"]).default("video"),
    page: z.number().int().min(1).max(20).default(1),
    perPage: z.number().int().min(1).max(50).default(12),
  })
  .strict();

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
  if (!parsed.success) {
    return jsonError(400, "invalid_request", "Demo request payload is invalid.");
  }
  return parsed.data;
}

function isSafeFileName(raw: string): boolean {
  if (raw.length === 0 || raw.includes("..") || raw.includes("/") || raw.includes("\\")) {
    return false;
  }
  const lowered = raw.toLowerCase();
  if (lowered.includes("%2e") || lowered.includes("%2f") || lowered.includes("%5c")) {
    return false;
  }
  return SAFE_FILE_NAME_REGEX.test(raw);
}

function isSafeStockUrl(rawUrl: string): boolean {
  try {
    validateEgressUrl(rawUrl, STOCK_EGRESS_HOSTS);
    return true;
  } catch {
    return false;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

async function handleCreateHandoff(
  c: Context<EdgeEnv>,
  deps: DemoHandoffRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const parsed = parseJson(c, CreateDemoHandoffSchema);
  if (parsed instanceof Response) return parsed;

  const ownsProject = await deps.projectExistsForOwner(parsed.projectId, ownerId);
  if (!ownsProject) return jsonError(404, "project_not_found", "Project not found.");

  const handoffId = randomUuid();
  const createdAtMs = (deps.nowFn ?? Date.now)();
  const storageKey = `demo/${ownerId}/${parsed.projectId}/handoff-${handoffId}.json`;
  const manifest = {
    handoffId,
    ownerId,
    projectId: parsed.projectId,
    title: parsed.title,
    prompt: parsed.prompt,
    scenes: parsed.scenes,
    createdAtMs,
  };

  try {
    await deps.storage.putObject({
      key: storageKey,
      bytes: utf8Encode(JSON.stringify(manifest)),
      contentType: "application/json; charset=utf-8",
      cacheControl: "private, no-store",
    });
  } catch {
    return jsonError(502, "storage_unavailable", "Failed to store demo handoff manifest.");
  }

  return jsonResponse(201, {
    handoffId,
    projectId: parsed.projectId,
    storageKey,
    sceneCount: parsed.scenes.length,
    createdAtMs,
  });
}

async function fetchOwnedDemoAsset(
  storage: IObjectStorageAdapter,
  storageKey: string,
  maxBytes: number,
): Promise<Response> {
  try {
    const object = await storage.getObject(storageKey, maxBytes);
    if (object === null) return jsonError(404, "not_found", "Demo asset not found.");
    return new Response(new Uint8Array(object.body), {
      status: 200,
      headers: {
        "Content-Type": object.contentType,
        "Content-Length": String(object.contentLength),
        "Cross-Origin-Resource-Policy": "cross-origin",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return err instanceof Error && err.message.includes("maxBytes")
      ? jsonError(413, "payload_too_large", "Demo asset exceeds byte limit.")
      : jsonError(502, "storage_unavailable", "Object storage is unavailable.");
  }
}

async function handleGetLocalAsset(
  c: Context<EdgeEnv>,
  deps: DemoHandoffRouteDeps,
): Promise<Response> {
  const ownerId = getOwnerId(c);
  const projectId = c.req.param("projectId") ?? "";
  const fileName = c.req.param("fileName") ?? "";
  if (!isUuid(projectId)) {
    return jsonError(400, "invalid_project_id", "projectId must be a valid UUID.");
  }
  if (!isSafeFileName(fileName)) {
    return jsonError(400, "invalid_file_name", "Asset file name is invalid.");
  }
  if (!(await deps.projectExistsForOwner(projectId, ownerId))) {
    return jsonError(404, "project_not_found", "Project not found.");
  }
  const maxBytes = deps.maxAssetBytes ?? DEFAULT_DEMO_ASSET_MAX_BYTES;
  return fetchOwnedDemoAsset(deps.storage, `demo/${ownerId}/${projectId}/${fileName}`, maxBytes);
}

async function handlePreparePromptFirst(c: Context<EdgeEnv>): Promise<Response> {
  getOwnerId(c);
  const parsed = parseJson(c, PreparePromptFirstSchema);
  if (parsed instanceof Response) return parsed;

  const sourceText = parsed.script ?? parsed.prompt;
  const rawSegments = sourceText
    .split(/(?<=[.!?؟])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const segments = rawSegments.length > 0 ? rawSegments.slice(0, parsed.maxScenes) : [sourceText];
  const perSceneSec = Math.max(1, Math.round(parsed.targetDurationSec / segments.length));
  const scenes = segments.map((narration, index) => ({
    sceneId: `scene-${index + 1}`,
    index,
    narration,
    visualQuery: narration.slice(0, 80),
    durationSec: perSceneSec,
  }));

  return jsonResponse(200, {
    planId: randomUuid(),
    aspectRatio: parsed.aspectRatio,
    targetDurationSec: parsed.targetDurationSec,
    scenes,
  });
}

async function handlePromptFirstTts(
  c: Context<EdgeEnv>,
  deps: DemoHandoffRouteDeps,
): Promise<Response> {
  getOwnerId(c);
  const parsed = parseJson(c, PromptFirstTtsSchema);
  if (parsed instanceof Response) return parsed;

  try {
    const result = await deps.ttsProvider.synthesize({
      text: parsed.text,
      voiceId: parsed.voiceId,
      outputMimeType: parsed.outputMimeType,
    });
    return jsonResponse(200, {
      voiceId: parsed.voiceId,
      mimeType: result.mimeType,
      sampleRateHz: result.sampleRateHz,
      ...(result.durationMs !== undefined ? { durationMs: result.durationMs } : {}),
      audioBase64: bytesToBase64(result.audioBytes),
    });
  } catch {
    return jsonError(502, "tts_unavailable", "TTS provider is unavailable.");
  }
}

async function handleListDemoVoices(
  c: Context<EdgeEnv>,
  deps: DemoHandoffRouteDeps,
): Promise<Response> {
  getOwnerId(c);
  const dialect = c.req.query("dialect")?.trim();
  try {
    const voices = await deps.voiceCatalog.listVoices(
      dialect && dialect.length > 0 ? { dialect } : undefined,
    );
    return jsonResponse(200, { voices });
  } catch {
    return jsonError(502, "voice_catalog_unavailable", "Voice catalog is unavailable.");
  }
}

async function handleDemoStockMedia(
  c: Context<EdgeEnv>,
  deps: DemoHandoffRouteDeps,
): Promise<Response> {
  getOwnerId(c);
  const parsed = parseJson(c, DemoStockMediaSchema);
  if (parsed instanceof Response) return parsed;

  try {
    const rawItems = await deps.stockSearch.search(parsed);
    const items = rawItems.filter(
      (item) => isSafeStockUrl(item.mediaUrl) && isSafeStockUrl(item.previewUrl),
    );
    return jsonResponse(200, { items, page: parsed.page, perPage: parsed.perPage });
  } catch {
    return jsonError(502, "stock_unavailable", "Stock media provider is unavailable.");
  }
}

/** Register Voice-Led Demo handoff, Wasabi asset serving, prompt-first, and stock routes. */
export function registerDemoHandoffRoutes(app: Hono<EdgeEnv>, deps: DemoHandoffRouteDeps): void {
  app.post("/api/demo/handoff", (c) => handleCreateHandoff(c, deps));
  app.get("/api/demo/local-asset/:projectId/:fileName", (c) => handleGetLocalAsset(c, deps));
  app.post("/api/demo/prompt-first/prepare", (c) => handlePreparePromptFirst(c));
  app.post("/api/demo/prompt-first/tts", (c) => handlePromptFirstTts(c, deps));
  app.get("/api/demo/prompt-first/voices", (c) => handleListDemoVoices(c, deps));
  app.post("/api/demo/stock-media", (c) => handleDemoStockMedia(c, deps));
}
