import { beforeEach, describe, expect, it } from "vitest";
import { createAnalyticsClient } from "../../src/lib/analytics/client";

interface CapturedCall {
  readonly url: string;
  readonly payload: {
    readonly event: string;
    readonly distinct_id: string;
    readonly properties: Record<string, unknown>;
  };
  readonly init: RequestInit;
}

function makeEnv() {
  let cookieJar = "";
  let gpc = false;
  const calls: CapturedCall[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      payload: JSON.parse(String(init?.body)) as CapturedCall["payload"],
      init: init ?? {},
    });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  const client = createAnalyticsClient({
    readCookie: () => cookieJar,
    writeCookie: (serialized) => {
      const [pair] = serialized.split(";");
      const eq = pair?.indexOf("=") ?? -1;
      if (eq === -1) return;
      const name = pair?.slice(0, eq).trim() ?? "";
      const val = pair?.slice(eq + 1) ?? "";
      const parts = cookieJar
        .split(";")
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && !s.startsWith(`${name}=`));
      if (!serialized.includes("Max-Age=0")) parts.push(`${name}=${val}`);
      cookieJar = parts.join("; ");
    },
    isHttps: () => true,
    isGpcEnabled: () => gpc,
    fetchImpl,
  });
  return {
    client,
    calls,
    getCookies: () => cookieJar,
    setCookieRaw: (value: string) => {
      cookieJar = value;
    },
    setGpc: (value: boolean) => {
      gpc = value;
    },
  };
}

describe("T-063 key-free consent-gated analytics client", () => {
  beforeEach(() => {
    // fresh instance per test
  });

  it("emits zero requests and zero IDs when unset, denied, or GPC-blocked", () => {
    const env = makeEnv();
    expect(env.client.track("sign_up_started", { surface: "auth", locale: "en" })).toBe(false);
    expect(env.calls).toHaveLength(0);
    expect(env.getCookies()).toBe("");

    env.client.setConsent("denied", "banner", "en");
    expect(env.client.track("sign_up_started", { surface: "auth", locale: "en" })).toBe(false);
    expect(env.calls).toHaveLength(0);

    env.setGpc(true);
    env.setCookieRaw("muejam_consent=v1:granted:banner");
    expect(env.client.track("cta_clicked", { ctaId: "hero", surface: "site", locale: "en" })).toBe(
      false,
    );
    expect(env.calls).toHaveLength(0);
  });

  it("dispatches key-free first-party payloads after opt-in and sends zero requests on revoke", () => {
    const env = makeEnv();
    env.setCookieRaw("ph_legacy=abc");
    env.client.setConsent("granted", "banner", "en");
    expect(env.calls).toHaveLength(1);
    expect(env.calls[0]?.url).toBe("/ingest/capture/");
    expect(env.calls[0]?.init.credentials).toBe("omit");
    expect(env.calls[0]?.init.cache).toBe("no-store");
    expect(env.calls[0]?.payload.event).toBe("consent_changed");
    expect("api_key" in (env.calls[0]?.payload ?? {})).toBe(false);
    expect(env.calls[0]?.payload.properties.$disable_session_recording).toBe(true);
    expect(env.calls[0]?.payload.properties.$autocapture).toBe(false);
    const id = env.calls[0]?.payload.distinct_id ?? "";
    expect(id.length).toBeGreaterThan(10);

    expect(
      env.client.track("cta_clicked", {
        ctaId: "hero-start",
        surface: "site",
        locale: "en",
        destination: "/en/studio?token=leak",
      }),
    ).toBe(true);
    expect(env.calls).toHaveLength(2);
    expect(env.calls[1]?.payload.properties.destination).toBe("/en/studio");

    // Revoking clears ph_* cookies and sends zero additional network requests
    env.client.setConsent("denied", "preferences", "en");
    expect(env.calls).toHaveLength(2);
    expect(env.getCookies()).not.toContain("ph_legacy=");
    expect(env.getCookies()).toContain("muejam_consent=v1:denied:preferences");
    expect(env.client.track("sign_up_completed", { locale: "en" })).toBe(false);
    expect(env.calls).toHaveLength(2);
  });

  it("allows explicit preferences opt-in under GPC while honoring default GPC denial", () => {
    const env = makeEnv();
    env.setGpc(true);
    expect(env.client.getSnapshot().effectiveGranted).toBe(false);
    env.client.setConsent("granted", "preferences", "ar");
    expect(env.client.getSnapshot().effectiveGranted).toBe(true);
    expect(env.getCookies()).toContain("muejam_consent=v1:granted:preferences");
    expect(env.calls).toHaveLength(1);
    expect(env.calls[0]?.payload.event).toBe("consent_changed");
  });
});
