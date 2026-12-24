import type { Context } from "hono";
import type { z } from "zod";
import { utf8Decode } from "../../auth/crypto";
import { jsonError } from "../../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../../middleware/json-body-limit";
import type { EdgeEnv } from "../../middleware/types";

export const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export function parseJsonBody<T>(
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
    return jsonError(400, "invalid_request", "Request body is invalid.");
  }
  return parsed.data;
}

export function parsePagination(c: Context<EdgeEnv>): { limit: number; offset: number } {
  const rawLimit = Number(c.req.query("limit") ?? "25");
  const rawOffset = Number(c.req.query("offset") ?? "0");
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.trunc(rawLimit)), 100) : 25;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0;
  return { limit, offset };
}
