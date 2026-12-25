export const SUPPORTED_LOCALES = ["ar", "en"] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "muejam_locale";

export interface DetectLocaleInput {
  cookieHeader?: string | null;
  acceptLanguage?: string | null;
}

export interface LocalePathInfo {
  locale: Locale;
  pathname: string;
  hasLocalePrefix: boolean;
}

export interface LocaleRedirectInput {
  pathname: string;
  search?: string;
  cookieHeader?: string | null;
  acceptLanguage?: string | null;
}

export interface LocaleRedirect {
  status: 307 | 308;
  location: string;
}

export function isLocale(value: unknown): value is Locale {
  return value === "ar" || value === "en";
}

export function getLocaleDirection(locale: Locale): "rtl" | "ltr" {
  return locale === "ar" ? "rtl" : "ltr";
}

function readCookie(cookieHeader: string, name: string): string | null {
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    return part.slice(separator + 1).trim();
  }
  return null;
}

function localeForTag(tag: string): Locale | null {
  if (tag === "ar" || tag.startsWith("ar-")) return "ar";
  if (tag === "en" || tag.startsWith("en-")) return "en";
  return null;
}

const ACCEPT_TAG_PATTERN = /^[a-z]{2,3}(?:-[a-z0-9]+)*$/;

function parseQuality(params: readonly string[]): number | null {
  let weight = 1;
  for (const param of params) {
    const equals = param.indexOf("=");
    if (equals === -1) continue;
    if (param.slice(0, equals).trim().toLowerCase() !== "q") continue;
    const rawValue = param.slice(equals + 1).trim();
    const parsed = Number(rawValue);
    if (rawValue.length === 0 || !Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
      return null;
    }
    weight = parsed;
  }
  return weight;
}

interface WeightedLocale {
  locale: Locale;
  weight: number;
}

function parseAcceptEntry(entry: string): WeightedLocale | null {
  const [rawTag, ...params] = entry.split(";");
  const tag = (rawTag ?? "").trim().toLowerCase();
  if (!ACCEPT_TAG_PATTERN.test(tag)) return null;
  const weight = parseQuality(params);
  if (weight === null || weight <= 0) return null;
  const locale = localeForTag(tag);
  return locale === null ? null : { locale, weight };
}

function parseAcceptLanguage(header: string): Locale | null {
  let best: WeightedLocale | null = null;
  for (const entry of header.split(",")) {
    const parsed = parseAcceptEntry(entry);
    if (parsed === null) continue;
    if (best === null || parsed.weight > best.weight) best = parsed;
  }
  return best?.locale ?? null;
}

export function detectLocale(input: DetectLocaleInput = {}): Locale {
  const cookieHeader = input.cookieHeader;
  if (typeof cookieHeader === "string" && cookieHeader.length > 0) {
    const saved = readCookie(cookieHeader, LOCALE_COOKIE);
    if (isLocale(saved)) return saved;
  }
  const acceptLanguage = input.acceptLanguage;
  if (typeof acceptLanguage === "string" && acceptLanguage.length > 0) {
    const detected = parseAcceptLanguage(acceptLanguage);
    if (detected !== null) return detected;
  }
  return DEFAULT_LOCALE;
}

export function parseLocalePath(pathname: string): LocalePathInfo {
  const normalized = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const segments = normalized.slice(1).split("/");
  const first = segments[0] ?? "";
  if (isLocale(first)) {
    const rest = segments.slice(1).join("/");
    return {
      locale: first,
      pathname: rest.length > 0 ? `/${rest}` : "/",
      hasLocalePrefix: true,
    };
  }
  return { locale: DEFAULT_LOCALE, pathname, hasLocalePrefix: false };
}

function splitPathSuffix(path: string): { base: string; suffix: string } {
  const queryIndex = path.indexOf("?");
  const hashIndex = path.indexOf("#");
  let splitIndex = -1;
  if (queryIndex !== -1) splitIndex = queryIndex;
  if (hashIndex !== -1 && (splitIndex === -1 || hashIndex < splitIndex)) splitIndex = hashIndex;
  if (splitIndex === -1) return { base: path, suffix: "" };
  return { base: path.slice(0, splitIndex), suffix: path.slice(splitIndex) };
}

export function localizePath(locale: Locale, path: string): string {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(path) || !path.startsWith("/")) return path;
  const { base, suffix } = splitPathSuffix(path);
  if (base === "/") return `/${locale}${suffix}`;
  const segments = base.slice(1).split("/");
  const first = segments[0] ?? "";
  if (isLocale(first)) {
    if (first === locale) return path;
    const rest = segments.slice(1).join("/");
    return rest.length > 0 ? `/${locale}/${rest}${suffix}` : `/${locale}${suffix}`;
  }
  return `/${locale}${base}${suffix}`;
}

function normalizeSearch(search: string | undefined): string {
  if (!search) return "";
  return search.startsWith("?") ? search : `?${search}`;
}

function stripTrailingSlashes(path: string): string {
  const stripped = path.replace(/\/+$/, "");
  return stripped.length > 0 ? stripped : "/";
}

const UNPREFIXED_ENGLISH_PREFIXES = new Set([
  "studio",
  "projects",
  "sign-in",
  "sign-up",
  "forgot-password",
  "auth",
  "billing",
  "brand-kits",
  "templates",
  "tools",
  "youtube",
  "checkout",
  "subscription",
  "settings",
  "admin",
]);

export function resolveLocaleRedirect(input: LocaleRedirectInput): LocaleRedirect | null {
  const { pathname } = input;
  const search = normalizeSearch(input.search);
  if (pathname === "/") {
    const locale = detectLocale({
      cookieHeader: input.cookieHeader,
      acceptLanguage: input.acceptLanguage,
    });
    return { status: 307, location: `/${locale}${search}` };
  }
  if (!pathname.startsWith("/") || pathname.startsWith("//")) return null;
  const first = pathname.slice(1).split("/")[0] ?? "";
  if (first.length === 0) return null;
  const lower = first.toLowerCase();
  if (!isLocale(lower)) {
    if (!UNPREFIXED_ENGLISH_PREFIXES.has(lower)) return null;
    return {
      status: 308,
      location: `/en${stripTrailingSlashes(pathname)}${search}`,
    };
  }
  const remainder = pathname.slice(first.length + 1);
  if (first !== lower) {
    return {
      status: 308,
      location: `/${lower}${remainder.replace(/\/+$/, "")}${search}`,
    };
  }
  if (!pathname.endsWith("/")) return null;
  const canonical = stripTrailingSlashes(pathname);
  return { status: 308, location: `${canonical}${search}` };
}
