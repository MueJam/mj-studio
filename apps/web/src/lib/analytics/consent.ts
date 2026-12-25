export const CONSENT_COOKIE_NAME = "muejam_consent";
export const CONSENT_COOKIE_MAX_AGE_SEC = 180 * 24 * 60 * 60; // 180 days

export type ConsentDecision = "unset" | "granted" | "denied";
export type ConsentWriteDecision = "granted" | "denied";
export type ConsentSource = "default" | "banner" | "preferences" | "gpc";
export type ConsentWriteSource = "banner" | "preferences";

export interface StoredConsent {
  readonly decision: ConsentWriteDecision;
  readonly source: ConsentWriteSource;
}

export interface ConsentSnapshot {
  readonly decision: ConsentDecision;
  readonly source: ConsentSource;
  readonly effectiveGranted: boolean;
  readonly gpcActive: boolean;
  readonly showBanner: boolean;
}

/** Stable frozen snapshot returned by `useSyncExternalStore` during SSR and hydration. */
export const SERVER_CONSENT_SNAPSHOT: ConsentSnapshot = Object.freeze({
  decision: "unset",
  source: "default",
  effectiveGranted: false,
  gpcActive: false,
  showBanner: false,
});

export function parseCookieEntries(cookieHeader: string): Map<string, string> {
  const map = new Map<string, string>();
  if (cookieHeader.length === 0) return map;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (name.length === 0) continue;
    map.set(name, part.slice(eq + 1).trim());
  }
  return map;
}

export function parseConsentCookie(raw: string | undefined): StoredConsent | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  const parts = raw.trim().split(":");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  const decision = parts[1];
  const source = parts[2];
  if (decision !== "granted" && decision !== "denied") return null;
  if (source !== "banner" && source !== "preferences") return null;
  return { decision, source };
}

export function encodeConsentCookie(
  decision: ConsentWriteDecision,
  source: ConsentWriteSource,
  isHttps: boolean,
): string {
  const base = `${CONSENT_COOKIE_NAME}=v1:${decision}:${source}; Path=/; Max-Age=${CONSENT_COOKIE_MAX_AGE_SEC}; SameSite=Lax`;
  return isHttps ? `${base}; Secure` : base;
}

/**
 * Evaluates effective consent with explicit GPC precedence:
 * - GPC active overrides `unset` and `banner` grants (`denied`, `source: "gpc"`).
 * - Only an explicit `preferences` grant overrides GPC for this site.
 */
export function evaluateConsent(stored: StoredConsent | null, gpcActive: boolean): ConsentSnapshot {
  if (stored === null) {
    if (gpcActive) {
      return {
        decision: "denied",
        source: "gpc",
        effectiveGranted: false,
        gpcActive: true,
        showBanner: false,
      };
    }
    return {
      decision: "unset",
      source: "default",
      effectiveGranted: false,
      gpcActive: false,
      showBanner: true,
    };
  }
  if (gpcActive && stored.decision === "granted" && stored.source === "banner") {
    return {
      decision: "denied",
      source: "gpc",
      effectiveGranted: false,
      gpcActive: true,
      showBanner: false,
    };
  }
  return {
    decision: stored.decision,
    source: stored.source,
    effectiveGranted: stored.decision === "granted",
    gpcActive,
    showBanner: false,
  };
}

/** Returns expiration cookie strings for every `ph_*` cookie without touching `muejam_consent`. */
export function clearPostHogCookies(cookieHeader: string, isHttps: boolean): string[] {
  const entries = parseCookieEntries(cookieHeader);
  const expired: string[] = [];
  const suffix = isHttps
    ? "Path=/; Max-Age=0; SameSite=Lax; Secure"
    : "Path=/; Max-Age=0; SameSite=Lax";
  for (const name of entries.keys()) {
    if (name.startsWith("ph_")) expired.push(`${name}=; ${suffix}`);
  }
  return expired;
}

export function isGlobalPrivacyControlEnabled(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { globalPrivacyControl?: unknown };
  return nav.globalPrivacyControl === true;
}
