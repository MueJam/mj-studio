import { sha256Hex } from "../../auth/crypto";
import {
  presignR2Url,
  R2_DEFAULT_REGION,
  signR2RequestHeaders,
  validateR2EndpointOrigin,
} from "./sigv4";

const EMPTY_PAYLOAD_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const DEFAULT_R2_TIMEOUT_MS = 10_000;
const MAX_READ_ITERATIONS = 1_024;

export interface R2Config {
  readonly accountId: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly region?: string;
  readonly publicEndpointBase?: string;
  readonly requestTimeoutMs?: number;
}

export interface R2PresignedRequest {
  readonly url: string;
  readonly method: "PUT" | "GET";
  readonly expiresAtMs: number;
  readonly requiredHeaders: Readonly<Record<string, string>>;
}

export interface R2HeadResult {
  readonly contentLength: number;
  readonly contentType: string | null;
  readonly checksumSha256Base64: string | null;
  readonly etag: string | null;
}

export interface R2ObjectResult {
  readonly body: Uint8Array;
  readonly contentType: string;
  readonly contentLength: number;
}

export interface IR2StorageAdapter {
  presignPut(params: {
    readonly key: string;
    readonly contentType: string;
    readonly contentLength: number;
    readonly checksumSha256Base64: string;
    readonly ttlSec: number;
    readonly nowMs: number;
  }): Promise<R2PresignedRequest>;

  presignGet(params: {
    readonly key: string;
    readonly responseContentType?: string;
    readonly ttlSec: number;
    readonly nowMs: number;
  }): Promise<R2PresignedRequest>;

  headObject(key: string): Promise<R2HeadResult | null>;

  putObject(params: {
    readonly key: string;
    readonly bytes: Uint8Array;
    readonly contentType: string;
    readonly cacheControl?: string;
  }): Promise<void>;

  getObject(key: string, maxBytes: number): Promise<R2ObjectResult | null>;
  deleteObject(key: string): Promise<void>;
}

function resolveEndpointOrigin(config: R2Config): string {
  const raw = config.publicEndpointBase ?? `https://${config.accountId}.r2.cloudflarestorage.com`;
  return validateR2EndpointOrigin(raw);
}

async function cancelBody(response: Response): Promise<void> {
  if (response.body === null) return;
  try {
    await response.body.cancel();
  } catch {
    // Best-effort cancellation on rejected responses.
  }
}

function concatByteChunks(chunks: readonly Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function readStreamBounded(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (let i = 0; i < MAX_READ_ITERATIONS; i++) {
    const step = await reader.read();
    if (step.done) return concatByteChunks(chunks, total);
    total += step.value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error(`R2 object exceeds maxBytes (${maxBytes}).`);
    }
    chunks.push(step.value);
  }
  await reader.cancel();
  throw new Error("R2 object read exceeded iteration bound.");
}

async function readBoundedBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  const body = response.body;
  if (body === null) return new Uint8Array(0);
  const reader = body.getReader();
  try {
    return await readStreamBounded(reader, maxBytes);
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Lock may already be released.
    }
  }
}

/**
 * Pure-WebCrypto S3-compatible Cloudflare R2 adapter (`REQ-SEC-03`, zero `@aws-sdk` deps).
 * NOTE: Cloudflare R2's S3 `GetObject` API does NOT support `response-cross-origin-resource-policy`;
 * production deployments serving `/studio/*` (`COEP: require-corp`) MUST attach an R2 custom-domain
 * Transform Rule injecting `Cross-Origin-Resource-Policy: cross-origin` + `Access-Control-Allow-Origin`.
 */
