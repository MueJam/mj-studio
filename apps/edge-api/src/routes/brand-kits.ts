import type { Context, Hono } from "hono";
import { z } from "zod";
import { isUuid } from "../auth/access-token";
import { randomUuid, utf8Decode } from "../auth/crypto";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";
import { MAX_LOGO_BYTES, validateLogoImageBytes } from "./brand-kits/image-magic";
import type { IBrandKitRepository } from "./brand-kits/repository";
import { buildLogoR2Key, normalizeMimeEssence } from "./media/schemas";
import type { IObjectStorageAdapter } from "./media/wasabi-adapter";

export * from "./brand-kits/image-magic";
export * from "./brand-kits/repository";

const MAX_READ_ITERATIONS = 1_024;

const CreateBrandKitSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    fontsJson: z.record(z.unknown()).default({}),
    paletteJson: z.record(z.unknown()).default({}),
    captionPresetJson: z.record(z.unknown()).default({}),
  })
  .strict();

const UpdateBrandKitSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    fontsJson: z.record(z.unknown()).optional(),
    paletteJson: z.record(z.unknown()).optional(),
    captionPresetJson: z.record(z.unknown()).optional(),
  })
  .strict();

export interface BrandKitHandlerDeps {
  readonly repo: IBrandKitRepository;
  readonly storage: IObjectStorageAdapter;
}

export interface BrandKitHandlers {
  list(c: Context<EdgeEnv>): Promise<Response>;
  create(c: Context<EdgeEnv>): Promise<Response>;
  get(c: Context<EdgeEnv>): Promise<Response>;
  update(c: Context<EdgeEnv>): Promise<Response>;
  remove(c: Context<EdgeEnv>): Promise<Response>;
  uploadLogo(c: Context<EdgeEnv>): Promise<Response>;
  getLogo(c: Context<EdgeEnv>): Promise<Response>;
}

const API_HEADERS = {
  "Cache-Control": "no-store",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "X-Content-Type-Options": "nosniff",
} as const;

function kitJson(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...API_HEADERS },
  });
}

function kitError(status: number, code: string, message: string): Response {
  return kitJson(status, { error: { code, message } });
}

async function bestEffortDelete(storage: IObjectStorageAdapter, key: string): Promise<void> {
  try {
    await storage.deleteObject(key);
  } catch {
    // Cleanup failures must not mask primary HTTP responses.
  }
}

type BinaryReadOutcome =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly response: Response };

function concatLogoChunks(chunks: readonly Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function tooLargeLogo(maxBytes: number): BinaryReadOutcome {
  return {
    ok: false,
    response: kitError(413, "payload_too_large", `Logo exceeds ${maxBytes} bytes.`),
  };
}

async function drainLogoStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number,
): Promise<BinaryReadOutcome> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (let i = 0; i < MAX_READ_ITERATIONS; i++) {
    const step = await reader.read();
    if (step.done) return { ok: true, bytes: concatLogoChunks(chunks, total) };
    total += step.value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return tooLargeLogo(maxBytes);
    }
    chunks.push(step.value);
  }
  await reader.cancel();
  return tooLargeLogo(maxBytes);
}

async function readBinaryBodyBounded(
  c: Context<EdgeEnv>,
  maxBytes: number,
): Promise<BinaryReadOutcome> {
  const preValidated = c.get("validatedJsonBytes") as Uint8Array | undefined;
  if (preValidated !== undefined) {
    return preValidated.byteLength > maxBytes
      ? tooLargeLogo(maxBytes)
      : { ok: true, bytes: preValidated };
  }
  const contentLen = c.req.header("content-length");
  if (
    contentLen !== undefined &&
    /^\d+$/.test(contentLen.trim()) &&
    Number(contentLen) > maxBytes
  ) {
    return tooLargeLogo(maxBytes);
  }
  const body = c.req.raw.body;
  if (body === null) return { ok: true, bytes: new Uint8Array(0) };
  const reader = body.getReader();
  try {
    return await drainLogoStream(reader, maxBytes);
  } catch {
    return { ok: false, response: kitError(400, "invalid_body", "Logo body could not be read.") };
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Lock may already be released after cancel.
    }
  }
}

