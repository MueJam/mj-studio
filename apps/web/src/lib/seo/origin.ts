import { parseHttpOrigin } from "../http/origin";

export const DEFAULT_SITE_ORIGIN = "https://muejam.com";

/**
 * Resolves the canonical site origin strictly from environment.
 * Unset or whitespace-only values fall back to `DEFAULT_SITE_ORIGIN`;
 * non-empty malformed values throw loudly instead of emitting broken canonicals.
 */
export function resolveSiteOrigin(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const candidate = env.NEXT_PUBLIC_SITE_URL?.trim() || env.APP_ORIGIN?.trim() || "";
  if (candidate.length === 0) return DEFAULT_SITE_ORIGIN;
  const parsed = parseHttpOrigin(candidate);
  if (parsed === null) {
    throw new Error(
      `Invalid site origin "${candidate}": expected an absolute http(s) origin without credentials, path, query, or hash.`,
    );
  }
  return parsed;
}

export function absoluteUrl(path: string, origin: string = resolveSiteOrigin()): string {
  if (!path.startsWith("/")) {
    throw new Error(`absoluteUrl expects a leading-slash path, received: ${path}`);
  }
  return path === "/" ? `${origin}/` : `${origin}${path}`;
}
