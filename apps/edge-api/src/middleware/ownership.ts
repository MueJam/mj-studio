import type { Context, MiddlewareHandler } from "hono";
import { type AccessTokenClaims, isUuid } from "../auth/access-token";
import { utf8Decode } from "../auth/crypto";
import { HttpError, jsonError } from "./http-errors";
// jsonError is also used by the canonical path and owner-override guards.
import { type EdgeEnv, getCanonicalPath, isApiPath } from "./types";

const OWNER_QUERY_KEYS = ["owner_id", "ownerId"] as const;
const OWNER_HEADER_KEYS = ["x-owner-id", "x-owner_id"] as const;

export function getOwnerId(c: Context<EdgeEnv>): string {
  const ownerId = c.get("ownerId") as string | undefined;
  if (typeof ownerId !== "string" || !isUuid(ownerId)) {
    throw new HttpError(401, "unauthorized", "Authentication required.");
  }
  return ownerId;
}

export function requireOwnerId(c: Context<EdgeEnv>): string {
  return getOwnerId(c);
}

export function assertResourceOwner(
  auth: Pick<AccessTokenClaims, "sub">,
  resourceOwnerId: string | null | undefined,
): void {
  if (resourceOwnerId === null || resourceOwnerId === undefined || auth.sub !== resourceOwnerId) {
    throw new HttpError(403, "forbidden", "You do not have access to this resource.");
  }
}

export function createOwnerOverrideGuard(): MiddlewareHandler<EdgeEnv> {
  return async (c, next) => {
    const rejection = checkOwnerRequest(c);
    if (rejection !== null) return rejection;
    await next();
    return undefined;
  };
}

function checkOwnerRequest(c: Context<EdgeEnv>): Response | null {
  const pathname = getCanonicalPath(c);
  if (pathname === null) return jsonError(400, "invalid_path", "Request path is invalid.");
  if (!isApiPath(pathname)) return null;
  const auth = c.get("auth") as AccessTokenClaims | undefined;
  if (auth === undefined) return null;
  return hasOwnerOverride(c, auth.sub) ? forbiddenOwnerOverride() : null;
}

function hasOwnerOverride(c: Context<EdgeEnv>, subject: string): boolean {
  return (
    findQueryViolation(c, subject) ||
    findHeaderViolation(c, subject) ||
    findBodyViolation(c, subject)
  );
}

function findQueryViolation(c: Context<EdgeEnv>, subject: string): boolean {
  const searchParams = new URL(c.req.url).searchParams;
  for (const key of OWNER_QUERY_KEYS) {
    for (const value of searchParams.getAll(key)) {
      if (value !== subject) return true;
    }
  }
  return false;
}

function findHeaderViolation(c: Context<EdgeEnv>, subject: string): boolean {
  for (const key of OWNER_HEADER_KEYS) {
    const value = c.req.header(key);
    if (value !== undefined && value !== subject) return true;
  }
  return false;
}

const MAX_OWNER_SCAN_DEPTH = 16;
const MAX_OWNER_SCAN_NODES = 65_536;

function findBodyViolation(c: Context<EdgeEnv>, subject: string): boolean {
  const bytes = c.get("validatedJsonBytes") as Uint8Array | undefined;
  if (bytes === undefined || bytes.byteLength === 0) return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(utf8Decode(bytes));
  } catch {
    return false;
  }
  return containsOwnerOverride(parsed, subject);
}

interface OwnerScanNode {
  readonly value: unknown;
  readonly depth: number;
}

function containsOwnerOverride(root: unknown, subject: string): boolean {
  const stack: OwnerScanNode[] = [{ value: root, depth: 0 }];
  let processed = 0;
  while (stack.length > 0 && processed < MAX_OWNER_SCAN_NODES) {
    const current = stack.pop();
    if (current === undefined) return false;
    processed++;
    const outcome = inspectOwnerNode(current, subject, stack);
    if (outcome !== "ok") return true;
  }
  return stack.length > 0;
}

function inspectOwnerNode(
  node: OwnerScanNode,
  subject: string,
  stack: OwnerScanNode[],
): "ok" | "violation" | "too_deep" {
  if (node.value === null || typeof node.value !== "object") return "ok";
  if (node.depth > MAX_OWNER_SCAN_DEPTH) return "too_deep";
  if (Array.isArray(node.value)) {
    pushChildren(node.value, node.depth, stack);
    return "ok";
  }
  const record = node.value as Record<string, unknown>;
  if (hasOwnerKeyViolation(record, subject)) return "violation";
  pushRecordChildren(record, node.depth, stack);
  return "ok";
}

function hasOwnerKeyViolation(record: Record<string, unknown>, subject: string): boolean {
  for (const key of OWNER_QUERY_KEYS) {
    if (Object.hasOwn(record, key) && record[key] !== subject) return true;
  }
  return false;
}

function pushChildren(values: readonly unknown[], depth: number, stack: OwnerScanNode[]): void {
  for (const item of values) stack.push({ value: item, depth: depth + 1 });
}

function pushRecordChildren(
  record: Record<string, unknown>,
  depth: number,
  stack: OwnerScanNode[],
): void {
  for (const key of Object.keys(record)) {
    stack.push({ value: record[key], depth: depth + 1 });
  }
}

function forbiddenOwnerOverride(): Response {
  return jsonError(403, "forbidden", "owner_id must match the authenticated subject.");
}
