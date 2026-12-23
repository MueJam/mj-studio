import type { Context } from "hono";
import { containsControlCharacter } from "../auth/crypto";
import { jsonError, jsonResponse } from "./http-errors";
import type { EdgeEnv } from "./types";

export const PUBLIC_RECIPE_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
export const PUBLIC_RECIPE_RATE_LIMIT = { limit: 60, windowMs: 60_000 } as const;

export type PublicRouteKind = "public_recipe" | "auth" | "webhook" | "custom";

export interface PublicRouteRule {
  readonly method: string;
  readonly path: string;
  readonly kind?: PublicRouteKind;
}

export interface PublicRouteMatch {
  readonly rule: PublicRouteRule;
  readonly params: Readonly<Record<string, string>>;
}

export interface PublicRouteRegistry {
  readonly rules: readonly PublicRouteRule[];
  match(method: string, pathname: string): PublicRouteMatch | null;
}

export interface PublicRecipeSource {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly presetJson: unknown;
  readonly updatedAt: Date | string;
  readonly isPublic?: boolean;
  readonly ownerId?: string;
  readonly [key: string]: unknown;
}

export interface PublicRecipeDto {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly presetJson: unknown;
  readonly updatedAt: string;
}

export interface IPublicRecipeReader {
  findPublicBySlug(slug: string): Promise<PublicRecipeSource | null>;
}

const RULE_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const RULE_KINDS = new Set<PublicRouteKind>(["public_recipe", "auth", "webhook", "custom"]);
const STATIC_SEGMENT_PATTERN = /^[A-Za-z0-9._~-]+$/;
const PARAM_SEGMENT_PATTERN = /^:([A-Za-z][A-Za-z0-9_]*)$/;

export const DEFAULT_PUBLIC_ROUTE_RULES: readonly PublicRouteRule[] = [
  { method: "GET", path: "/api/recipes/:slug", kind: "public_recipe" },
];

interface CompiledRule {
  readonly rule: PublicRouteRule;
  readonly pattern: RegExp;
  readonly paramNames: readonly string[];
}

export function createPublicRouteRegistry(
  extraRules: readonly PublicRouteRule[] = [],
): PublicRouteRegistry {
  const allRules = [...DEFAULT_PUBLIC_ROUTE_RULES, ...extraRules];
  const compiledRules = allRules.map(compileRule);
  return {
    rules: allRules,
    match: (method, pathname) => matchCompiledRules(compiledRules, method, pathname),
  };
}

function compileRule(rule: PublicRouteRule): CompiledRule {
  const method = rule.method.toUpperCase();
  if (!RULE_METHODS.has(method)) throw new Error("Public route method is invalid.");
  const kind = rule.kind ?? "custom";
  if (!RULE_KINDS.has(kind)) throw new Error("Public route kind is invalid.");
  const normalizedRule: PublicRouteRule = { method, path: rule.path, kind };
  const segments = validatePath(rule.path);
  const paramNames: string[] = [];
  const regexSegments = segments.map((segment) => {
    const paramMatch = PARAM_SEGMENT_PATTERN.exec(segment);
    if (paramMatch !== null) {
      const paramName = paramMatch[1] ?? "";
      if (paramNames.includes(paramName)) throw new Error("Duplicate public route parameter.");
      paramNames.push(paramName);
      return "([^/]+)";
    }
    return escapeRegex(segment);
  });
  return {
    rule: normalizedRule,
    pattern: new RegExp(`^/${regexSegments.join("/")}$`),
    paramNames,
  };
}

function validatePath(path: string): string[] {
  if (
    !path.startsWith("/api/") ||
    path.length > 256 ||
    /[*?#\\]/.test(path) ||
    containsControlCharacter(path)
  ) {
    throw new Error("Public route path must be an exact /api/* path without wildcards.");
  }
  const segments = path.slice(1).split("/");
  for (const segment of segments) {
    if (segment.length === 0) throw new Error("Public route path contains an empty segment.");
    const isParam = PARAM_SEGMENT_PATTERN.test(segment);
    if (!isParam && !STATIC_SEGMENT_PATTERN.test(segment)) {
      throw new Error("Public route path contains an invalid segment.");
    }
  }
  return segments;
}

function escapeRegex(segment: string): string {
  return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchCompiledRules(
  compiledRules: readonly CompiledRule[],
  method: string,
  pathname: string,
): PublicRouteMatch | null {
  const normalizedMethod = method.toUpperCase();
  for (const compiled of compiledRules) {
    if (compiled.rule.method !== normalizedMethod) continue;
    const match = compiled.pattern.exec(pathname);
    if (match === null) continue;
    const params = buildParams(compiled.paramNames, match);
    if (params === null) continue;
    if (compiled.rule.kind === "public_recipe" && !isValidRecipeMatch(params)) continue;
    return { rule: compiled.rule, params };
  }
  return null;
}

function buildParams(
  paramNames: readonly string[],
  match: RegExpExecArray,
): Readonly<Record<string, string>> | null {
  const params: Record<string, string> = {};
  for (let index = 0; index < paramNames.length; index++) {
    const rawValue = match[index + 1] ?? "";
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawValue);
    } catch {
      return null;
    }
    if (decoded.length === 0 || decoded.includes("/") || containsControlCharacter(decoded)) {
      return null;
    }
    params[paramNames[index] ?? ""] = decoded;
  }
  return params;
}

function isValidRecipeMatch(params: Readonly<Record<string, string>>): boolean {
  const slug = params.slug;
  return slug !== undefined && PUBLIC_RECIPE_SLUG_REGEX.test(slug);
}

export function projectPublicRecipe(row: PublicRecipeSource): PublicRecipeDto {
  if (row.isPublic !== true) throw new Error("Recipe is not public.");
  if (!PUBLIC_RECIPE_SLUG_REGEX.test(row.slug)) throw new Error("Recipe slug is invalid.");
  const updatedAt =
    row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt);
  return {
    slug: row.slug,
    name: row.name,
    description: row.description,
    presetJson: row.presetJson,
    updatedAt,
  };
}

export function createPublicRecipeHandler(
  reader: IPublicRecipeReader,
): (c: Context<EdgeEnv>) => Promise<Response> {
  return async (c) => {
    const slug = c.get("publicRecipeSlug");
    if (typeof slug !== "string" || !PUBLIC_RECIPE_SLUG_REGEX.test(slug)) {
      return jsonError(404, "not_found", "Recipe not found.");
    }
    const row = await reader.findPublicBySlug(slug);
    if (row === null || row.isPublic !== true) {
      return jsonError(404, "not_found", "Recipe not found.");
    }
    return jsonResponse(200, projectPublicRecipe(row));
  };
}
