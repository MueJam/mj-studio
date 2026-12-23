import { SITE_ROUTES } from "./routes-table";
import type { SiteRouteMeta } from "./routes-types";

export function normalizeSitePath(pathname: string): string {
  const clean = pathname.replace(/\/+$/, "");
  return clean.length === 0 ? "/" : clean;
}

export function findSiteRoute(pathname: string): SiteRouteMeta | undefined {
  const normalized = normalizeSitePath(pathname);
  return SITE_ROUTES.find((route) => route.path === normalized);
}

export function isSiteRoutePath(pathname: string): boolean {
  return findSiteRoute(pathname) !== undefined;
}
