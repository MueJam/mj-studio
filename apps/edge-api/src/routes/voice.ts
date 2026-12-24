import { type ILedgerSqlExecutor, reserveCredits, settleOrReleaseCredits } from "@muejam/db";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../auth/access-token";
import { randomUuid, utf8Decode } from "../auth/crypto";
import { createHostAllowlist, validateEgressUrl } from "../egress/url-policy";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";
import type { IObjectStorageAdapter } from "./media/wasabi-adapter";

const DEFAULT_MODEL = "eleven_multilingual_v2";
const MAX_PREVIEW_BYTES = 4 * 1024 * 1024;
const PREVIEW_HOSTS = createHostAllowlist([
  "api.elevenlabs.io",
  "cdn.elevenlabs.io",
  "storage.googleapis.com",
]);
const MIME_EXT = { "audio/mpeg": "mp3", "audio/wav": "wav", "audio/ogg": "ogg" } as const;

const tr = (a: number, b: number) => z.string().trim().min(a).max(b);
const SafeVoiceId = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/)
  .refine((v) => !v.includes(".."));
const SafeR2Key = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9/._-]{0,511}$/)
  .refine((v) => !v.includes("..") && !v.includes("//"));
const GenerateZ = z
  .object({
    voiceId: SafeVoiceId,
    text: tr(1, 5_000),
    modelId: tr(1, 128).optional(),
    outputMimeType: z.enum(["audio/mpeg", "audio/wav", "audio/ogg"]).default("audio/mpeg"),
    projectId: z.string().uuid().optional(),
  })
  .strict();
const PatchCatalogZ = z
  .object({
    voiceId: SafeVoiceId,
    provider: z.enum(["elevenlabs", "muejam"]).optional(),
    displayNameAr: tr(1, 120).optional(),
    displayNameEn: tr(1, 120).optional(),
    dialect: tr(1, 64).optional(),
    gender: z.enum(["male", "female", "neutral"]).optional(),
    styleTags: z.array(tr(1, 32)).max(16).optional(),
    previewR2Key: SafeR2Key.nullable().optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
  })
  .strict();
const AuditionZ = z
  .object({
    voiceId: SafeVoiceId,
    sampleText: tr(1, 300).optional(),
    saveAsPreview: z.boolean().optional(),
  })
  .strict();

export type EgyptianVoiceEntry = {
  readonly id: string;
  readonly voiceId: string;
  readonly provider: "elevenlabs" | "muejam";
  readonly displayNameAr: string;
  readonly displayNameEn: string;
  readonly dialect: string;
  readonly gender: "male" | "female" | "neutral";
  readonly styleTags: readonly string[];
  readonly previewR2Key: string | null;
  readonly isActive: boolean;
  readonly sortOrder: number;
};
export type EgyptianVoiceUpsertInput = z.infer<typeof PatchCatalogZ>;
export type VoiceGenerationRecord = {
  readonly id: string;
  readonly ownerId: string;
  readonly projectId: string | null;
  readonly voiceId: string;
  readonly modelId: string;
  readonly text: string;
  readonly r2Key: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly durationFlicks: number | null;
  readonly creditsUsed: number;
  readonly createdAtMs: number;
};
export type VoiceMime = "audio/mpeg" | "audio/wav" | "audio/ogg";
export type VoiceProviderSummary = {
  readonly voiceId: string;
  readonly name: string;
  readonly previewUrl?: string;
  readonly labels: Readonly<Record<string, string>>;
};
export type VoiceTtsSynthesizeOutput = {
  readonly providerId: string;
  readonly modelId: string;
  readonly audioBytes: Uint8Array;
  readonly mimeType: VoiceMime | "audio/pcm";
  readonly sampleRateHz: number;
  readonly charactersProcessed: number;
  readonly durationFlicks?: number;
};
export interface IVoiceTtsClient {
  readonly providerId: string;
  synthesize(req: {
    readonly modelId: string;
    readonly voiceId: string;
    readonly text: string;
    readonly outputMimeType: VoiceMime;
  }): Promise<VoiceTtsSynthesizeOutput>;
  listVoices?(): Promise<readonly VoiceProviderSummary[]>;
  auditionVoice?(req: {
    readonly voiceId: string;
    readonly text?: string;
  }): Promise<VoiceTtsSynthesizeOutput>;
}
export interface IVoiceCatalogRepository {
  listActive(): Promise<readonly EgyptianVoiceEntry[]>;
  listAll(): Promise<readonly EgyptianVoiceEntry[]>;
  findByVoiceId(voiceId: string): Promise<EgyptianVoiceEntry | null>;
  upsert(input: EgyptianVoiceUpsertInput): Promise<EgyptianVoiceEntry>;
}
export interface IVoiceGenerationsRepository {
  insert(record: VoiceGenerationRecord): Promise<VoiceGenerationRecord>;
  listByOwner(ownerId: string, limit: number): Promise<readonly VoiceGenerationRecord[]>;
  findById(id: string): Promise<VoiceGenerationRecord | null>;
  deleteByIdForOwner(id: string, ownerId: string): Promise<boolean>;
}
export interface VoiceRouteDeps {
  readonly catalogRepo: IVoiceCatalogRepository;
  readonly generationsRepo: IVoiceGenerationsRepository;
  readonly ttsProvider: IVoiceTtsClient;
  readonly storage: IObjectStorageAdapter;
  readonly ledgerExecutor: ILedgerSqlExecutor;
  readonly isCuratorOrAdmin: (userId: string) => Promise<boolean>;
  readonly nowFn?: () => number;
  readonly previewAllowedHosts?: ReadonlySet<string>;
}

