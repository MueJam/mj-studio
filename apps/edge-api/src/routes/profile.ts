import type { Context, Hono } from "hono";
import { z } from "zod";
import { randomUuid, utf8Decode } from "../auth/crypto";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";
import { checkBetterAuthCsrf } from "./auth-compat";
import { MAX_LOGO_BYTES, validateLogoImageBytes } from "./brand-kits/image-magic";
import { normalizeMimeEssence } from "./media/schemas";
import type { IObjectStorageAdapter } from "./media/wasabi-adapter";

const updateProfileSchema = z
  .object({
    displayName: z.string().trim().min(1).max(120),
  })
  .strict();

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(256),
    newPassword: z.string().min(10).max(256),
  })
  .strict();

const uploadAvatarDataUrlSchema = z
  .object({
    dataUrl: z.string().min(1).max(360_000),
  })
  .strict();

const DATA_URL_BASE64_PATTERN =
  /^data:([a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i;

export interface ProfileRecord {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly avatarKey: string | null;
  readonly avatarMimeType: "image/png" | "image/webp" | null;
}

export interface IProfileRepository {
  getById(userId: string): Promise<ProfileRecord | null>;
  updateDisplayName(userId: string, displayName: string): Promise<ProfileRecord | null>;
  changePassword(userId: string, currentPassword: string, newPassword: string): Promise<boolean>;
  setAvatar(
    userId: string,
    key: string,
    mimeType: "image/png" | "image/webp",
  ): Promise<{ readonly previousKey: string | null; readonly updated: ProfileRecord } | null>;
}

export interface ProfileHandlerDeps {
  readonly repo: IProfileRepository;
  readonly storage: IObjectStorageAdapter;
  readonly appOrigin?: string;
}

function parseJson<T>(c: Context<EdgeEnv>, schema: z.ZodType<T>): T | Response {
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

function decodeBase64Strict(encoded: string): Uint8Array | null {
  if (encoded.length === 0 || encoded.length % 4 !== 0) return null;
  try {
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

async function persistAvatarBytes(
  userId: string,
  bytes: Uint8Array,
  declaredMime: "image/png" | "image/webp",
  deps: ProfileHandlerDeps,
): Promise<Response> {
  if (bytes.byteLength > MAX_LOGO_BYTES) {
    return jsonError(413, "payload_too_large", `Avatar exceeds ${MAX_LOGO_BYTES} bytes.`);
  }
  const validation = validateLogoImageBytes(bytes, declaredMime, MAX_LOGO_BYTES);
  if (!validation.ok) return jsonError(400, validation.code, validation.message);
  const key = `avatars/${userId.toLowerCase()}/avatar-${randomUuid()}.${validation.ext}`;
  await deps.storage.putObject({
    key,
    bytes,
    contentType: validation.mimeType,
    cacheControl: "private, max-age=300",
  });
  const saved = await deps.repo.setAvatar(userId, key, validation.mimeType);
  if (saved === null) {
    await deps.storage.deleteObject(key).catch(() => {});
    return jsonError(404, "not_found", "User not found.");
  }
  if (saved.previousKey !== null && saved.previousKey !== key) {
    await deps.storage.deleteObject(saved.previousKey).catch(() => {});
  }
  return jsonResponse(200, { avatarUrl: "/api/profile/avatar", profile: saved.updated });
}

async function handleUploadAvatar(
  c: Context<EdgeEnv>,
  deps: ProfileHandlerDeps,
): Promise<Response> {
  const csrfRejection = checkBetterAuthCsrf(c, deps.appOrigin);
  if (csrfRejection !== null) return csrfRejection;
  const userId = getOwnerId(c);
  const declaredMime = normalizeMimeEssence(c.req.header("content-type"));
  if (declaredMime !== "image/png" && declaredMime !== "image/webp") {
    return jsonError(415, "unsupported_media_type", "Avatar must be image/png or image/webp.");
  }
  const bytes = new Uint8Array(await c.req.raw.arrayBuffer());
  return persistAvatarBytes(userId, bytes, declaredMime, deps);
}

async function handleUploadAvatarCompat(
  c: Context<EdgeEnv>,
  deps: ProfileHandlerDeps,
): Promise<Response> {
  const csrfRejection = checkBetterAuthCsrf(c, deps.appOrigin);
  if (csrfRejection !== null) return csrfRejection;
  if (!isJsonContentType(c.req.header("content-type"))) {
    return handleUploadAvatar(c, deps);
  }
  const userId = getOwnerId(c);
  const body = parseJson(c, uploadAvatarDataUrlSchema);
  if (body instanceof Response) return body;
  const match = DATA_URL_BASE64_PATTERN.exec(body.dataUrl.trim());
  if (match === null) {
    return jsonError(400, "invalid_request", "Avatar dataUrl must be a base64-encoded image.");
  }
  const declaredMime = (match[1] ?? "").toLowerCase();
  if (declaredMime !== "image/png" && declaredMime !== "image/webp") {
    return jsonError(415, "unsupported_media_type", "Avatar must be image/png or image/webp.");
  }
  const bytes = decodeBase64Strict(match[2] ?? "");
  if (bytes === null) {
    return jsonError(400, "invalid_request", "Avatar dataUrl contains invalid base64.");
  }
  return persistAvatarBytes(userId, bytes, declaredMime, deps);
}

async function handleUpdateDisplayName(
  c: Context<EdgeEnv>,
  deps: ProfileHandlerDeps,
): Promise<Response> {
  const csrfRejection = checkBetterAuthCsrf(c, deps.appOrigin);
  if (csrfRejection !== null) return csrfRejection;
  const userId = getOwnerId(c);
  const body = parseJson(c, updateProfileSchema);
  if (body instanceof Response) return body;
  const updated = await deps.repo.updateDisplayName(userId, body.displayName);
  return updated === null
    ? jsonError(404, "not_found", "User not found.")
    : jsonResponse(200, { profile: updated });
}

async function handleGetAvatar(c: Context<EdgeEnv>, deps: ProfileHandlerDeps): Promise<Response> {
  const userId = getOwnerId(c);
  const profile = await deps.repo.getById(userId);
  if (profile === null || profile.avatarKey === null || profile.avatarMimeType === null) {
    return jsonError(404, "not_found", "Avatar not found.");
  }
  const obj = await deps.storage.getObject(profile.avatarKey, MAX_LOGO_BYTES);
  if (obj === null) return jsonError(404, "not_found", "Avatar not found.");
  return new Response(obj.body as unknown as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": profile.avatarMimeType,
      "Content-Length": String(obj.contentLength),
      "Cross-Origin-Resource-Policy": "cross-origin",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Cache-Control": "private, max-age=300",
    },
  });
}

export function registerProfileRoutes(app: Hono<EdgeEnv>, deps: ProfileHandlerDeps): void {
  app.patch("/api/profile", (c) => handleUpdateDisplayName(c, deps));
  app.post("/api/profile/update-data", (c) => handleUpdateDisplayName(c, deps));
  app.post("/api/profile/change-password", async (c) => {
    const csrfRejection = checkBetterAuthCsrf(c, deps.appOrigin);
    if (csrfRejection !== null) return csrfRejection;
    const userId = getOwnerId(c);
    const body = parseJson(c, changePasswordSchema);
    if (body instanceof Response) return body;
    const ok = await deps.repo.changePassword(userId, body.currentPassword, body.newPassword);
    return ok
      ? jsonResponse(200, { changed: true })
      : jsonError(400, "invalid_credentials", "Current password is incorrect.");
  });
  app.put("/api/profile/avatar", (c) => handleUploadAvatar(c, deps));
  app.post("/api/profile/upload-avatar", (c) => handleUploadAvatarCompat(c, deps));
  app.get("/api/profile/avatar", (c) => handleGetAvatar(c, deps));
}
