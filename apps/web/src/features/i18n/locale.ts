export const SUPPORTED_LOCALES = ["ar", "en"] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];
export type LocaleDirection = "rtl" | "ltr";

export const DEFAULT_LOCALE: Locale = "en";

export interface ParsedLocalePath {
  readonly locale: Locale;
  readonly hasPrefix: boolean;
  readonly pathname: string;
  readonly routeKey: string;
}

export function isSupportedLocale(value: string): value is Locale {
  return value === "ar" || value === "en";
}

export function getLocaleDirection(locale: Locale): LocaleDirection {
  return locale === "ar" ? "rtl" : "ltr";
}

function splitPathSuffix(rawPath: string): {
  readonly basePath: string;
  readonly suffix: string;
} {
  const match = rawPath.match(/^([^?#]*)(.*)$/);
  const basePath = match?.[1] ?? "/";
  const suffix = match?.[2] ?? "";
  return { basePath, suffix };
}

function normalizeLeadingSlash(path: string): string {
  if (path.length === 0 || path === "/") return "/";
  const withSlash = path.startsWith("/") ? path : `/${path}`;
  return withSlash.length > 1 && withSlash.endsWith("/") ? withSlash.slice(0, -1) : withSlash;
}

export function parseLocalePath(rawPathname: string): ParsedLocalePath {
  const { basePath } = splitPathSuffix(rawPathname.trim());
  const normalized = normalizeLeadingSlash(basePath);
  const segments = normalized.split("/").filter(Boolean);
  const first = segments[0]?.toLowerCase() ?? "";

  if (isSupportedLocale(first)) {
    const rest = segments.slice(1);
    const pathname = rest.length === 0 ? "/" : `/${rest.join("/")}`;
    return {
      locale: first,
      hasPrefix: true,
      pathname,
      routeKey: pathname,
    };
  }

  return {
    locale: DEFAULT_LOCALE,
    hasPrefix: false,
    pathname: normalized,
    routeKey: normalized,
  };
}

function isNonLocalizableHref(href: string): boolean {
  return (
    href.startsWith("http://") ||
    href.startsWith("https://") ||
    href.startsWith("mailto:") ||
    href.startsWith("tel:") ||
    href.startsWith("#")
  );
}

export function localizeHref(locale: Locale, rawHref: string): string {
  const trimmed = rawHref.trim();
  if (trimmed.length === 0) return `/${locale}`;
  if (isNonLocalizableHref(trimmed)) return trimmed;

  const { basePath, suffix } = splitPathSuffix(trimmed);
  const parsed = parseLocalePath(basePath);
  const localizedBase = parsed.pathname === "/" ? `/${locale}` : `/${locale}${parsed.pathname}`;
  return `${localizedBase}${suffix}`;
}