const err = (st: number, code: string) => jsonError(st, code, code);
const ok = (st: number, body: unknown) => jsonResponse(st, body);
const settle = (
  d: VoiceRouteDeps,
  userId: string,
  id: string,
  action: "settle" | "release",
  actualCredits?: number,
) =>
  settleOrReleaseCredits(d.ledgerExecutor, { userId, jobId: `voice:${id}`, action, actualCredits });

function parseBody<T>(c: Context<EdgeEnv>, s: z.ZodType<T, z.ZodTypeDef, unknown>): T | Response {
  if (!isJsonContentType(c.req.header("content-type"))) return err(415, "unsupported_media_type");
  try {
    const p = s.safeParse(JSON.parse(utf8Decode(getValidatedBodyBytes(c))));
    return p.success ? p.data : err(400, "invalid_request");
  } catch {
    return err(400, "invalid_json");
  }
}

function toB64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

const safeVoices = async (tts: IVoiceTtsClient) => {
  try {
    return tts.listVoices ? await tts.listVoices() : [];
  } catch {
    return [];
  }
};

async function handleLibrary(c: Context<EdgeEnv>, deps: VoiceRouteDeps): Promise<Response> {
  getOwnerId(c);
  const [cat, ext] = await Promise.all([
    deps.catalogRepo.listActive(),
    safeVoices(deps.ttsProvider),
  ]);
  const seen = new Set(cat.map((e) => e.voiceId));
  const pid = deps.ttsProvider.providerId;
  const catOut = cat.map(({ previewR2Key, ...e }) => ({
    ...e,
    source: "egyptian_catalog",
    hasPreview: previewR2Key !== null,
  }));
  const extOut = ext
    .filter((v) => !seen.has(v.voiceId))
    .map((v) => ({
      voiceId: v.voiceId,
      source: "provider",
      provider: pid,
      displayNameAr: v.name,
      displayNameEn: v.name,
      dialect: v.labels.accent ?? "global",
      gender: v.labels.gender ?? "neutral",
      styleTags: Object.values(v.labels).slice(0, 8),
      hasPreview: Boolean(v.previewUrl),
    }));
  return ok(200, { voices: [...catOut, ...extOut] });
}

