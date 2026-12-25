import { OG_ASSETS } from "../../content/shared/catalog";
import { DEFAULT_LOCALE, getDictionary, type Locale, localizePath } from "../i18n";
import { absoluteUrl, resolveSiteOrigin } from "./origin";
import { normalizeCanonicalPath, type OpenStaticRouteKey, ROUTE_REGISTRY } from "./routes";

export type HreflangAlternates = {
  readonly ar: string;
  readonly en: string;
  readonly "x-default": string;
};

export interface SeoOpenGraphImage {
  readonly url: string;
  readonly width: number;
  readonly height: number;
  readonly alt: string;
}

export interface SeoMetadata {
  readonly metadataBase?: URL;
  readonly title: string | { readonly default: string; readonly template: string };
  readonly description?: string;
  readonly manifest?: string;
  readonly icons?: {
    readonly icon: Array<{ readonly url: string; readonly type: string }>;
    readonly apple: Array<{ readonly url: string; readonly sizes: string; readonly type: string }>;
  };
  readonly alternates?: {
    readonly canonical: string;
    readonly languages: HreflangAlternates;
  };
  readonly openGraph?: {
    readonly type: "website";
    readonly locale: string;
    readonly alternateLocale: string[];
    readonly siteName: string;
    readonly url: string;
    readonly title: string;
    readonly description: string;
    readonly images: SeoOpenGraphImage[];
  };
  readonly twitter?: {
    readonly card: "summary_large_image";
    readonly title: string;
    readonly description: string;
    readonly images: string[];
  };
  readonly robots?: {
    readonly index: boolean;
    readonly follow: boolean;
    readonly nocache?: boolean;
    readonly googleBot?: { readonly index: boolean; readonly follow: boolean };
  };
}

/**
 * Generates per-page hreflang alternates.
 * Root (`/`) points `x-default` to the language detector (`/`), while inner pages
 * and starter recipes cluster `x-default` to their own `DEFAULT_LOCALE` equivalent.
 */
export function buildHreflangAlternates(
  pathname: string,
  origin: string = resolveSiteOrigin(),
): HreflangAlternates {
  const cleanPath = normalizeCanonicalPath(pathname);
  const xDefaultPath = cleanPath === "/" ? "/" : localizePath(DEFAULT_LOCALE, cleanPath);
  return {
    ar: absoluteUrl(localizePath("ar", cleanPath), origin),
    en: absoluteUrl(localizePath("en", cleanPath), origin),
    "x-default": absoluteUrl(xDefaultPath, origin),
  };
}

export function buildSiteLayoutMetadata(
  locale: Locale,
  origin: string = resolveSiteOrigin(),
): SeoMetadata {
  const seo = getDictionary(locale).seo;
  return {
    metadataBase: new URL(origin),
    title: {
      default: seo.home.title,
      template: seo.titleTemplate,
    },
    description: seo.home.description,
    manifest: "/manifest.webmanifest",
    icons: {
      icon: [{ url: "/favicon.svg", type: "image/svg+xml" }],
      apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    },
  };
}

export interface PublicMetadataInput {
  readonly locale: Locale;
  readonly routeKey?: OpenStaticRouteKey;
  readonly pathname?: string;
  readonly title?: string;
  readonly description?: string;
  readonly ogImage?: string;
  readonly ogAlt?: string;
  readonly origin?: string;
}

export function buildPublicMetadata(input: PublicMetadataInput): SeoMetadata {
  const origin = input.origin ?? resolveSiteOrigin();
  const dict = getDictionary(input.locale);
  const routeFromKey =
    input.routeKey !== undefined
      ? ROUTE_REGISTRY.find((entry) => entry.seoKey === input.routeKey)
      : undefined;
  const cleanPath = normalizeCanonicalPath(input.pathname ?? routeFromKey?.path ?? "/");
  const entryCopy = input.routeKey !== undefined ? dict.seo[input.routeKey] : dict.seo.home;
  const title = input.title ?? entryCopy.title;
  const description = input.description ?? entryCopy.description;
  const ogAlt = input.ogAlt ?? entryCopy.ogAlt;
  const ogImage = input.ogImage ?? routeFromKey?.ogImage ?? OG_ASSETS.home;
  const canonicalUrl = absoluteUrl(localizePath(input.locale, cleanPath), origin);
  const languages = buildHreflangAlternates(cleanPath, origin);
  const ogImageUrl = absoluteUrl(ogImage, origin);

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages,
    },
    openGraph: {
      type: "website",
      locale: input.locale === "ar" ? "ar_EG" : "en_US",
      alternateLocale: [input.locale === "ar" ? "en_US" : "ar_EG"],
      siteName: dict.seo.siteName,
      url: canonicalUrl,
      title,
      description,
      images: [{ url: ogImageUrl, width: 1200, height: 630, alt: ogAlt }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl],
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

export function buildNoIndexMetadata(input: {
  readonly locale: Locale;
  readonly title: string;
  readonly description?: string;
}): SeoMetadata {
  return {
    title: input.title,
    ...(input.description !== undefined ? { description: input.description } : {}),
    robots: {
      index: false,
      follow: false,
      nocache: true,
      googleBot: {
        index: false,
        follow: false,
      },
    },
  };
}
