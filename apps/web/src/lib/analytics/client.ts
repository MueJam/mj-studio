import {
  CONSENT_COOKIE_NAME,
  type ConsentSnapshot,
  type ConsentWriteDecision,
  type ConsentWriteSource,
  clearPostHogCookies,
  encodeConsentCookie,
  evaluateConsent,
  isGlobalPrivacyControlEnabled,
  parseConsentCookie,
  parseCookieEntries,
  SERVER_CONSENT_SNAPSHOT,
} from "./consent";
import {
  type AnalyticsEventMap,
  type AnalyticsEventName,
  type AnalyticsLocale,
  validateAnalyticsEvent,
} from "./events";

export const INGEST_CAPTURE_PATH = "/ingest/capture/";

export interface AnalyticsClientOptions {
  readonly readCookie?: () => string;
  readonly writeCookie?: (serialized: string) => void;
  readonly isHttps?: () => boolean;
  readonly isGpcEnabled?: () => boolean;
  readonly fetchImpl?: typeof fetch;
  readonly sendBeaconImpl?: (url: string, data: BodyInit) => boolean;
  readonly generateId?: () => string;
}

export interface AnalyticsClient {
  getSnapshot(): ConsentSnapshot;
  subscribe(listener: () => void): () => void;
  setConsent(
    decision: ConsentWriteDecision,
    source: ConsentWriteSource,
    locale: AnalyticsLocale,
  ): void;
  track<E extends AnalyticsEventName>(event: E, properties: AnalyticsEventMap[E]): boolean;
}

function defaultReadCookie(): string {
  return typeof document === "undefined" ? "" : document.cookie;
}

function defaultWriteCookie(serialized: string): void {
  if (typeof document === "undefined") return;
  // biome-ignore lint/suspicious/noDocumentCookie: synchronous consent cookie required across Safari/Firefox/Chromium before any capture
  document.cookie = serialized;
}

function defaultIsHttps(): boolean {
  return typeof window !== "undefined" && window.location.protocol === "https:";
}

function defaultGenerateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `anon-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function snapshotsEqual(a: ConsentSnapshot, b: ConsentSnapshot): boolean {
  return (
    a.decision === b.decision &&
    a.source === b.source &&
    a.effectiveGranted === b.effectiveGranted &&
    a.gpcActive === b.gpcActive &&
    a.showBanner === b.showBanner
  );
}

/**
 * Key-free, zero-dependency, consent-gated analytics transport.
 * The server `/ingest/*` route injects `POSTHOG_KEY` so client builds never need
 * or leak project keys and cannot silently no-op when unconfigured at build time.
 */
export function createAnalyticsClient(options: AnalyticsClientOptions = {}): AnalyticsClient {
  const readCookie = options.readCookie ?? defaultReadCookie;
  const writeCookie = options.writeCookie ?? defaultWriteCookie;
  const isHttps = options.isHttps ?? defaultIsHttps;
  const isGpcEnabled = options.isGpcEnabled ?? isGlobalPrivacyControlEnabled;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const generateId = options.generateId ?? defaultGenerateId;

  const listeners = new Set<() => void>();
  let cachedSnapshot: ConsentSnapshot = SERVER_CONSENT_SNAPSHOT;
  let distinctId: string | null = null;

  function computeSnapshot(): ConsentSnapshot {
    const entries = parseCookieEntries(readCookie());
    const stored = parseConsentCookie(entries.get(CONSENT_COOKIE_NAME));
    const next = evaluateConsent(stored, isGpcEnabled());
    if (!snapshotsEqual(cachedSnapshot, next)) cachedSnapshot = next;
    if (!cachedSnapshot.effectiveGranted) distinctId = null;
    return cachedSnapshot;
  }

  function dispatch(event: string, properties: Record<string, string | number | boolean>): void {
    distinctId ??= generateId();
    const body = JSON.stringify({
      event,
      distinct_id: distinctId,
      properties: {
        ...properties,
        $disable_session_recording: true,
        $autocapture: false,
      },
    });
    if (options.sendBeaconImpl !== undefined) {
      const blob = new Blob([body], { type: "text/plain;charset=UTF-8" });
      if (options.sendBeaconImpl(INGEST_CAPTURE_PATH, blob)) return;
    }
    void Promise.resolve(
      fetchImpl(INGEST_CAPTURE_PATH, {
        method: "POST",
        credentials: "omit",
        cache: "no-store",
        keepalive: true,
        headers: { "content-type": "application/json" },
        body,
      }),
    ).catch(() => undefined);
  }

  function track<E extends AnalyticsEventName>(
    event: E,
    properties: AnalyticsEventMap[E],
  ): boolean {
    if (!computeSnapshot().effectiveGranted) return false;
    const validated = validateAnalyticsEvent(
      event,
      properties as unknown as Record<string, unknown>,
    );
    if (!validated.ok) return false;
    dispatch(validated.event, validated.properties);
    return true;
  }

  function setConsent(
    decision: ConsentWriteDecision,
    source: ConsentWriteSource,
    locale: AnalyticsLocale,
  ): void {
    const prevGranted = computeSnapshot().effectiveGranted;
    writeCookie(encodeConsentCookie(decision, source, isHttps()));
    if (decision === "denied") {
      distinctId = null;
      for (const expired of clearPostHogCookies(readCookie(), isHttps())) writeCookie(expired);
    }
    const next = computeSnapshot();
    for (const listener of listeners) listener();
    if (!prevGranted && next.effectiveGranted) {
      track("consent_changed", { decision: "granted", source, locale });
    }
  }

  return {
    getSnapshot: () => computeSnapshot(),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setConsent,
    track,
  };
}

let browserSingleton: AnalyticsClient | null = null;

export function getAnalyticsClient(): AnalyticsClient {
  browserSingleton ??= createAnalyticsClient();
  return browserSingleton;
}