async function servePreview(
  c: Context<EdgeEnv>,
  deps: VoiceRouteDeps,
  voiceId: string,
  key: string,
) {
  if (c.req.query("stream") === "1") {
    const obj = await deps.storage.getObject(key, MAX_PREVIEW_BYTES);
    if (!obj) return err(404, "preview_not_found");
    const headers = {
      "Content-Type": obj.contentType,
      "Cache-Control": "private, max-age=300",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "X-Content-Type-Options": "nosniff",
    };
    return new Response(obj.body as unknown as BodyInit, { status: 200, headers });
  }
  const nowMs = (deps.nowFn ?? Date.now)();
  const s = await deps.storage.presignGet({
    key,
    responseContentType: "audio/mpeg",
    ttlSec: 300,
    nowMs,
  });
  return ok(200, { voiceId, previewUrl: s.url, expiresAtMs: s.expiresAtMs });
}

function safeExtPreview(url: string | undefined, hosts: ReadonlySet<string>): string | null {
  if (!url) return null;
  try {
    return validateEgressUrl(url, hosts).href;
  } catch {
    return null;
  }
}

async function handlePreview(c: Context<EdgeEnv>, deps: VoiceRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const voiceId = c.req.query("voiceId") ?? "";
  if (!SafeVoiceId.safeParse(voiceId).success) return err(400, "invalid_voice_id");
  const entry = await deps.catalogRepo.findByVoiceId(voiceId);
  if (entry && !entry.isActive && !(await deps.isCuratorOrAdmin(ownerId)))
    return err(404, "preview_not_found");
  if (entry?.previewR2Key && SafeR2Key.safeParse(entry.previewR2Key).success)
    return servePreview(c, deps, voiceId, entry.previewR2Key);
  const hit = (await safeVoices(deps.ttsProvider)).find((v) => v.voiceId === voiceId);
  const previewUrl = safeExtPreview(hit?.previewUrl, deps.previewAllowedHosts ?? PREVIEW_HOSTS);
  return previewUrl ? ok(200, { voiceId, previewUrl }) : err(404, "preview_not_found");
}

async function runGen(
  d: VoiceRouteDeps,
  ownerId: string,
  id: string,
  r2Key: string,
  credits: number,
  req: z.infer<typeof GenerateZ>,
): Promise<Response> {
  const nowMs = (d.nowFn ?? Date.now)();
  const tts = await d.ttsProvider.synthesize({
    modelId: req.modelId ?? DEFAULT_MODEL,
    voiceId: req.voiceId,
    text: req.text,
    outputMimeType: req.outputMimeType,
  });
  const { audioBytes: bytes, mimeType: contentType } = tts;
  await d.storage.putObject({
    key: r2Key,
    bytes,
    contentType,
    cacheControl: "private, max-age=31536000, immutable",
  });
  const ps = { key: r2Key, responseContentType: contentType, ttlSec: 900, nowMs };
  const { url: audioUrl, expiresAtMs } = await d.storage.presignGet(ps);
  const generation = await d.generationsRepo.insert({
    id,
    ownerId,
    projectId: req.projectId ?? null,
    voiceId: req.voiceId,
    modelId: tts.modelId,
    text: req.text,
    r2Key,
    mimeType: contentType,
    sizeBytes: bytes.byteLength,
    durationFlicks: tts.durationFlicks ?? null,
    creditsUsed: credits,
    createdAtMs: nowMs,
  });
  const settled = await settle(d, ownerId, id, "settle", credits);
  if (!settled.ok) throw new Error("credit_settlement_failed");
  const { availableAfter } = settled;
  return ok(201, { generation, audioUrl, expiresAtMs, creditsUsed: credits, availableAfter });
}

async function handleGenerate(c: Context<EdgeEnv>, deps: VoiceRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const req = parseBody(c, GenerateZ);
  if (req instanceof Response) return req;
  const id = randomUuid();
  const credits = Math.max(1, Math.ceil(req.text.length / 500));
  const hold = { userId: ownerId, jobId: `voice:${id}`, credits };
  if (!(await reserveCredits(deps.ledgerExecutor, hold)).ok)
    return err(402, "insufficient_credits");
  const r2Key = `tenants/${ownerId}/voice/${id}.${MIME_EXT[req.outputMimeType]}`;
  try {
    return await runGen(deps, ownerId, id, r2Key, credits, req);
  } catch {
    await deps.generationsRepo.deleteByIdForOwner(id, ownerId).catch(() => {});
    await deps.storage.deleteObject(r2Key).catch(() => {});
    await settle(deps, ownerId, id, "release").catch(() => {});
    return err(502, "tts_generation_failed");
  }
}

