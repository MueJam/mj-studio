import { detectLocale, isLocale, type Locale } from "../locale";

export type RoutingAction =
  | { readonly kind: "redirect"; readonly status: 307 | 308; readonly location: string }
  | { readonly kind: "gone"; readonly status: 410 };

export interface RoutingInput {
  readonly pathname: string;
  readonly search?: string;
  readonly cookieHeader?: string | null;
  readonly acceptLanguage?: string | null;
}

const VALID_STUDIO_PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

const TRACKING_PARAM_NAMES = new Set(["fbclid", "gclid", "msclkid", "mc_cid", "mc_eid", "ref"]);

/** Approved `410 Gone` retired paths (§5.2), matched case-insensitively with optional trailing slash. */
export const RETIRED_410_PATHS: ReadonlySet<string> = new Set([
  "/remotion-poc",
  "/early-access",
  "/waitlist",
  "/design-system",
  "/404",
  "/405",
  "/app",
  "/studio.html",
  "/app.html",
  "/index.html",
  "/recipes.html",
  "/pricing.html",
  "/privacy.html",
  "/terms.html",
  "/404.html",
  "/405.html",
  "/sign-in.html",
  "/sign-up.html",
  "/forgot-password.html",
]);

/** Exact legacy path rewrites (§5.1). Value `""` resolves to the locale root (`/{locale}`). */
export const EXACT_LEGACY_REDIRECTS: Readonly<Record<string, string>> = Object.freeze({
  "/login": "/sign-in",
  "/register": "/sign-up",
  "/auth": "/sign-in",
  "/payment-success": "/billing/success",
  "/payment/success": "/billing/success",
  "/settings": "/settings/profile",
  "/creators/transcript": "/speak",
  "/creators/workflow": "/edit",
  "/creators/tts": "/speak",
  "/creators/clone": "/speak",
  "/creators/ai-chat": "/edit",
  "/products/text-to-speech": "/speak",
  "/products/voice-cloning": "/speak",
  "/solutions/content-creators": "",
  "/solutions/marketers": "/for-agencies",
  "/compare": "/pricing",
});

/** Exact first-segment canonical English prefixes (§3) consolidated under `/en/*` (§1 rule 3). */
export const UNPREFIXED_ENGLISH_PREFIXES: ReadonlySet<string> = new Set([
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
  "recipes",
  "pricing",
  "privacy",
  "terms",
  "about",
  "contact",
  "creators",
  "docs",
  "legal",
  "for-agencies",
  "edit",
  "speak",
  "enhance",
  "publish",
  "r",
  "demo",
  "ai-demo",
]);

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function isSafeRelativeLocation(location: string): boolean {
  return (
    location.startsWith("/") &&
    !location.startsWith("//") &&
    !location.includes("\\") &&
    !hasControlChars(location)
  );
}

function stripTrailingSlashes(path: string): string {
  const stripped = path.replace(/\/+$/, "");
  return stripped.length > 0 ? stripped : "/";
}

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith("utm_") || TRACKING_PARAM_NAMES.has(lower);
}

function cleanQuery(search: string | undefined, dropKeys: readonly string[] = []): string {
  if (!search || search.length === 0 || search === "?") return "";
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(raw);
  const dropped = new Set(dropKeys);
  const kept = new URLSearchParams();
  for (const [key, value] of params.entries()) {
    if (isTrackingParam(key) || dropped.has(key)) continue;
    kept.append(key, value);
  }
  const encoded = kept.toString();
  return encoded.length > 0 ? `?${encoded}` : "";
}

function splitLocale(pathname: string): {
  readonly locale: Locale;
  readonly hadLocale: boolean;
  readonly rawLocale: string;
  readonly barePath: string;
} {
  const segments = pathname.slice(1).split("/");
  const first = segments[0] ?? "";
  const lower = first.toLowerCase();
  if (isLocale(lower)) {
    const rest = segments.slice(1).join("/");
    return {
      locale: lower,
      hadLocale: true,
      rawLocale: first,
      barePath: rest.length > 0 ? `/${rest}` : "/",
    };
  }
  return { locale: "en", hadLocale: false, rawLocale: "", barePath: pathname };
}