function parseJsonBody<T>(
  c: Context<EdgeEnv>,
  schema: { safeParse(input: unknown): { success: true; data: T } | { success: false } },
): { readonly ok: true; readonly data: T } | { readonly ok: false; readonly response: Response } {
  if (!isJsonContentType(c.req.header("content-type"))) {
    return {
      ok: false,
      response: kitError(415, "unsupported_media_type", "Expected application/json body."),
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(utf8Decode(getValidatedBodyBytes(c)));
  } catch {
    return {
      ok: false,
      response: kitError(400, "invalid_json", "Request body is not valid JSON."),
    };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, response: kitError(400, "invalid_request", "Request body is invalid.") };
  }
  return { ok: true, data: parsed.data };
}

async function persistUploadedLogo(
  deps: BrandKitHandlerDeps,
  ownerId: string,
  kitId: string,
  bytes: Uint8Array,
  validation: {
    readonly mimeType: "image/png" | "image/webp";
    readonly ext: "png" | "webp";
    readonly widthPx: number;
    readonly heightPx: number;
  },
): Promise<Response> {
  const newLogoKey = buildLogoR2Key(ownerId, kitId, randomUuid(), validation.ext);
  await deps.storage.putObject({
    key: newLogoKey,
    bytes,
    contentType: validation.mimeType,
    cacheControl: "private, max-age=300",
  });
  let updatedResult: Awaited<ReturnType<IBrandKitRepository["setLogo"]>>;
  try {
    updatedResult = await deps.repo.setLogo(kitId, ownerId, newLogoKey, validation.mimeType);
  } catch (err) {
    await bestEffortDelete(deps.storage, newLogoKey);
    throw err;
  }
  if (updatedResult === null) {
    await bestEffortDelete(deps.storage, newLogoKey);
    return kitError(404, "not_found", "Brand kit not found.");
  }
  if (updatedResult.previousLogoR2Key !== null && updatedResult.previousLogoR2Key !== newLogoKey) {
    await bestEffortDelete(deps.storage, updatedResult.previousLogoR2Key);
  }
  return kitJson(200, {
    brandKit: updatedResult.updated,
    logoUrl: `/api/brand-kits/${kitId}/logo`,
    widthPx: validation.widthPx,
    heightPx: validation.heightPx,
  });
}

async function handleUploadLogo(c: Context<EdgeEnv>, deps: BrandKitHandlerDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const kitId = c.req.param("id") ?? "";
  if (!isUuid(kitId)) return kitError(404, "not_found", "Brand kit not found.");
  // Check declared MIME before reading/storing; reject SVG immediately.
  const declaredMime = normalizeMimeEssence(c.req.header("content-type"));
  if (declaredMime !== "image/png" && declaredMime !== "image/webp") {
    return kitError(
      415,
      "unsupported_media_type",
      "Brand Kit logos must be image/png or image/webp.",
    );
  }
  const existing = await deps.repo.findByIdForOwner(kitId, ownerId);
  if (existing === null) return kitError(404, "not_found", "Brand kit not found.");
  const bodyResult = await readBinaryBodyBounded(c, MAX_LOGO_BYTES);
  if (!bodyResult.ok) return bodyResult.response;
  // Strictly validate PNG/WebP magic bytes, chunk structure, CRC-32, and EOF BEFORE r2.put().
  const validation = validateLogoImageBytes(bodyResult.bytes, declaredMime, MAX_LOGO_BYTES);
  if (!validation.ok) {
    return kitError(
      validation.code === "image_too_large" ? 413 : 400,
      validation.code,
      validation.message,
    );
  }
  return persistUploadedLogo(deps, ownerId, kitId, bodyResult.bytes, validation);
}

