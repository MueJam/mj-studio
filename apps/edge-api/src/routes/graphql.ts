import type { Context, Hono } from "hono";
import { z } from "zod";
import { type AccessTokenClaims, verifyAccessToken } from "../auth/access-token";
import { ACCESS_COOKIE_NAME, readCookieStrict } from "../auth/cookies";
import { encodeBase64Url, utf8Decode, utf8Encode } from "../auth/crypto";
import { jsonError } from "../middleware/http-errors";
import {
  getValidatedBodyBytes,
  isJsonContentType,
  MAX_REQUEST_BODY_BYTES,
} from "../middleware/json-body-limit";
import type { EdgeEnv } from "../middleware/types";

export const MAX_GRAPHQL_DEPTH = 6;
export const DEFAULT_HASURA_JWT_TTL_SEC = 300;
const HASURA_REQUEST_TIMEOUT_MS = 10_000;
const MAX_HASURA_RESPONSE_BYTES = 1024 * 1024;
const INTROSPECTION_REGEX = /\b__(?:schema|type)\b/;

export const PUBLIC_RECIPE_OPERATIONS = new Set([
  "ListPublishedRecipes",
  "GetPublishedRecipeBySlug",
]);

export const AUTHENTICATED_GRAPHQL_OPERATIONS = new Set([
  ...PUBLIC_RECIPE_OPERATIONS,
  "ListMyRecipes",
  "ListMyProjects",
  "GetProjectById",
  "GetBillingSummary",
  "GetCreditLedger",
]);

export const GRAPHQL_PUBLIC_ROUTES = [
  { method: "POST", path: "/api/graphql", kind: "custom" },
] as const;

const graphqlRequestSchema = z
  .object({
    operationName: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/),
    query: z.string().min(1).max(32_768),
    variables: z.record(z.unknown()).optional(),
  })
  .strict();

type GraphqlPayload = z.infer<typeof graphqlRequestSchema>;

export type HasuraSessionResolver = (
  headers: Headers,
) => Promise<{ readonly sub: string; readonly sid: string } | null>;

export interface GraphqlProxyConfig {
  readonly hasuraEndpoint: string;
  readonly hasuraJwtSecret: string;
  readonly accessTokenSigningKey?: Uint8Array;
  readonly resolveSession?: HasuraSessionResolver;
  readonly jwtTtlSec?: number;
  readonly fetchImpl?: typeof fetch;
  readonly nowFn?: () => number;
  readonly allowedAuthenticatedOps?: ReadonlySet<string>;
}

/** Validates the Hasura endpoint URL (HTTPS only, no embedded credentials). */
export function validateHasuraEndpoint(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("HASURA_ENDPOINT must be a valid URL.");
  }
  if (parsed.protocol !== "https:") throw new Error("HASURA_ENDPOINT must use HTTPS.");
  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error("HASURA_ENDPOINT must not contain embedded credentials.");
  }
  return parsed.href;
}

function skipBlockString(query: string, start: number): number {
  let i = start + 3;
  while (i < query.length) {
    if (query[i] === "\\" && query.startsWith('"""', i + 1)) {
      i += 4;
      continue;
    }
    if (query.startsWith('"""', i)) return i + 3;
    i++;
  }
  return -1;
}

function skipDoubleQuotedString(query: string, start: number): number {
  if (query.startsWith('"""', start)) return skipBlockString(query, start);
  let i = start + 1;
  while (i < query.length) {
    if (query[i] === "\\") {
      i += 2;
      continue;
    }
    if (query[i] === '"') return i + 1;
    i++;
  }
  return -1;
}

function skipLineComment(query: string, start: number): number {
  let i = start;
  while (i < query.length && query[i] !== "\n") i++;
  return i;
}

function advanceNonToken(query: string, index: number): number | null {
  const ch = query[index];
  if (ch === "#") return skipLineComment(query, index);
  if (ch === '"') return skipDoubleQuotedString(query, index);
  return null;
}

function applyBraceDelta(
  ch: string | undefined,
  state: { depth: number; maxDepth: number },
): boolean {
  if (ch === "{") {
    state.depth++;
    state.maxDepth = Math.max(state.maxDepth, state.depth);
    return true;
  }
  if (ch === "}") {
    state.depth--;
    return state.depth >= 0;
  }
  return true;
}

