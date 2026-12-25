import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { OG_ASSETS, STARTER_RECIPE_IDS } from "../../src/content/shared/catalog";
import {
  buildHomeJsonLd,
  buildHreflangAlternates,
  buildNoIndexMetadata,
  buildOrganizationJsonLd,
  buildPricingJsonLd,
  buildPublicMetadata,
  buildRecipeDetailJsonLd,
  buildRecipesListJsonLd,
  buildSiteLayoutMetadata,
  DEFAULT_SITE_ORIGIN,
  resolveSiteOrigin,
  serializeJsonLd,
} from "../../src/lib/seo";

const PUBLIC_ROOT = resolve(import.meta.dirname, "../../public");

describe("T-060 SEO origin, metadata, hreflang, OG & JSON-LD", () => {
  it("resolves site origin safely and rejects non-empty malformed origins", () => {
    expect(resolveSiteOrigin({})).toBe(DEFAULT_SITE_ORIGIN);
    expect(resolveSiteOrigin({ NEXT_PUBLIC_SITE_URL: "   ", APP_ORIGIN: "" })).toBe(
      DEFAULT_SITE_ORIGIN,
    );
    expect(resolveSiteOrigin({ NEXT_PUBLIC_SITE_URL: "https://studio.example.com/" })).toBe(
      "https://studio.example.com",
    );
    expect(() => resolveSiteOrigin({ NEXT_PUBLIC_SITE_URL: "ftp://muejam.com" })).toThrow();
    expect(() => resolveSiteOrigin({ NEXT_PUBLIC_SITE_URL: "https://muejam.com/path" })).toThrow();
    expect(() => resolveSiteOrigin({ APP_ORIGIN: "https://user:pass@muejam.com" })).toThrow();
  });

  it("emits layout metadata with metadataBase and /manifest.webmanifest", () => {
    const meta = buildSiteLayoutMetadata("ar", "https://muejam.com");
    expect(meta.metadataBase?.toString()).toBe("https://muejam.com/");
    expect(meta.manifest).toBe("/manifest.webmanifest");
  });

  it("emits self-canonical and per-page x-default hreflang on public routes", () => {
    const rootAlternates = buildHreflangAlternates("/", "https://muejam.com");
    expect(rootAlternates).toEqual({
      ar: "https://muejam.com/ar",
      en: "https://muejam.com/en",
      "x-default": "https://muejam.com/",
    });

    const pricingAlternates = buildHreflangAlternates("/pricing", "https://muejam.com");
    expect(pricingAlternates).toEqual({
      ar: "https://muejam.com/ar/pricing",
      en: "https://muejam.com/en/pricing",
      "x-default": "https://muejam.com/en/pricing",
    });

    const arPricing = buildPublicMetadata({
      locale: "ar",
      routeKey: "pricing",
      origin: "https://muejam.com",
    });
    expect(arPricing.alternates?.canonical).toBe("https://muejam.com/ar/pricing");
    expect(arPricing.alternates?.languages).toEqual(pricingAlternates);
    expect(arPricing.openGraph?.locale).toBe("ar_EG");
    expect(arPricing.robots).toEqual({ index: true, follow: true });
  });

  it("references only existing OG PNG assets under apps/web/public/og", () => {
    for (const [key, relPath] of Object.entries(OG_ASSETS)) {
      expect(relPath).not.toContain("early-access");
      expect(existsSync(resolve(PUBLIC_ROOT, relPath.slice(1))), `${key}: ${relPath}`).toBe(true);
    }
  });

  it("omits hreflang completely on noindex metadata", () => {
    const meta = buildNoIndexMetadata({ locale: "en", title: "Sign in" });
    expect(meta.alternates).toBeUndefined();
    expect(meta.robots).toEqual({
      index: false,
      follow: false,
      nocache: true,
      googleBot: { index: false, follow: false },
    });
  });

  it("builds truthful localized JSON-LD and escapes script terminators safely", () => {
    for (const locale of ["en", "ar"] as const) {
      const home = buildHomeJsonLd(locale, "https://muejam.com");
      expect(home).toHaveLength(2);
      expect(home[0]?.["@type"]).toBe("SoftwareApplication");
      expect(home[1]?.["@type"]).toBe("FAQPage");

      const pricing = buildPricingJsonLd(locale);
      expect(pricing["@type"]).toBe("FAQPage");

      const list = buildRecipesListJsonLd(locale, "https://muejam.com");
      expect(list.itemListElement).toHaveLength(STARTER_RECIPE_IDS.length);

      const detail = buildRecipeDetailJsonLd(locale, "founder-explainer", "https://muejam.com");
      expect(detail["@type"]).toBe("HowTo");

      const org = buildOrganizationJsonLd(locale, "https://muejam.com");
      expect(org["@type"]).toBe("Organization");

      const serialized = serializeJsonLd(home);
      expect(serialized).not.toMatch(/Offer|AggregateRating|Review/);
    }

    const escaped = serializeJsonLd({ text: "</script><script>alert(1)&x" });
    expect(escaped).not.toContain("</script>");
    expect(escaped).toContain("\\u003c/script\\u003e");
    expect(escaped).toContain("\\u0026");
  });
});