async function handleGetLogo(c: Context<EdgeEnv>, deps: BrandKitHandlerDeps): Promise<Response> {
  const ownerId = getOwnerId(c);
  const kitId = c.req.param("id") ?? "";
  if (!isUuid(kitId)) return kitError(404, "not_found", "Brand kit logo not found.");
  const kit = await deps.repo.findByIdForOwner(kitId, ownerId);
  if (kit === null || kit.logoR2Key === null || kit.logoMimeType === null) {
    return kitError(404, "not_found", "Brand kit logo not found.");
  }
  const obj = await deps.storage.getObject(kit.logoR2Key, MAX_LOGO_BYTES);
  if (obj === null) return kitError(404, "not_found", "Brand kit logo not found.");
  return new Response(obj.body as unknown as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": kit.logoMimeType,
      "Content-Length": String(obj.contentLength),
      "Cross-Origin-Resource-Policy": "cross-origin",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Cache-Control": "private, max-age=300",
    },
  });
}

export function createBrandKitHandlers(deps: BrandKitHandlerDeps): BrandKitHandlers {
  return {
    list: async (c) => {
      const ownerId = getOwnerId(c);
      return kitJson(200, { brandKits: await deps.repo.listByOwner(ownerId) });
    },
    create: async (c) => {
      const ownerId = getOwnerId(c);
      const parsed = parseJsonBody(c, CreateBrandKitSchema);
      if (!parsed.ok) return parsed.response;
      return kitJson(201, { brandKit: await deps.repo.create(ownerId, parsed.data) });
    },
    get: async (c) => {
      const ownerId = getOwnerId(c);
      const kitId = c.req.param("id") ?? "";
      if (!isUuid(kitId)) return kitError(404, "not_found", "Brand kit not found.");
      const kit = await deps.repo.findByIdForOwner(kitId, ownerId);
      return kit === null
        ? kitError(404, "not_found", "Brand kit not found.")
        : kitJson(200, { brandKit: kit });
    },
    update: async (c) => {
      const ownerId = getOwnerId(c);
      const kitId = c.req.param("id") ?? "";
      if (!isUuid(kitId)) return kitError(404, "not_found", "Brand kit not found.");
      const parsed = parseJsonBody(c, UpdateBrandKitSchema);
      if (!parsed.ok) return parsed.response;
      const updated = await deps.repo.update(kitId, ownerId, parsed.data);
      return updated === null
        ? kitError(404, "not_found", "Brand kit not found.")
        : kitJson(200, { brandKit: updated });
    },
    remove: async (c) => {
      const ownerId = getOwnerId(c);
      const kitId = c.req.param("id") ?? "";
      if (!isUuid(kitId)) return kitError(404, "not_found", "Brand kit not found.");
      const deleted = await deps.repo.delete(kitId, ownerId);
      if (deleted === null) return kitError(404, "not_found", "Brand kit not found.");
      if (deleted.logoR2Key !== null) await bestEffortDelete(deps.storage, deleted.logoR2Key);
      return kitJson(200, { deleted: true, id: deleted.id });
    },
    uploadLogo: (c) => handleUploadLogo(c, deps),
    getLogo: (c) => handleGetLogo(c, deps),
  };
}

export function registerBrandKitRoutes(app: Hono<EdgeEnv>, deps: BrandKitHandlerDeps): void {
  const handlers = createBrandKitHandlers(deps);
  app.get("/api/brand-kits", handlers.list);
  app.post("/api/brand-kits", handlers.create);
  app.get("/api/brand-kits/:id", handlers.get);
  app.patch("/api/brand-kits/:id", handlers.update);
  app.delete("/api/brand-kits/:id", handlers.remove);
  app.put("/api/brand-kits/:id/logo", handlers.uploadLogo);
  app.get("/api/brand-kits/:id/logo", handlers.getLogo);
}
