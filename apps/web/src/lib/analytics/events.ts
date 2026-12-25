export type AnalyticsLocale = "ar" | "en";
export type AnalyticsSurface = "site" | "auth" | "app" | "studio";

export interface AnalyticsEventMap {
  readonly cta_clicked: {
    readonly ctaId: string;
    readonly surface: AnalyticsSurface;
    readonly locale: AnalyticsLocale;
    readonly destination?: string;
  };
  readonly sign_up_started: {
    readonly surface: AnalyticsSurface;
    readonly locale: AnalyticsLocale;
  };
  readonly sign_up_completed: {
    readonly locale: AnalyticsLocale;
  };
  readonly project_created: {
    readonly source: "local" | "cloud";
    readonly locale: AnalyticsLocale;
  };
  readonly first_edit_approved: {
    readonly locale: AnalyticsLocale;
    readonly surface: "studio";
  };
  readonly tool_used: {
    readonly toolId: string;
    readonly locale: AnalyticsLocale;
  };
  readonly checkout_started: {
    readonly productKey: string;
    readonly billingPeriod: "monthly" | "annual" | "one_time";
    readonly currency: string;
    readonly locale: AnalyticsLocale;
  };
  readonly checkout_completed: {
    readonly productKey: string;
    readonly billingPeriod: "monthly" | "annual" | "one_time";
    readonly currency: string;
    readonly locale: AnalyticsLocale;
  };
  readonly consent_changed: {
    /** Wire capture allows only `"granted"`; opting out emits zero network requests. */
    readonly decision: "granted";
    readonly source: "banner" | "preferences";
    readonly locale: AnalyticsLocale;
  };
}

export type AnalyticsEventName = keyof AnalyticsEventMap;

export type EventValidationResult =
  | {
      readonly ok: true;
      readonly event: AnalyticsEventName;
      readonly properties: Record<string, string | number | boolean>;
    }
  | { readonly ok: false; readonly reason: string };

const MAX_STRING_LEN = 128;
const PII_KEY_RE =
  /(email|name|phone|password|passwd|token|secret|cookie|auth|transcript|prompt|input|footage|audio|blob)/i;
const EMAIL_VALUE_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const JWT_VALUE_RE = /^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{3,}/;
const SECRET_VALUE_RE = /(?:bearer\s+\S+|[?&](?:token|code|secret|password)=)/i;

const LOCALES = new Set(["ar", "en"]);
const SURFACES = new Set(["site", "auth", "app", "studio"]);
const BILLING_PERIODS = new Set(["monthly", "annual", "one_time"]);
const PROJECT_SOURCES = new Set(["local", "cloud"]);
const CONSENT_SOURCES = new Set(["banner", "preferences"]);

const ALLOWED_KEYS: Readonly<Record<AnalyticsEventName, readonly string[]>> = {
  cta_clicked: ["ctaId", "surface", "locale", "destination"],
  sign_up_started: ["surface", "locale"],
  sign_up_completed: ["locale"],
  project_created: ["source", "locale"],
  first_edit_approved: ["locale", "surface"],
  tool_used: ["toolId", "locale"],
  checkout_started: ["productKey", "billingPeriod", "currency", "locale"],
  checkout_completed: ["productKey", "billingPeriod", "currency", "locale"],
  consent_changed: ["decision", "source", "locale"],
};

const REQUIRED_KEYS: Readonly<Record<AnalyticsEventName, readonly string[]>> = {
  cta_clicked: ["ctaId", "surface", "locale"],
  sign_up_started: ["surface", "locale"],
  sign_up_completed: ["locale"],
  project_created: ["source", "locale"],
  first_edit_approved: ["locale", "surface"],
  tool_used: ["toolId", "locale"],
  checkout_started: ["productKey", "billingPeriod", "currency", "locale"],
  checkout_completed: ["productKey", "billingPeriod", "currency", "locale"],
  consent_changed: ["decision", "source", "locale"],
};

export function sanitizeEventPath(raw: string): string {
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/";
  const base = raw.split(/[?#]/, 1)[0] ?? "/";
  return base.length > 0 ? base.slice(0, MAX_STRING_LEN) : "/";
}

function isUnsafeString(value: string): boolean {
  return (
    value.length > MAX_STRING_LEN ||
    EMAIL_VALUE_RE.test(value) ||
    JWT_VALUE_RE.test(value) ||
    SECRET_VALUE_RE.test(value)
  );
}

function checkEnumValue(key: string, value: string): boolean {
  if (key === "locale") return LOCALES.has(value);
  if (key === "surface") return SURFACES.has(value);
  if (key === "billingPeriod") return BILLING_PERIODS.has(value);
  if (key === "source") return PROJECT_SOURCES.has(value) || CONSENT_SOURCES.has(value);
  if (key === "decision") return value === "granted";
  return true;
}

function validateSpecificEnum(event: AnalyticsEventName, key: string, value: string): boolean {
  if (event === "project_created" && key === "source") return PROJECT_SOURCES.has(value);
  if (event === "consent_changed" && key === "source") return CONSENT_SOURCES.has(value);
  if (event === "first_edit_approved" && key === "surface") return value === "studio";
  return checkEnumValue(key, value);
}

function sanitizePropValue(
  event: AnalyticsEventName,
  key: string,
  raw: unknown,
): string | number | boolean | null {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (key === "destination") return sanitizeEventPath(trimmed);
  if (isUnsafeString(trimmed) || !validateSpecificEnum(event, key, trimmed)) return null;
  return trimmed;
}

function collectValidatedProps(
  event: AnalyticsEventName,
  allowed: ReadonlySet<string>,
  rawProps: Record<string, unknown>,
):
  | { ok: true; properties: Record<string, string | number | boolean> }
  | { ok: false; reason: string } {
  const output: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(rawProps)) {
    if (value === undefined) continue;
    if (PII_KEY_RE.test(key)) return { ok: false, reason: "pii_key" };
    if (!allowed.has(key)) return { ok: false, reason: "unknown_key" };
    const clean = sanitizePropValue(event, key, value);
    if (clean === null) return { ok: false, reason: "invalid_value" };
    output[key] = clean;
  }
  return { ok: true, properties: output };
}

export function validateAnalyticsEvent(
  eventName: string,
  rawProps: Record<string, unknown>,
): EventValidationResult {
  if (!Object.hasOwn(ALLOWED_KEYS, eventName)) return { ok: false, reason: "unknown_event" };
  const event = eventName as AnalyticsEventName;
  const collected = collectValidatedProps(event, new Set(ALLOWED_KEYS[event]), rawProps);
  if (!collected.ok) return collected;
  for (const reqKey of REQUIRED_KEYS[event]) {
    if (!(reqKey in collected.properties)) return { ok: false, reason: "missing_key" };
  }
  return { ok: true, event, properties: collected.properties };
}
