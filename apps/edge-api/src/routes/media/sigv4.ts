import { containsControlCharacter, sha256Hex, utf8Encode } from "../../auth/crypto";

const IPV4_LITERAL_REGEX = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const NUMERIC_HOST_REGEX = /^(?:\d+|0x[0-9a-f]+)$/i;

function isIpLiteral(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host.startsWith("[") || host.includes(":")) return true;
  return IPV4_LITERAL_REGEX.test(host) || NUMERIC_HOST_REGEX.test(host);
}

export const S3_SIGV4_ALGORITHM = "AWS4-HMAC-SHA256";
export const WASABI_DEFAULT_REGION = "eu-south-1";
export const S3_SERVICE = "s3";
export const MIN_PRESIGN_TTL_SEC = 1;
export const MAX_PRESIGN_TTL_SEC = 604_800;

export interface SigV4Credentials {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly region?: string;
}

export interface SigV4PresignInput {
  readonly method: "PUT" | "GET" | "HEAD" | "DELETE";
  readonly endpointOrigin: string;
  readonly bucket: string;
  readonly key: string;
  readonly credentials: SigV4Credentials;
  readonly nowMs: number;
  readonly expiresSec: number;
  readonly signedHeaders?: Readonly<Record<string, string>>;
  readonly extraQueryParams?: Readonly<Record<string, string>>;
}

export interface SigV4HeaderSignInput {
  readonly method: "PUT" | "GET" | "HEAD" | "DELETE";
  readonly endpointOrigin: string;
  readonly bucket: string;
  readonly key: string;
  readonly credentials: SigV4Credentials;
  readonly nowMs: number;
  readonly payloadHashHex: string;
  readonly headers?: Readonly<Record<string, string>>;
}

/** Strict RFC 3986 percent-encoding (encodes `! ' ( ) *` and spaces as `%20`, never `+`). */
export function rfc3986Encode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** Validates an S3-compatible endpoint origin (HTTPS only, no credentials, no IP literals, no path/query). */
export function validateS3EndpointOrigin(rawOrigin: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawOrigin);
  } catch {
    throw new Error("S3 endpoint origin is not a valid URL.");
  }
  if (parsed.protocol !== "https:") throw new Error("S3 endpoint must use HTTPS.");
  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error("S3 endpoint must not include embedded credentials.");
  }
  if (parsed.pathname !== "/" || parsed.search !== "" || parsed.hash !== "") {
    throw new Error("S3 endpoint must be a bare origin without path, query, or hash.");
  }
  if (isIpLiteral(parsed.hostname)) {
    throw new Error("S3 endpoint must not be an IP literal.");
  }
  return parsed.origin;
}

export function encodeCanonicalUri(bucket: string, key: string): string {
  if (bucket.length === 0 || bucket.includes("/") || containsControlCharacter(bucket)) {
    throw new Error("Invalid R2 bucket name.");
  }
  if (
    key.length === 0 ||
    key.startsWith("/") ||
    key.includes("\\") ||
    containsControlCharacter(key)
  ) {
    throw new Error("Invalid R2 object key.");
  }
  const segments = key.split("/");
  for (const segment of segments) {
    if (segment.length === 0 || segment === "." || segment === "..") {
      throw new Error("R2 object key contains forbidden path segment.");
    }
  }
  return `/${rfc3986Encode(bucket)}/${segments.map(rfc3986Encode).join("/")}`;
}

export function formatAmzDate(nowMs: number): {
  readonly amzDate: string;
  readonly dateStamp: string;
} {
  const iso = new Date(nowMs).toISOString();
  const compact = iso.replace(/[:-]|\.\d{3}/g, "");
  return { amzDate: compact, dateStamp: compact.slice(0, 8) };
}