function resolveProjectsQuery(params: URLSearchParams) {
  if (params.get("tab") === "templates") return { targetBare: "/templates", dropKeys: ["tab"] };
  if (params.get("new") === "true") return { targetBare: "/projects/new", dropKeys: ["new"] };
  return null;
}

function resolveStudioQuery(params: URLSearchParams) {
  const projectId = params.get("project");
  if (projectId === null || !VALID_STUDIO_PROJECT_ID.test(projectId)) return null;
  return { targetBare: `/studio/${encodeURIComponent(projectId)}`, dropKeys: ["project"] };
}

function resolveQueryRewrite(
  normalizedBareLower: string,
  search: string | undefined,
): { readonly targetBare: string; readonly dropKeys: readonly string[] } | null {
  if (!search || search === "?") return null;
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (normalizedBareLower === "/projects") return resolveProjectsQuery(params);
  if (normalizedBareLower === "/studio") return resolveStudioQuery(params);
  return null;
}

function makeRedirect(status: 307 | 308, location: string): RoutingAction | null {
  return isSafeRelativeLocation(location) ? { kind: "redirect", status, location } : null;
}

function isValidIncomingPath(pathname: string): boolean {
  return (
    pathname.startsWith("/") &&
    !pathname.startsWith("//") &&
    !pathname.includes("\\") &&
    !hasControlChars(pathname)
  );
}

function resolveLegacyRedirect(
  locale: Locale,
  bareLower: string,
  search: string | undefined,
): RoutingAction | null {
  const queryRewrite = resolveQueryRewrite(bareLower, search);
  if (queryRewrite !== null) {
    return makeRedirect(
      308,
      `/${locale}${queryRewrite.targetBare}${cleanQuery(search, queryRewrite.dropKeys)}`,
    );
  }
  if (Object.hasOwn(EXACT_LEGACY_REDIRECTS, bareLower)) {
    const suffix = EXACT_LEGACY_REDIRECTS[bareLower] ?? "";
    return makeRedirect(308, `/${locale}${suffix}${cleanQuery(search)}`);
  }
  return null;
}

function resolveNonRootPath(pathname: string, search: string | undefined): RoutingAction | null {
  const { locale, hadLocale, rawLocale, barePath } = splitLocale(pathname);
  const normalizedBare = stripTrailingSlashes(barePath);
  const bareLower = normalizedBare.toLowerCase();

  if (RETIRED_410_PATHS.has(bareLower)) return { kind: "gone", status: 410 };
  const legacy = resolveLegacyRedirect(locale, bareLower, search);
  if (legacy !== null) return legacy;

  if (!hadLocale) {
    const firstSegment = (normalizedBare.slice(1).split("/")[0] ?? "").toLowerCase();
    return UNPREFIXED_ENGLISH_PREFIXES.has(firstSegment)
      ? makeRedirect(308, `/en${normalizedBare}${cleanQuery(search)}`)
      : null;
  }
  const needsNormalize =
    rawLocale !== locale || (pathname !== `/${locale}` && pathname.endsWith("/"));
  if (!needsNormalize) return null;
  const target = normalizedBare === "/" ? `/${locale}` : `/${locale}${normalizedBare}`;
  return makeRedirect(308, `${target}${cleanQuery(search)}`);
}

/**
 * Single-hop, chain-free routing resolver implementing `FRONTEND_ROUTE_MAP.md` §1, §5.1, §5.2.
 * Returns `null` when the request should continue directly to the Next.js App Router.
 */
export function resolveRoutingAction(input: RoutingInput): RoutingAction | null {
  const { pathname, search } = input;
  if (!isValidIncomingPath(pathname)) return null;
  if (pathname === "/") {
    const detected = detectLocale({
      cookieHeader: input.cookieHeader,
      acceptLanguage: input.acceptLanguage,
    });
    return makeRedirect(307, `/${detected}${cleanQuery(search)}`);
  }
  return resolveNonRootPath(pathname, search);
}
