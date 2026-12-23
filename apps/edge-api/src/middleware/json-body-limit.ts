import type { Context, MiddlewareHandler } from "hono";
import { HttpError, jsonError } from "./http-errors";
import { type EdgeEnv, getCanonicalPath, isApiPath } from "./types";

export const MAX_REQUEST_BODY_BYTES = 256 * 1024;
export const MAX_JSON_BODY_BYTES = MAX_REQUEST_BODY_BYTES;
const MAX_BODY_READ_ITERATIONS = 8_192;
const JSON_CONTENT_TYPE_PATTERN = /^application\/(?:json|[a-z0-9!#$&^_.+-]+\+json)$/;

export function isJsonContentType(rawHeader: string | undefined): boolean {
  if (rawHeader === undefined) return false;
  const essence = rawHeader.split(";")[0]?.trim().toLowerCase() ?? "";
  return JSON_CONTENT_TYPE_PATTERN.test(essence);
}

export function createRequestBodyLimit(
  maxBytes: number = MAX_REQUEST_BODY_BYTES,
): MiddlewareHandler<EdgeEnv> {
  if (!Number.isInteger(maxBytes) || maxBytes <= 0) {
    throw new Error("Request body limit must be a positive integer.");
  }
  return async (c, next) => {
    const pathname = getCanonicalPath(c);
    if (pathname === null) return jsonError(400, "invalid_path", "Request path is invalid.");
    if (!isApiPath(pathname)) {
      await next();
      return undefined;
    }
    const rejection = await enforceRequestBody(c, maxBytes);
    if (rejection !== null) return rejection;
    await next();
    return undefined;
  };
}

export function createJsonBodyLimit(
  maxBytes: number = MAX_JSON_BODY_BYTES,
): MiddlewareHandler<EdgeEnv> {
  return createRequestBodyLimit(maxBytes);
}

async function enforceRequestBody(c: Context<EdgeEnv>, maxBytes: number): Promise<Response | null> {
  const rawRequest = c.req.raw;
  const declaredLength = parseContentLength(c.req.header("content-length"));
  if (declaredLength === "invalid") {
    return jsonError(400, "invalid_content_length", "Content-Length header is invalid.");
  }
  if (typeof declaredLength === "number" && declaredLength > maxBytes) {
    await cancelBody(rawRequest);
    return payloadTooLarge(maxBytes);
  }
  if (isBodylessMethod(rawRequest.method) && rawRequest.body === null) {
    c.set("validatedJsonBytes", new Uint8Array(0));
    return null;
  }
  const readResult = await readBoundedRequestBody(rawRequest, maxBytes);
  if (readResult.status === "too_large") return payloadTooLarge(maxBytes);
  if (readResult.status === "unreadable") {
    return jsonError(400, "invalid_body", "Request body could not be read.");
  }
  storeValidatedBody(c, rawRequest, readResult.bytes, readResult.hadBody);
  return null;
}

function isBodylessMethod(method: string): boolean {
  return method === "GET" || method === "HEAD";
}

function storeValidatedBody(
  c: Context<EdgeEnv>,
  rawRequest: Request,
  bytes: Uint8Array,
  hadBody: boolean,
): void {
  // Captured raw bytes back both the 256 KiB cap and owner-field guard for all
  // content types, because Hono `c.req.json()` parses regardless of Content-Type.
  c.set("validatedJsonBytes", bytes);
  if (isBodylessMethod(rawRequest.method) || !hadBody) return;
  const body = bytes.byteLength > 0 ? (bytes as unknown as BodyInit) : null;
  (c.req as { raw: Request }).raw = new Request(rawRequest, { body });
}

function parseContentLength(rawHeader: string | undefined): number | "invalid" | null {
  if (rawHeader === undefined) return null;
  const trimmed = rawHeader.trim();
  if (!/^\d+$/.test(trimmed)) return "invalid";
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : "invalid";
}

async function cancelBody(request: Request): Promise<void> {
  if (request.body === null) return;
  try {
    await request.body.cancel();
  } catch {
    // Rejected bodies are best-effort canceled; the response must still return 413.
  }
}

function payloadTooLarge(maxBytes: number): Response {
  return jsonError(413, "payload_too_large", `Request body exceeds the ${maxBytes} byte limit.`);
}

type ReadBodyResult =
  | { readonly status: "ok"; readonly bytes: Uint8Array; readonly hadBody: boolean }
  | { readonly status: "too_large" }
  | { readonly status: "unreadable" };

async function readBoundedRequestBody(request: Request, maxBytes: number): Promise<ReadBodyResult> {
  const body = request.body;
  if (body === null) return { status: "ok", bytes: new Uint8Array(0), hadBody: false };
  const reader = body.getReader();
  try {
    const outcome = await readStreamBounded(reader, maxBytes);
    if (outcome.status === "too_large") await cancelReader(reader);
    return outcome;
  } finally {
    releaseReaderLock(reader);
  }
}

async function readStreamBounded(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number,
): Promise<ReadBodyResult | { readonly status: "unreadable" }> {
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for (let iteration = 0; iteration < MAX_BODY_READ_ITERATIONS; iteration++) {
    const step = await readChunk(reader);
    if (step === null) return { status: "unreadable" };
    if (step.done) {
      return { status: "ok", bytes: concatChunks(chunks, totalBytes), hadBody: true };
    }
    totalBytes += step.value.byteLength;
    if (totalBytes > maxBytes) return { status: "too_large" };
    chunks.push(step.value);
  }
  return { status: "too_large" };
}

function releaseReaderLock(reader: ReadableStreamDefaultReader<Uint8Array>): void {
  try {
    reader.releaseLock();
  } catch {
    // Lock may already be released after cancellation.
  }
}

async function readChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<ReadableStreamReadResult<Uint8Array> | null> {
  try {
    return await reader.read();
  } catch {
    return null;
  }
}

async function cancelReader(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  try {
    await reader.cancel();
  } catch {
    // Ignore cancel failures on an already-errored stream.
  }
}

function concatChunks(chunks: readonly Uint8Array[], totalBytes: number): Uint8Array {
  const output = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

export function getValidatedBodyBytes(c: Context<EdgeEnv>): Uint8Array {
  const bytes = c.get("validatedJsonBytes") as Uint8Array | undefined;
  if (bytes === undefined) {
    throw new HttpError(400, "invalid_body", "Request body was not validated by middleware.");
  }
  return bytes;
}

export function getValidatedJsonBytes(c: Context<EdgeEnv>): Uint8Array {
  return getValidatedBodyBytes(c);
}

export function getValidatedJsonBody<T>(c: Context<EdgeEnv>): T {
  const bytes = getValidatedBodyBytes(c);
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    throw new HttpError(400, "invalid_json", "Request body is not valid JSON.");
  }
}