/**
 * Iterative GraphQL brace-depth scanner ignoring comments and string literals.
 * Returns `-1` on unbalanced braces or unterminated strings.
 */
export function measureGraphqlDepth(query: string): number {
  const state = { depth: 0, maxDepth: 0 };
  let i = 0;
  while (i < query.length) {
    const skipped = advanceNonToken(query, i);
    if (skipped !== null) {
      if (skipped < 0) return -1;
      i = skipped;
      continue;
    }
    if (!applyBraceDelta(query[i], state)) return -1;
    i++;
  }
  return state.depth === 0 ? state.maxDepth : -1;
}

/** Mints a short-lived HS256 JWT carrying Hasura row-level claims (zero admin secret). */
export async function mintHasuraJwt(params: {
  readonly userId: string;
  readonly secret: string;
  readonly nowMs: number;
  readonly ttlSec?: number;
}): Promise<string> {
  if (params.secret.length < 32) {
    throw new Error("HASURA_JWT_SECRET must be at least 32 characters.");
  }
  const iat = Math.floor(params.nowMs / 1_000);
  const exp = iat + (params.ttlSec ?? DEFAULT_HASURA_JWT_TTL_SEC);
  const header = encodeBase64Url(utf8Encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = encodeBase64Url(
    utf8Encode(
      JSON.stringify({
        sub: params.userId,
        iat,
        exp,
        "https://hasura.io/jwt/claims": {
          "x-hasura-allowed-roles": ["user"],
          "x-hasura-default-role": "user",
          "x-hasura-user-id": params.userId,
        },
      }),
    ),
  );
  const signingInput = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    "raw",
    utf8Encode(params.secret) as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, utf8Encode(signingInput) as BufferSource),
  );
  return `${signingInput}.${encodeBase64Url(sig)}`;
}

async function readBoundedGraphqlBytes(c: Context<EdgeEnv>): Promise<Uint8Array | Response> {
  if (!isJsonContentType(c.req.header("content-type"))) {
    return jsonError(415, "unsupported_media_type", "Expected application/json body.");
  }
  let rawBytes: Uint8Array;
  try {
    rawBytes = getValidatedBodyBytes(c);
  } catch {
    const ab = await c.req.raw.arrayBuffer();
    if (ab.byteLength > MAX_REQUEST_BODY_BYTES) {
      return jsonError(413, "payload_too_large", "GraphQL body exceeds 256 KiB limit.");
    }
    rawBytes = new Uint8Array(ab);
  }
  if (rawBytes.byteLength > MAX_REQUEST_BODY_BYTES) {
    return jsonError(413, "payload_too_large", "GraphQL body exceeds 256 KiB limit.");
  }
  return rawBytes;
}

function parseAndGuardGraphqlPayload(rawBytes: Uint8Array): GraphqlPayload | Response {
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(utf8Decode(rawBytes));
  } catch {
    return jsonError(400, "invalid_json", "GraphQL request body is not valid JSON.");
  }
  const parsed = graphqlRequestSchema.safeParse(rawJson);
  if (!parsed.success) {
    return jsonError(400, "invalid_request", "GraphQL request payload is invalid.");
  }
  if (INTROSPECTION_REGEX.test(parsed.data.query)) {
    return jsonError(403, "introspection_forbidden", "GraphQL introspection is disabled.");
  }
  const depth = measureGraphqlDepth(parsed.data.query);
  if (depth <= 0 || depth > MAX_GRAPHQL_DEPTH) {
    return jsonError(
      400,
      "query_depth_exceeded",
      `GraphQL depth must be between 1 and ${MAX_GRAPHQL_DEPTH}.`,
    );
  }
  return parsed.data;
}