async function handleHistoryDelete(c: Context<EdgeEnv>, deps: VoiceRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  let id = c.req.query("id") ?? "";
  if (!id && isJsonContentType(c.req.header("content-type"))) {
    const body = parseBody(c, z.object({ id: z.string().uuid() }).strict());
    if (body instanceof Response) return body;
    id = body.id;
  }
  if (!isUuid(id)) return err(400, "invalid_id");
  const ex = await deps.generationsRepo.findById(id);
  if (!ex) return err(404, "not_found");
  if (ex.ownerId !== ownerId) return err(403, "forbidden");
  await deps.generationsRepo.deleteByIdForOwner(id, ownerId);
  await deps.storage.deleteObject(ex.r2Key).catch(() => {});
  return ok(200, { deleted: true, id });
}

async function handleAudition(c: Context<EdgeEnv>, deps: VoiceRouteDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const req = parseBody(c, AuditionZ);
  if (req instanceof Response) return req;
  const entry = await deps.catalogRepo.findByVoiceId(req.voiceId);
  const curator = await deps.isCuratorOrAdmin(ownerId);
  if (!entry || (!entry.isActive && !curator)) return err(404, "voice_not_found");
  let tts: VoiceTtsSynthesizeOutput;
  try {
    const text = req.sampleText ?? "أهلاً بك في استوديو معجم.";
    tts = deps.ttsProvider.auditionVoice
      ? await deps.ttsProvider.auditionVoice({ voiceId: entry.voiceId, text: req.sampleText })
      : await deps.ttsProvider.synthesize({
          modelId: DEFAULT_MODEL,
          voiceId: entry.voiceId,
          text,
          outputMimeType: "audio/mpeg",
        });
  } catch {
    return err(502, "audition_failed");
  }
  let previewR2Key: string | undefined;
  if (req.saveAsPreview && curator) {
    previewR2Key = `previews/egyptian/${entry.voiceId}.mp3`;
    const put = {
      key: previewR2Key,
      bytes: tts.audioBytes,
      contentType: tts.mimeType,
      cacheControl: "private, max-age=3600",
    };
    await deps.storage.putObject(put);
    await deps.catalogRepo.upsert({ voiceId: entry.voiceId, previewR2Key });
  }
  const { audioBytes, providerId: _p, modelId: _m, ...meta } = tts;
  return ok(200, { voiceId: entry.voiceId, ...meta, audioBase64: toB64(audioBytes), previewR2Key });
}

/** Registers all 7 Studio `/api/voice/*` endpoints (`T-045`). */
export function registerVoiceRoutes(app: Hono<EdgeEnv>, deps: VoiceRouteDeps): void {
  app.get("/api/voice/library", (c) => handleLibrary(c, deps));
  app.get("/api/voice/preview", (c) => handlePreview(c, deps));
  app.post("/api/voice/generate", (c) => handleGenerate(c, deps));
  app.get("/api/voice/history", async (c) => {
    const n = Number(c.req.query("limit") ?? "50");
    const lim = Number.isFinite(n) ? Math.min(100, Math.max(1, Math.trunc(n))) : 50;
    return ok(200, { items: await deps.generationsRepo.listByOwner(getOwnerId(c), lim) });
  });
  app.delete("/api/voice/history", (c) => handleHistoryDelete(c, deps));
  app.get("/api/voice/egyptian-catalog", async (c) => {
    const all =
      c.req.query("includeInactive") === "true" && (await deps.isCuratorOrAdmin(getOwnerId(c)));
    return ok(200, {
      voices: all ? await deps.catalogRepo.listAll() : await deps.catalogRepo.listActive(),
    });
  });
  app.patch("/api/voice/egyptian-catalog", async (c) => {
    if (!(await deps.isCuratorOrAdmin(getOwnerId(c)))) return err(403, "forbidden");
    const req = parseBody(c, PatchCatalogZ);
    return req instanceof Response ? req : ok(200, { voice: await deps.catalogRepo.upsert(req) });
  });
  app.post("/api/voice/egyptian-catalog/audition", (c) => handleAudition(c, deps));
}