export function createS3R2Adapter(
  config: R2Config,
  fetchImpl: typeof fetch = fetch,
  nowFn: () => number = () => Date.now(),
): IR2StorageAdapter {
  const endpointOrigin = resolveEndpointOrigin(config);
  const timeoutMs = config.requestTimeoutMs ?? DEFAULT_R2_TIMEOUT_MS;
  const credentials = {
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region: config.region ?? R2_DEFAULT_REGION,
  };

  return {
    async presignPut(params) {
      const requiredHeaders: Record<string, string> = {
        "content-type": params.contentType,
        "content-length": String(params.contentLength),
        "x-amz-checksum-sha256": params.checksumSha256Base64,
      };
      const url = await presignR2Url({
        method: "PUT",
        endpointOrigin,
        bucket: config.bucket,
        key: params.key,
        credentials,
        nowMs: params.nowMs,
        expiresSec: params.ttlSec,
        signedHeaders: requiredHeaders,
      });
      return {
        url,
        method: "PUT",
        expiresAtMs: params.nowMs + params.ttlSec * 1_000,
        requiredHeaders,
      };
    },

    async presignGet(params) {
      const extraQueryParams: Record<string, string> = {
        "response-cache-control": "private, max-age=300",
      };
      if (params.responseContentType !== undefined) {
        extraQueryParams["response-content-type"] = params.responseContentType;
      }
      const url = await presignR2Url({
        method: "GET",
        endpointOrigin,
        bucket: config.bucket,
        key: params.key,
        credentials,
        nowMs: params.nowMs,
        expiresSec: params.ttlSec,
        extraQueryParams,
      });
      return {
        url,
        method: "GET",
        expiresAtMs: params.nowMs + params.ttlSec * 1_000,
        requiredHeaders: {},
      };
    },

    async headObject(key) {
      // R2 omits `x-amz-checksum-sha256` from HeadObject unless `x-amz-checksum-mode: ENABLED` is sent and signed.
      const signed = await signR2RequestHeaders({
        method: "HEAD",
        endpointOrigin,
        bucket: config.bucket,
        key,
        credentials,
        nowMs: nowFn(),
        payloadHashHex: EMPTY_PAYLOAD_SHA256,
        headers: { "x-amz-checksum-mode": "ENABLED" },
      });
      const res = await fetchImpl(signed.url, {
        method: "HEAD",
        headers: signed.headers,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`R2 HEAD failed with status ${res.status}.`);
      const lenRaw = res.headers.get("content-length") ?? "0";
      const contentLength = Number(lenRaw);
      if (!Number.isSafeInteger(contentLength) || contentLength < 0) {
        throw new Error("R2 HEAD returned invalid content-length.");
      }
      return {
        contentLength,
        contentType: res.headers.get("content-type"),
        checksumSha256Base64: res.headers.get("x-amz-checksum-sha256"),
        etag: res.headers.get("etag"),
      };
    },

    async putObject(params) {
      const payloadHashHex = await sha256Hex(params.bytes);
      const headers: Record<string, string> = {
        "content-type": params.contentType,
        "content-length": String(params.bytes.byteLength),
      };
      if (params.cacheControl !== undefined) headers["cache-control"] = params.cacheControl;
      const signed = await signR2RequestHeaders({
        method: "PUT",
        endpointOrigin,
        bucket: config.bucket,
        key: params.key,
        credentials,
        nowMs: nowFn(),
        payloadHashHex,
        headers,
      });
      const res = await fetchImpl(signed.url, {
        method: "PUT",
        headers: signed.headers,
        body: params.bytes as unknown as BodyInit,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        await cancelBody(res);
        throw new Error(`R2 PUT failed with status ${res.status}.`);
      }
    },

    async getObject(key, maxBytes) {
      const signed = await signR2RequestHeaders({
        method: "GET",
        endpointOrigin,
        bucket: config.bucket,
        key,
        credentials,
        nowMs: nowFn(),
        payloadHashHex: EMPTY_PAYLOAD_SHA256,
      });
      const res = await fetchImpl(signed.url, {
        method: "GET",
        headers: signed.headers,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 404) {
        await cancelBody(res);
        return null;
      }
      if (!res.ok) {
        await cancelBody(res);
        throw new Error(`R2 GET failed with status ${res.status}.`);
      }
      const lenHeader = res.headers.get("content-length");
      if (lenHeader !== null && Number(lenHeader) > maxBytes) {
        await cancelBody(res);
        throw new Error(`R2 object exceeds maxBytes (${maxBytes}).`);
      }
      const body = await readBoundedBytes(res, maxBytes);
      return {
        body,
        contentType: res.headers.get("content-type") ?? "application/octet-stream",
        contentLength: body.byteLength,
      };
    },

    async deleteObject(key) {
      const signed = await signR2RequestHeaders({
        method: "DELETE",
        endpointOrigin,
        bucket: config.bucket,
        key,
        credentials,
        nowMs: nowFn(),
        payloadHashHex: EMPTY_PAYLOAD_SHA256,
      });
      const res = await fetchImpl(signed.url, {
        method: "DELETE",
        headers: signed.headers,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok && res.status !== 404) {
        await cancelBody(res);
        throw new Error(`R2 DELETE failed with status ${res.status}.`);
      }
    },
  };
}
