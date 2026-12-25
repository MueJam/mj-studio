import { getDictionary, localizePath, SUPPORTED_LOCALES } from "../i18n";
import { buildHreflangAlternates, type HreflangAlternates } from "./metadata";
import { absoluteUrl, resolveSiteOrigin } from "./origin";
import { CONTENT_LAST_MODIFIED, getIndexableRoutes } from "./routes";

export interface SitemapEntry {
  url: string;
  lastModified: string;
  changeFrequency: "weekly" | "monthly";
  priority: number;
  alternates: {
    languages: HreflangAlternates;
  };
}

export interface RobotsConfig {
  rules: {
    userAgent: string;
    allow: string;
  };
  sitemap: string;
}

export interface ManifestConfig {
  name: string;
  short_name: string;
  description: string;
  start_url: string;
  scope: string;
  display: "standalone";
  background_color: string;
  theme_color: string;
  icons: Array<{
    src: string;
    sizes: string;
    type: string;
    purpose: "any" | "maskable";
  }>;
}

export interface BuildSitemapOptions {
  readonly origin?: string;
  readonly includeUnimplemented?: boolean;
  readonly lastModified?: string;
}

/**
 * Generates localized sitemap entries exclusively from open, indexable routes.
 * Reuses `buildHreflangAlternates` so `sitemap.xml` and `<link rel="alternate">` never drift.
 */
export function buildSitemapEntries(options: BuildSitemapOptions = {}): SitemapEntry[] {
  const origin = options.origin ?? resolveSiteOrigin();
  const lastModified = options.lastModified ?? CONTENT_LAST_MODIFIED;
  const routes = getIndexableRoutes({
    includeUnimplemented: options.includeUnimplemented === true,
  });

  const entries: SitemapEntry[] = [];
  for (const route of routes) {
    const languages = buildHreflangAlternates(route.path, origin);
    for (const locale of SUPPORTED_LOCALES) {
      entries.push({
        url: absoluteUrl(localizePath(locale, route.path), origin),
        lastModified,
        changeFrequency: route.changeFrequency,
        priority: route.priority,
        alternates: { languages },
      });
    }
  }
  return entries;
}

/**
 * Per `FRONTEND_ROUTE_MAP.md §7`, robots.txt does not list private routes
 * for security-by-obscurity; `noindex, nofollow` and auth guards are the control.
 */
export function buildRobotsConfig(origin: string = resolveSiteOrigin()): RobotsConfig {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
    },
    sitemap: absoluteUrl("/sitemap.xml", origin),
  };
}

export function buildManifestConfig(): ManifestConfig {
  const copy = getDictionary("en").manifest;
  return {
    name: copy.name,
    short_name: copy.shortName,
    description: copy.description,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#F6F0E6",
    theme_color: "#F6F0E6",
    icons: [
      { src: "/favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/apple-touch-icon.png", sizes: "180x180", type: "image/png", purpose: "any" },
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/brand/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
