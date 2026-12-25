import { OG_ASSETS, STARTER_RECIPES_META } from "../../content/shared/catalog";
import type { SeoDictionary } from "../i18n/types";

export const CONTENT_LAST_MODIFIED = "2026-12-25";

export type OpenStaticRouteKey = Exclude<
  keyof SeoDictionary,
  "titleTemplate" | "siteName" | "authTitle" | "workspaceTitle" | "adminTitle" | "studioTitle"
>;

export interface RouteEntry {
  readonly path: string;
  readonly gateStatus: "open" | "gated";
  readonly indexable: boolean;
  readonly implemented: boolean;
  readonly changeFrequency: "weekly" | "monthly";
  readonly priority: number;
  readonly seoKey?: OpenStaticRouteKey;
  readonly ogImage?: string;
}

const STATIC_OPEN_ROUTES: readonly RouteEntry[] = [
  {
    path: "/",
    gateStatus: "open",
    indexable: true,
    implemented: true,
    changeFrequency: "weekly",
    priority: 1,
    seoKey: "home",
    ogImage: OG_ASSETS.home,
  },
  {
    path: "/edit",
    gateStatus: "open",
    indexable: true,
    implemented: false,
    changeFrequency: "weekly",
    priority: 0.9,
    seoKey: "edit",
    ogImage: OG_ASSETS.edit,
  },
  {
    path: "/for-agencies",
    gateStatus: "open",
    indexable: true,
    implemented: false,
    changeFrequency: "monthly",
    priority: 0.8,
    seoKey: "agencies",
    ogImage: OG_ASSETS.agencies,
  },
  {
    path: "/pricing",
    gateStatus: "open",
    indexable: true,
    implemented: false,
    changeFrequency: "weekly",
    priority: 0.9,
    seoKey: "pricing",
    ogImage: OG_ASSETS.pricing,
  },
  {
    path: "/recipes",
    gateStatus: "open",
    indexable: true,
    implemented: false,
    changeFrequency: "weekly",
    priority: 0.8,
    seoKey: "recipes",
    ogImage: OG_ASSETS.recipes,
  },
  {
    path: "/docs",
    gateStatus: "open",
    indexable: true,
    implemented: false,
    changeFrequency: "weekly",
    priority: 0.7,
    seoKey: "docs",
    ogImage: OG_ASSETS.docs,
  },
  {
    path: "/about",
    gateStatus: "open",
    indexable: true,
    implemented: false,
    changeFrequency: "monthly",
    priority: 0.6,
    seoKey: "about",
    ogImage: OG_ASSETS.about,
  },
];

const STARTER_RECIPE_ROUTES: readonly RouteEntry[] = STARTER_RECIPES_META.map((recipe) => ({
  path: `/r/${recipe.id}`,
  gateStatus: "open" as const,
  indexable: true,
  implemented: false,
  changeFrequency: "monthly" as const,
  priority: 0.7,
  ogImage: recipe.ogImage,
}));

const GATED_PUBLIC_ROUTES: readonly RouteEntry[] = [
  "/speak",
  "/enhance",
  "/publish",
  "/creators",
  "/contact",
  "/legal",
  "/privacy",
  "/terms",
  "/demo",
  "/ai-demo",
].map((path) => ({
  path,
  gateStatus: "gated" as const,
  indexable: false,
  implemented: false,
  changeFrequency: "monthly" as const,
  priority: 0,
}));

export const ROUTE_REGISTRY: readonly RouteEntry[] = [
  ...STATIC_OPEN_ROUTES,
  ...STARTER_RECIPE_ROUTES,
  ...GATED_PUBLIC_ROUTES,
];

const PRIVATE_ROUTE_PREFIXES: readonly string[] = [
  "/sign-in",
  "/sign-up",
  "/forgot-password",
  "/auth",
  "/projects",
  "/templates",
  "/tools",
  "/brand-kits",
  "/youtube",
  "/billing",
  "/checkout",
  "/subscription",
  "/settings",
  "/admin",
  "/studio",
  "/harness",
];

export function getPrivateRoutePrefixes(): readonly string[] {
  return PRIVATE_ROUTE_PREFIXES;
}

export function normalizeCanonicalPath(pathname: string): string {
  const withoutQuery = pathname.split(/[?#]/)[0] ?? "/";
  const withSlash = withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
  const withoutLocale = withSlash.replace(/^\/(?:ar|en)(?=\/|$)/, "") || "/";
  if (withoutLocale.length <= 1) return "/";
  const trimmed = withoutLocale.replace(/\/+$/, "");
  return trimmed.length > 0 ? trimmed : "/";
}

export function isIndexableRoute(pathname: string): boolean {
  const clean = normalizeCanonicalPath(pathname);
  for (const prefix of getPrivateRoutePrefixes()) {
    if (clean === prefix || clean.startsWith(`${prefix}/`)) return false;
  }
  const entry = ROUTE_REGISTRY.find((item) => item.path === clean);
  return entry !== undefined && entry.gateStatus === "open" && entry.indexable;
}

export function getIndexableRoutes(
  options: { readonly includeUnimplemented?: boolean } = {},
): readonly RouteEntry[] {
  const includeAll = options.includeUnimplemented === true;
  return ROUTE_REGISTRY.filter(
    (entry) => entry.gateStatus === "open" && entry.indexable && (includeAll || entry.implemented),
  );
}
