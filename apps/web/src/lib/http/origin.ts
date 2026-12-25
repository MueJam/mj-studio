function isOriginLikeUrl(url: URL): boolean {
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username !== "" || url.password !== "") return false;
  if (url.pathname !== "/" && url.pathname !== "") return false;
  return url.search === "" && url.hash === "";
}

/**
 * Strictly validates an absolute http(s) origin with no credentials, path, query or hash.
 * Shared by Next config rewrites, Worker API proxying and server-side RSC fetches.
 */
export function parseHttpOrigin(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.includes("?") || trimmed.includes("#")) return null;
  if (trimmed.includes("\\")) return null;
  const schemeEnd = trimmed.indexOf("://");
  const authorityAndPath = schemeEnd === -1 ? "" : trimmed.slice(schemeEnd + 3);
  if (authorityAndPath.length === 0 || authorityAndPath.startsWith("/")) return null;
  if (authorityAndPath.split("/").length > 2) return null;
  try {
    const url = new URL(trimmed);
    return isOriginLikeUrl(url) ? url.origin : null;
  } catch {
    return null;
  }
}
