const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCAL_ID_RE = /^local[-_][a-zA-Z0-9_-]{1,88}$/;

export type StudioProjectIdKind = "cloud" | "local" | "invalid";

/**
 * Classifies a `/[locale]/studio/[id]` route segment.
 * - `cloud`: standard UUID (checks OPFS cache first, then `GET /api/projects/:id`).
 * - `local`: `local-`/`local_` prefixed ID (checks OPFS only; never calls cloud API).
 * - `invalid`: rejected server-side with HTTP `404` while keeping Studio isolation headers.
 */
export function classifyProjectId(id: string): StudioProjectIdKind {
  if (UUID_RE.test(id)) return "cloud";
  if (LOCAL_ID_RE.test(id)) return "local";
  return "invalid";
}

export function isValidStudioRouteId(id: string): boolean {
  return classifyProjectId(id) !== "invalid";
}