async function resolveRequestAuth(
  c: Context<EdgeEnv>,
  config: GraphqlProxyConfig,
): Promise<AccessTokenClaims | undefined> {
  const existing = c.get("auth") as AccessTokenClaims | undefined;
  if (existing !== undefined) return existing;
  const nowMs = config.nowFn !== undefined ? config.nowFn() : Date.now();
  if (config.resolveSession !== undefined) {
    const session = await config.resolveSession(c.req.raw.headers);
    if (session !== null) {
      const nowSec = Math.floor(nowMs / 1_000);
      return { sub: session.sub, sid: session.sid, iatSec: nowSec, expSec: nowSec + 300 };
    }
  }
  if (config.accessTokenSigningKey === undefined) return undefined;
  const cookieResult = readCookieStrict(c.req.header("cookie"), ACCESS_COOKIE_NAME);
  if (cookieResult.status !== "ok") return undefined;
  return (
    (await verifyAccessToken(cookieResult.value, config.accessTokenSigningKey, nowMs)) ?? undefined
  );
}

function checkOperationAccess(
  auth: AccessTokenClaims | undefined,
  operationName: string,
  config: GraphqlProxyConfig,
): Response | null {
  if (auth === undefined) {
    return PUBLIC_RECIPE_OPERATIONS.has(operationName)
      ? null
      : jsonError(401, "unauthorized", "Authentication required for this operation.");
  }
  const allowed = config.allowedAuthenticatedOps ?? AUTHENTICATED_GRAPHQL_OPERATIONS;
  return allowed.has(operationName)
    ? null
    : jsonError(403, "operation_not_allowed", "GraphQL operation is not allowlisted.");
}

async function buildHasuraHeaders(
  auth: AccessTokenClaims | undefined,
  config: GraphqlProxyConfig,
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
  };
  if (auth === undefined) {
    headers["x-hasura-role"] = "anonymous";
    return headers;
  }
  const nowMs = config.nowFn !== undefined ? config.nowFn() : Date.now();
  const jwt = await mintHasuraJwt({
    userId: auth.sub,
    secret: config.hasuraJwtSecret,
    nowMs,
    ...(config.jwtTtlSec !== undefined ? { ttlSec: config.jwtTtlSec } : {}),
  });
  headers.authorization = `Bearer ${jwt}`;
  return headers;
}

async function forwardToHasura(
  endpoint: string,
  headers: Record<string, string>,
  payload: GraphqlPayload,
  fetchImpl: typeof fetch,
): Promise<Response> {
  let upstream: Response;
  try {
    upstream = await fetchImpl(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        operationName: payload.operationName,
        query: payload.query,
        ...(payload.variables !== undefined ? { variables: payload.variables } : {}),
      }),
      redirect: "manual",
      signal: AbortSignal.timeout(HASURA_REQUEST_TIMEOUT_MS),
    });
  } catch {
    return jsonError(502, "graphql_unavailable", "GraphQL gateway is unavailable.");
  }
  const resText = await upstream.text();
  if (resText.length > MAX_HASURA_RESPONSE_BYTES) {
    return jsonError(502, "graphql_response_too_large", "GraphQL response exceeded size limit.");
  }
  return new Response(resText, {
    status: upstream.status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "cross-origin",
    },
  });
}

async function handleGraphqlProxy(
  c: Context<EdgeEnv>,
  config: GraphqlProxyConfig,
  endpoint: string,
): Promise<Response> {
  const bytesOrErr = await readBoundedGraphqlBytes(c);
  if (bytesOrErr instanceof Response) return bytesOrErr;
  const payloadOrErr = parseAndGuardGraphqlPayload(bytesOrErr);
  if (payloadOrErr instanceof Response) return payloadOrErr;
  const auth = await resolveRequestAuth(c, config);
  const accessErr = checkOperationAccess(auth, payloadOrErr.operationName, config);
  if (accessErr !== null) return accessErr;
  const headers = await buildHasuraHeaders(auth, config);
  return forwardToHasura(endpoint, headers, payloadOrErr, config.fetchImpl ?? fetch);
}

/**
 * Registers default-deny `POST /api/graphql` proxy to the existing Hasura instance
 * (`ADR-0009`): zero `HASURA_ADMIN_SECRET`, HS256 user JWT claims, depth `<= 6`,
 * `<= 256 KiB`, public allowlist strictly for published `recipes`.
 */
export function registerGraphqlProxyRoutes(app: Hono<EdgeEnv>, config: GraphqlProxyConfig): void {
  const endpoint = validateHasuraEndpoint(config.hasuraEndpoint);
  app.post("/api/graphql", (c) => handleGraphqlProxy(c, config, endpoint));
}
