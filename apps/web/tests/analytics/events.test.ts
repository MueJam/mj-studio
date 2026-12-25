import { describe, expect, it } from "vitest";
import { sanitizeEventPath, validateAnalyticsEvent } from "../../src/lib/analytics/events";

describe("T-063 typed analytics event schema and PII scrubbing", () => {
  it("accepts all approved product events with exact allowlisted properties", () => {
    expect(
      validateAnalyticsEvent("cta_clicked", {
        ctaId: "hero-open-studio",
        surface: "site",
        locale: "en",
        destination: "/en/studio?recipe=founder-explainer#top",
      }),
    ).toEqual({
      ok: true,
      event: "cta_clicked",
      properties: {
        ctaId: "hero-open-studio",
        surface: "site",
        locale: "en",
        destination: "/en/studio",
      },
    });

    expect(validateAnalyticsEvent("sign_up_started", { surface: "auth", locale: "ar" }).ok).toBe(
      true,
    );
    expect(validateAnalyticsEvent("sign_up_completed", { locale: "en" }).ok).toBe(true);
    expect(validateAnalyticsEvent("project_created", { source: "local", locale: "ar" }).ok).toBe(
      true,
    );
    expect(
      validateAnalyticsEvent("first_edit_approved", { locale: "en", surface: "studio" }).ok,
    ).toBe(true);
    expect(validateAnalyticsEvent("tool_used", { toolId: "transcript-cut", locale: "en" }).ok).toBe(
      true,
    );
    expect(
      validateAnalyticsEvent("checkout_started", {
        productKey: "creator_monthly",
        billingPeriod: "monthly",
        currency: "EGP",
        locale: "ar",
      }).ok,
    ).toBe(true);
    expect(
      validateAnalyticsEvent("checkout_completed", {
        productKey: "creator_monthly",
        billingPeriod: "monthly",
        currency: "EGP",
        locale: "en",
      }).ok,
    ).toBe(true);
    expect(
      validateAnalyticsEvent("consent_changed", {
        decision: "granted",
        source: "banner",
        locale: "en",
      }).ok,
    ).toBe(true);
  });

  it("rejects consent_changed denied over wire, unknown events, unknown keys, and non-finite/oversized values", () => {
    expect(
      validateAnalyticsEvent("consent_changed", {
        decision: "denied",
        source: "preferences",
        locale: "en",
      }).ok,
    ).toBe(false);
    expect(validateAnalyticsEvent("unknown_event", { locale: "en" }).ok).toBe(false);
    expect(validateAnalyticsEvent("sign_up_completed", { locale: "en", extra: "nope" }).ok).toBe(
      false,
    );
    expect(
      validateAnalyticsEvent("cta_clicked", {
        ctaId: "x".repeat(129),
        surface: "site",
        locale: "en",
      }).ok,
    ).toBe(false);
  });

  it("blocks PII, emails, JWTs, secrets, footage, audio, prompt, and token queries", () => {
    expect(
      validateAnalyticsEvent("sign_up_completed", {
        locale: "en",
        email: "user@example.com",
      }).ok,
    ).toBe(false);
    expect(
      validateAnalyticsEvent("cta_clicked", {
        ctaId: "user@example.com",
        surface: "site",
        locale: "en",
      }).ok,
    ).toBe(false);
    expect(
      validateAnalyticsEvent("cta_clicked", {
        ctaId: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig",
        surface: "site",
        locale: "en",
      }).ok,
    ).toBe(false);
    expect(
      validateAnalyticsEvent("tool_used", {
        toolId: "Bearer secret-token",
        locale: "en",
      }).ok,
    ).toBe(false);
    expect(validateAnalyticsEvent("sign_up_completed", { locale: 42 }).ok).toBe(false);
    expect(sanitizeEventPath("/en/auth/reset-password?token=secret#frag")).toBe(
      "/en/auth/reset-password",
    );
    expect(sanitizeEventPath("https://evil.example/a?code=123")).toBe("/");
  });
});
