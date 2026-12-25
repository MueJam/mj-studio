import type { Locale } from "../../lib/locale";

export const PROJECT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export function isValidProjectId(raw: string): boolean {
  if (raw.toLowerCase() === "new") return false;
  return PROJECT_ID_RE.test(raw);
}

export function buildStudioHardHref(locale: Locale, projectId: string): string {
  return `/${locale}/studio/${encodeURIComponent(projectId.trim())}`;
}

export function normalizeSingleQueryParam(raw: string | string[] | undefined): string | undefined {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw) && typeof raw[0] === "string") return raw[0];
  return undefined;
}
