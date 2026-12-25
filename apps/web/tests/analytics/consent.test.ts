import { describe, expect, it } from "vitest";
import {
  CONSENT_COOKIE_NAME,
  clearPostHogCookies,
  encodeConsentCookie,
  evaluateConsent,
  parseConsentCookie,
  parseCookieEntries,
  SERVER_CONSENT_SNAPSHOT,
} from "../../src/lib/analytics/consent";

describe("T-063 consent cookie, GPC precedence, and SSR snapshot safety", () => {
  it("exposes a stable frozen SERVER_CONSENT_SNAPSHOT for useSyncExternalStore", () => {
    expect(Object.isFrozen(SERVER_CONSENT_SNAPSHOT)).toBe(true);
    expect(SERVER_CONSENT_SNAPSHOT.decision).toBe("unset");
    expect(SERVER_CONSENT_SNAPSHOT.source).toBe("default");
    expect(SERVER_CONSENT_SNAPSHOT).toBe(SERVER_CONSENT_SNAPSHOT);
  });

  it("parses cookies containing '=' safely and decodes valid consent values only", () => {
    const entries = parseCookieEntries(
      "foo=a=b=c; muejam_consent=v1:granted:banner; ph_abc=123=456; bad",
    );
    expect(entries.get("foo")).toBe("a=b=c");
    expect(entries.get("ph_abc")).toBe("123=456");
    expect(parseConsentCookie(entries.get(CONSENT_COOKIE_NAME))).toEqual({
      decision: "granted",
      source: "banner",
    });
    expect(parseConsentCookie("v1:granted:preferences")).toEqual({
      decision: "granted",
      source: "preferences",
    });
    expect(parseConsentCookie("v1:denied:banner")).toEqual({
      decision: "denied",
      source: "banner",
    });
    expect(parseConsentCookie("v2:granted:banner")).toBeNull();
    expect(parseConsentCookie("garbage")).toBeNull();
    expect(parseConsentCookie(undefined)).toBeNull();
  });

  it("serializes first-party consent cookies with SameSite=Lax, Path=/, Max-Age, and HTTPS Secure", () => {
    const httpCookie = encodeConsentCookie("denied", "banner", false);
    expect(httpCookie).toContain("muejam_consent=v1:denied:banner");
    expect(httpCookie).toContain("Path=/");
    expect(httpCookie).toContain("SameSite=Lax");
    expect(httpCookie).toContain("Max-Age=15552000");
    expect(httpCookie).not.toContain("Secure");

    const httpsCookie = encodeConsentCookie("granted", "preferences", true);
    expect(httpsCookie).toContain("muejam_consent=v1:granted:preferences");
    expect(httpsCookie).toContain("Secure");
  });

  it("applies GPC precedence cleanly: overrides unset and banner grant, respects explicit preferences override", () => {
    expect(evaluateConsent(null, false)).toEqual({
      decision: "unset",
      source: "default",
      effectiveGranted: false,
      gpcActive: false,
      showBanner: true,
    });
    expect(evaluateConsent(null, true)).toEqual({
      decision: "denied",
      source: "gpc",
      effectiveGranted: false,
      gpcActive: true,
      showBanner: false,
    });
    expect(evaluateConsent({ decision: "granted", source: "banner" }, true)).toEqual({
      decision: "denied",
      source: "gpc",
      effectiveGranted: false,
      gpcActive: true,
      showBanner: false,
    });
    expect(evaluateConsent({ decision: "granted", source: "preferences" }, true)).toEqual({
      decision: "granted",
      source: "preferences",
      effectiveGranted: true,
      gpcActive: true,
      showBanner: false,
    });
    expect(evaluateConsent({ decision: "denied", source: "banner" }, false)).toEqual({
      decision: "denied",
      source: "banner",
      effectiveGranted: false,
      gpcActive: false,
      showBanner: false,
    });
  });

  it("builds expiration headers only for ph_* cookies and never touches muejam_consent", () => {
    const expired = clearPostHogCookies(
      "muejam_consent=v1:granted:banner; ph_project_posthog=abc; ph_optin=1; other=x",
      true,
    );
    expect(expired).toHaveLength(2);
    expect(expired[0]).toContain("ph_project_posthog=");
    expect(expired[0]).toContain("Path=/; Max-Age=0; SameSite=Lax; Secure");
    expect(expired[1]).toContain("ph_optin=");
  });
});
