import {
  containsBlockedReplayEvent,
  INGEST_MAX_BODY_BYTES,
  INGEST_TIMEOUT_MS,
  injectServerApiKey,
  isSameOriginIngestRequest,
  normalizeContentType,
  resolvePostHogOrigin,
  sanitizeIngestHeaders,
  validateIngestPath,
} from "./proxy-policy";

export interface IngestHandlerOptions {
  readonly env?: Record<string, string | undefined>;
  readonly fetchImpl?: typeof fetch;
}

export const INGEST_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
};

export function emptyIngestResponse(
  status: number,
  extra: Readonly<Record<string, string>> = {},
): Response {
  return new Response(null, { status, headers: { ...INGEST_SECURITY_HEADERS, ...extra } });
}

function readContentLength(headers: Headers): number | null {
  const raw = headers.get("content-length");
  if (raw === null || !/^\d+$/.test(raw.trim())) return null;
  const parsed = Number(raw.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

async function readBoundedBytes(request: Request, maxBytes: number): Promise<Uint8Array | null> {
  const declared = readContentLength(request.headers);
  if (declared !== null && declared > maxBytes) return null;
  if (request.body === null) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function parseJsonPayload(bytes: Uint8Array): { ok: true; value: unknown } | { ok: false } {
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    const isContainer = Array.isArray(value) || (typeof value === "object" && value !== null);
    return isContainer ? { ok: true, value } : { ok: false };
  } catch {
    return { ok: false };
  }
}

function resolveApiKey(env: Record<string, string | undefined>): string {
  return env.POSTHOG_KEY?.trim() || env.NEXT_PUBLIC_POSTHOG_KEY?.trim() || "";
}

async function forwardToPostHog(params: {
  readonly fetchImpl: typeof fetch;
  readonly origin: string;
  readonly cleanPath: string;
  readonly request: Request;
  readonly payload: unknown;
  readonly apiKey: string;
}): Promise<Response> {
  try {
    const upstream = await params.fetchImpl(`${params.origin}/${params.cleanPath}`, {
      method: "POST",
      headers: sanitizeIngestHeaders(params.request.headers),
      body: JSON.stringify(injectServerApiKey(params.payload, params.apiKey)),
      redirect: "manual",
      signal: AbortSignal.timeout(INGEST_TIMEOUT_MS),
    });
    await upstream.body?.cancel();
    if (!upstream.ok || (upstream.status >= 300 && upstream.status < 400)) {
      return emptyIngestResponse(502);
    }
    return emptyIngestResponse(204);
  } catch {
    return emptyIngestResponse(502);
  }
}

function validateIngestEnvelope(request: Request, segments: readonly string[]): string | Response {
  if (request.method !== "POST") return emptyIngestResponse(405, { Allow: "POST" });
  if (!isSameOriginIngestRequest(request)) return emptyIngestResponse(403);
  const cleanPath = validateIngestPath(segments);
  if (cleanPath === null) return emptyIngestResponse(404);
  const contentType = normalizeContentType(request.headers.get("content-type"));
  if (contentType !== "application/json" && contentType !== "text/plain") {
    return emptyIngestResponse(415);
  }
  return cleanPath;
}

export async function handleIngestRequest(
  request: Request,
  segments: readonly string[],
  options: IngestHandlerOptions = {},
): Promise<Response> {
  const pathOrErr = validateIngestEnvelope(request, segments);
  if (pathOrErr instanceof Response) return pathOrErr;
  let bytes: Uint8Array | null;
  try {
    bytes = await readBoundedBytes(request, INGEST_MAX_BODY_BYTES);
  } catch {
    return emptyIngestResponse(400);
  }
  if (bytes === null) return emptyIngestResponse(413);
  const parsed = parseJsonPayload(bytes);
  if (!parsed.ok || containsBlockedReplayEvent(parsed.value)) return emptyIngestResponse(400);

  const env = options.env ?? (process.env as Record<string, string | undefined>);
  const apiKey = resolveApiKey(env);
  if (apiKey.length === 0) return emptyIngestResponse(204);
  const origin = resolvePostHogOrigin(env);
  if (origin === null) return emptyIngestResponse(503);

  return forwardToPostHog({
    fetchImpl: options.fetchImpl ?? globalThis.fetch,
    origin,
    cleanPath: pathOrErr,
    request,
    payload: parsed.value,
    apiKey,
  });
}