function normalizeAndSortHeaders(
  host: string,
  headers: Readonly<Record<string, string>>,
): {
  readonly canonicalHeaders: string;
  readonly signedHeaders: string;
} {
  const lower = new Map<string, string>();
  lower.set("host", host.toLowerCase());
  for (const [rawKey, rawValue] of Object.entries(headers)) {
    const key = rawKey.trim().toLowerCase();
    const val = rawValue.trim().replace(/\s+/g, " ");
    if (key.length > 0) lower.set(key, val);
  }
  const sortedKeys = Array.from(lower.keys()).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${lower.get(k) ?? ""}\n`).join("");
  return { canonicalHeaders, signedHeaders: sortedKeys.join(";") };
}

function compareQueryPairs(a: readonly [string, string], b: readonly [string, string]): number {
  if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
  if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1;
  return 0;
}

function buildCanonicalQueryString(params: ReadonlyArray<readonly [string, string]>): string {
  return params
    .map(([k, v]) => [rfc3986Encode(k), rfc3986Encode(v)] as const)
    .sort(compareQueryPairs)
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacSha256(key: Uint8Array, message: string): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, utf8Encode(message) as BufferSource);
  return new Uint8Array(sig);
}

async function deriveSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
): Promise<Uint8Array> {
  const kDate = await hmacSha256(utf8Encode(`AWS4${secretAccessKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, S3_SERVICE);
  return hmacSha256(kService, "aws4_request");
}

/** Pure-WebCrypto AWS SigV4 query-string presigner (RFC 3986 sorted params, `UNSIGNED-PAYLOAD`). */
export async function presignS3Url(input: SigV4PresignInput): Promise<string> {
  const origin = validateS3EndpointOrigin(input.endpointOrigin);
  const parsedOrigin = new URL(origin);
  const region = input.credentials.region ?? WASABI_DEFAULT_REGION;
  const expiresSec = Math.min(
    MAX_PRESIGN_TTL_SEC,
    Math.max(MIN_PRESIGN_TTL_SEC, Math.floor(input.expiresSec)),
  );
  const canonicalUri = encodeCanonicalUri(input.bucket, input.key);
  const { amzDate, dateStamp } = formatAmzDate(input.nowMs);
  const credentialScope = `${dateStamp}/${region}/${S3_SERVICE}/aws4_request`;
  const { canonicalHeaders, signedHeaders } = normalizeAndSortHeaders(
    parsedOrigin.host,
    input.signedHeaders ?? {},
  );

  const queryPairs: Array<[string, string]> = [
    ["X-Amz-Algorithm", S3_SIGV4_ALGORITHM],
    ["X-Amz-Credential", `${input.credentials.accessKeyId}/${credentialScope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expiresSec)],
    ["X-Amz-SignedHeaders", signedHeaders],
  ];
  if (input.extraQueryParams !== undefined) {
    for (const [k, v] of Object.entries(input.extraQueryParams)) {
      queryPairs.push([k, v]);
    }
  }
  const canonicalQuery = buildCanonicalQueryString(queryPairs);
  const canonicalRequest = [
    input.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    S3_SIGV4_ALGORITHM,
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");
  const signingKey = await deriveSigningKey(input.credentials.secretAccessKey, dateStamp, region);
  const signature = toHex(await hmacSha256(signingKey, stringToSign));
  return `${origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** Signs an S3-compatible HTTP request using AWS SigV4 `Authorization` header. */
export async function signS3RequestHeaders(
  input: SigV4HeaderSignInput,
): Promise<{ readonly url: string; readonly headers: Record<string, string> }> {
  const origin = validateS3EndpointOrigin(input.endpointOrigin);
  const parsedOrigin = new URL(origin);
  const region = input.credentials.region ?? WASABI_DEFAULT_REGION;
  const canonicalUri = encodeCanonicalUri(input.bucket, input.key);
  const { amzDate, dateStamp } = formatAmzDate(input.nowMs);
  const credentialScope = `${dateStamp}/${region}/${S3_SERVICE}/aws4_request`;

  const reqHeaders: Record<string, string> = {
    ...(input.headers ?? {}),
    "x-amz-date": amzDate,
    "x-amz-content-sha256": input.payloadHashHex,
  };
  const { canonicalHeaders, signedHeaders } = normalizeAndSortHeaders(
    parsedOrigin.host,
    reqHeaders,
  );
  const canonicalRequest = [
    input.method,
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    input.payloadHashHex,
  ].join("\n");
  const stringToSign = [
    S3_SIGV4_ALGORITHM,
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");
  const signingKey = await deriveSigningKey(input.credentials.secretAccessKey, dateStamp, region);
  const signature = toHex(await hmacSha256(signingKey, stringToSign));
  reqHeaders.Authorization = `${S3_SIGV4_ALGORITHM} Credential=${input.credentials.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return { url: `${origin}${canonicalUri}`, headers: reqHeaders };
}
