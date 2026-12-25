import { describe, expect, it } from "vitest";
import { STARTER_RECIPES_META } from "../../src/content/shared/catalog";
import {
  buildHomeJsonLd,
  buildPricingJsonLd,
  buildPublicMetadata,
  buildRecipeDetailJsonLd,
  buildRecipesListJsonLd,
  buildSitemapEntries,
  serializeJsonLd,
} from "../../src/lib/seo";
import { OG_ASSETS } from "../../src/modules/marketing/art";
import { getRecipeArtAsset } from "../../src/modules/marketing/sections/recipe-art";

describe("T-061 pure marketing SEO & asset mapping tests", () => {
  it("maps every STARTER_RECIPES_META entry to a valid ART_MANIFEST asset", () => {
    for (const recipe of STARTER_RECIPES_META) {
      const asset = getRecipeArtAsset(recipe.art);
      expect(asset.width).toBeGreaterThan(0);
      expect(asset.height).toBeGreaterThan(0);
      expect(asset.avif.length).toBeGreaterThan(0);
      expect(asset.webp.length).toBeGreaterThan(0);
      expect(asset.alt.en.length).toBeGreaterThan(10);
      expect(asset.alt.ar.length).toBeGreaterThan(10);
    }
  });

  it("emits 20 localized URLs from buildSitemapEntries() with per-page x-default alternates", () => {
    const entries = buildSitemapEntries({ origin: "https://muejam.com" });
    expect(entries).toHaveLength(20);
    const editEn = entries.find((item) => item.url === "https://muejam.com/en/edit");
    expect(editEn?.alternates.languages).toEqual({
      ar: "https://muejam.com/ar/edit",
      en: "https://muejam.com/en/edit",
      "x-default": "https://muejam.com/en/edit",
    });
    const recipeAr = entries.find((item) => item.url === "https://muejam.com/ar/r/fast-shorts");
    expect(recipeAr?.alternates.languages).toEqual({
      ar: "https://muejam.com/ar/r/fast-shorts",
      en: "https://muejam.com/en/r/fast-shorts",
      "x-default": "https://muejam.com/en/r/fast-shorts",
    });
  });

  it("generates localized home OG image metadata for EN and AR", () => {
    const enMeta = buildPublicMetadata({
      locale: "en",
      routeKey: "home",
      ogImage: OG_ASSETS.home.src,
      origin: "https://muejam.com",
    });
    const arMeta = buildPublicMetadata({
      locale: "ar",
      routeKey: "home",
      ogImage: OG_ASSETS.homeAr.src,
      origin: "https://muejam.com",
    });
    expect(enMeta.openGraph?.images[0]?.url).toBe("https://muejam.com/og/home.png");
    expect(arMeta.openGraph?.images[0]?.url).toBe("https://muejam.com/og/home-ar.png");
    expect(enMeta.alternates?.languages["x-default"]).toBe("https://muejam.com/");
    expect(arMeta.alternates?.languages["x-default"]).toBe("https://muejam.com/");
  });

  it("serializes all JSON-LD payloads as valid parseable JSON with escaped terminators", () => {
    const payloads = [
      buildHomeJsonLd("en", "https://muejam.com"),
      buildHomeJsonLd("ar", "https://muejam.com"),
      buildPricingJsonLd("en"),
      buildPricingJsonLd("ar"),
      buildRecipesListJsonLd("en", "https://muejam.com"),
      buildRecipeDetailJsonLd("ar", "founder-explainer", "https://muejam.com"),
    ];
    for (const payload of payloads) {
      const serialized = serializeJsonLd(payload);
      expect(serialized).not.toContain("<");
      expect(serialized).not.toContain(">");
      expect(() => JSON.parse(serialized)).not.toThrow();
    }
  });
});
