import { containsControlCharacter, sha256Hex } from "../../auth/crypto";
import {
  presignS3Url,
  signS3RequestHeaders,
  validateS3EndpointOrigin,
  WASABI_DEFAULT_REGION,
} from "./sigv4";

const EMPTY_PAYLOAD_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const DEFAULT_WASABI_TIMEOUT_MS = 10_000;
const MAX_READ_ITERATIONS = 1_024;
const WASABI_REGION_REGEX = /^[a-z]{2}-[a-z]+-\d+$/;

export const WASABI_DEFAULT_ENDPOINT = `https://s3.${WASABI_DEFAULT_REGION}.wasabisys.com`;

export interface WasabiConfig {
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly region?: string;
  readonly endpointOrigin?: string;
  readonly requestTimeoutMs?: number;
}

export class WasabiConfigError extends Error {
  readonly variableName: string;

  constructor(message: string, variableName: string) {
    super(message);
    this.name = "WasabiConfigError";
    this.variableName = variableName;
  }
}

export interface StoragePresignedRequest {
  readonly url: string;
  readonly method: "PUT" | "GET";
  readonly expiresAtMs: number;
  readonly requiredHeaders: Readonly<Record<string, string>>;
}

export interface StorageHeadResult {
  readonly contentLength: number;
  readonly contentType: string | null;
  readonly checksumSha256Base64: string | null;
  readonly etag: string | null;
}

export interface StorageObjectResult {
  readonly body: Uint8Array;
  readonly contentType: string;
  readonly contentLength: number;
}

export interface IObjectStorageAdapter {
  presignPut(params: {
    readonly key: string;
    readonly contentType: string;
    readonly contentLength: number;
    readonly checksumSha256Base64: string;
    readonly ttlSec: number;
    readonly nowMs: number;
  }): Promise<StoragePresignedRequest>;

  presignGet(params: {
    readonly key: string;
    readonly responseContentType?: string;
    readonly ttlSec: number;
    readonly nowMs: number;
  }): Promise<StoragePresignedRequest>;

  headObject(key: string): Promise<StorageHeadResult | null>;

  putObject(params: {
    readonly key: string;
    readonly bytes: Uint8Array;
    readonly contentType: string;
    readonly cacheControl?: string;
  }): Promise<void>;

  getObject(key: string, maxBytes: number): Promise<StorageObjectResult | null>;
  deleteObject(key: string): Promise<void>;
}

function readRequiredEnv(env: Record<string, string | undefined>, name: string): string {
  const value = env[name]?.trim() ?? "";
  if (value.length === 0) throw new WasabiConfigError(`${name} is required.`, name);
  if (value.length > 512 || containsControlCharacter(value) || /\s/.test(value)) {
    throw new WasabiConfigError(`${name} is malformed.`, name);
  }
  return value;
}

export function loadWasabiConfig(env: Record<string, string | undefined>): WasabiConfig {
  const region = env.WASABI_REGION?.trim() || WASABI_DEFAULT_REGION;
  if (!WASABI_REGION_REGEX.test(region)) {
    throw new WasabiConfigError(
      "WASABI_REGION must be a valid AWS/Wasabi region.",
      "WASABI_REGION",
    );
  }
  const rawEndpoint = env.WASABI_ENDPOINT?.trim() || `https://s3.${region}.wasabisys.com`;
  let endpointOrigin: string;
  try {
    endpointOrigin = validateS3EndpointOrigin(rawEndpoint);
  } catch (err) {
    throw new WasabiConfigError(
      err instanceof Error ? err.message : "WASABI_ENDPOINT is invalid.",
      "WASABI_ENDPOINT",
    );
  }
  return {
    bucket: readRequiredEnv(env, "WASABI_BUCKET"),
    accessKeyId: readRequiredEnv(env, "WASABI_ACCESS_KEY_ID"),
    secretAccessKey: readRequiredEnv(env, "WASABI_SECRET_ACCESS_KEY"),
    region,
    endpointOrigin,
  };
}

function resolveEndpointOrigin(config: WasabiConfig): string {
  const region = config.region ?? WASABI_DEFAULT_REGION;
  const raw = config.endpointOrigin ?? `https://s3.${region}.wasabisys.com`;
  return validateS3EndpointOrigin(raw);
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
      throw new Error(`Wasabi object exceeds maxBytes (${maxBytes}).`);
    }
    chunks.push(step.value);
  }
  await reader.cancel();
  throw new Error("Wasabi object read exceeded iteration bound.");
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
 * Pure-WebCrypto S3-compatible Wasabi storage adapter (`ADR-0010`, zero `@aws-sdk` deps).
 * Serve objects under `/studio/*` (`COEP: require-corp`) via `/api/asset-proxy/:assetId`
 * or a CDN Transform Rule injecting `Cross-Origin-Resource-Policy: cross-origin`.
 */
export function createWasabiStorageAdapter(
  config: WasabiConfig,
  fetchImpl: typeof fetch = fetch,
  nowFn: () => number = () => Date.now(),
): IObjectStorageAdapter {
  const endpointOrigin = resolveEndpointOrigin(config);
  const timeoutMs = config.requestTimeoutMs ?? DEFAULT_WASABI_TIMEOUT_MS;
  const credentials = {
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region: config.region ?? WASABI_DEFAULT_REGION,
  };

  return {
    async presignPut(params) {
      const requiredHeaders: Record<string, string> = {
        "content-type": params.contentType,
        "content-length": String(params.contentLength),
        "x-amz-checksum-sha256": params.checksumSha256Base64,
      };
      const url = await presignS3Url({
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
      const url = await presignS3Url({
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
      // Request checksum mode explicitly so S3-compatible providers return x-amz-checksum-sha256.
      const signed = await signS3RequestHeaders({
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
      if (!res.ok) throw new Error(`Wasabi HEAD failed with status ${res.status}.`);
      const lenRaw = res.headers.get("content-length") ?? "0";
      const contentLength = Number(lenRaw);
      if (!Number.isSafeInteger(contentLength) || contentLength < 0) {
        throw new Error("Wasabi HEAD returned invalid content-length.");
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
      const signed = await signS3RequestHeaders({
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
        throw new Error(`Wasabi PUT failed with status ${res.status}.`);
      }
    },

    async getObject(key, maxBytes) {
      const signed = await signS3RequestHeaders({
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
        throw new Error(`Wasabi GET failed with status ${res.status}.`);
      }
      const lenHeader = res.headers.get("content-length");
      if (lenHeader !== null && Number(lenHeader) > maxBytes) {
        await cancelBody(res);
        throw new Error(`Wasabi object exceeds maxBytes (${maxBytes}).`);
      }
      const body = await readBoundedBytes(res, maxBytes);
      return {
        body,
        contentType: res.headers.get("content-type") ?? "application/octet-stream",
        contentLength: body.byteLength,
      };
    },

    async deleteObject(key) {
      const signed = await signS3RequestHeaders({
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
        throw new Error(`Wasabi DELETE failed with status ${res.status}.`);
      }
    },
  };
}
