import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildManifestConfig,
  buildRobotsConfig,
  buildSitemapEntries,
  CONTENT_LAST_MODIFIED,
  getPrivateRoutePrefixes,
  isIndexableRoute,
} from "../../src/lib/seo";

const WEB_ROOT = resolve(import.meta.dirname, "../..");
const PUBLIC_ROOT = resolve(WEB_ROOT, "public");

describe("T-060 sitemap, robots, manifest & route indexability", () => {
  it("emits all 20 open && implemented localized routes by default with deterministic lastModified", () => {
    const entries = buildSitemapEntries();
    expect(entries).toHaveLength(20);
    expect(entries.map((e) => e.url).sort()).toEqual([
      "https://muejam.com/ar",
      "https://muejam.com/ar/about",
      "https://muejam.com/ar/docs",
      "https://muejam.com/ar/edit",
      "https://muejam.com/ar/for-agencies",
      "https://muejam.com/ar/pricing",
      "https://muejam.com/ar/r/editorial",
      "https://muejam.com/ar/r/fast-shorts",
      "https://muejam.com/ar/r/founder-explainer",
      "https://muejam.com/ar/recipes",
      "https://muejam.com/en",
      "https://muejam.com/en/about",
      "https://muejam.com/en/docs",
      "https://muejam.com/en/edit",
      "https://muejam.com/en/for-agencies",
      "https://muejam.com/en/pricing",
      "https://muejam.com/en/r/editorial",
      "https://muejam.com/en/r/fast-shorts",
      "https://muejam.com/en/r/founder-explainer",
      "https://muejam.com/en/recipes",
    ]);
    for (const entry of entries) {
      expect(entry.lastModified).toBe(CONTENT_LAST_MODIFIED);
    }
    const homeEn = entries.find((e) => e.url === "https://muejam.com/en");
    expect(homeEn?.alternates.languages).toEqual({
      ar: "https://muejam.com/ar",
      en: "https://muejam.com/en",
      "x-default": "https://muejam.com/",
    });
    expect(readFileSync(resolve(WEB_ROOT, "src/app/sitemap.ts"), "utf8")).toContain(
      "buildSitemapEntries()",
    );
  });

  it("projects exactly 20 localized URLs (7 static + 3 starter recipes x 2 locales) when unimplemented are included", () => {
    const entries = buildSitemapEntries({
      origin: "https://muejam.com",
      includeUnimplemented: true,
    });
    expect(entries).toHaveLength(20);

    const pricingEn = entries.find((e) => e.url === "https://muejam.com/en/pricing");
    expect(pricingEn?.alternates.languages).toEqual({
      ar: "https://muejam.com/ar/pricing",
      en: "https://muejam.com/en/pricing",
      "x-default": "https://muejam.com/en/pricing",
    });

    const gated = [
      "/speak",
      "/enhance",
      "/publish",
      "/creators",
      "/contact",
      "/legal",
      "/privacy",
      "/terms",
      "/demo",
      "/ai-demo",
    ];
    for (const entry of entries) {
      for (const bad of [...gated, ...getPrivateRoutePrefixes()]) {
        expect(entry.url.includes(bad), `${entry.url} should not include ${bad}`).toBe(false);
      }
    }
  });

  it("normalizes locale prefixes and trailing slashes in isIndexableRoute()", () => {
    expect(isIndexableRoute("/")).toBe(true);
    expect(isIndexableRoute("/en")).toBe(true);
    expect(isIndexableRoute("/ar/")).toBe(true);
    expect(isIndexableRoute("/pricing")).toBe(true);
    expect(isIndexableRoute("/en/pricing/")).toBe(true);
    expect(isIndexableRoute("/ar/r/founder-explainer")).toBe(true);

    expect(isIndexableRoute("/speak")).toBe(false);
    expect(isIndexableRoute("/en/creators")).toBe(false);
    expect(isIndexableRoute("/sign-in")).toBe(false);
    expect(isIndexableRoute("/ar/sign-in")).toBe(false);
    expect(isIndexableRoute("/en/studio/550e8400-e29b-41d4-a716-446655440000")).toBe(false);
    expect(isIndexableRoute("/projects")).toBe(false);
    expect(isIndexableRoute("/ar/admin/payments")).toBe(false);
    expect(isIndexableRoute("/unknown-route")).toBe(false);
  });

  it("serves clean robots.txt pointing to /sitemap.xml with public/robots.txt removed", () => {
    expect(existsSync(resolve(PUBLIC_ROOT, "robots.txt"))).toBe(false);
    const result = buildRobotsConfig("https://muejam.com");
    expect(result.sitemap).toBe("https://muejam.com/sitemap.xml");
    expect(result.sitemap).not.toContain("sitemap-index");
    expect(result.rules).toEqual({ userAgent: "*", allow: "/" });
    expect(readFileSync(resolve(WEB_ROOT, "src/app/robots.ts"), "utf8")).toContain(
      "buildRobotsConfig()",
    );
  });

  it("emits Cairo Print web app manifest referencing existing icons", () => {
    const result = buildManifestConfig();
    expect(result.name).toBe("Muejam Studio");
    expect(result.short_name).toBe("Muejam");
    expect(result.background_color).toBe("#F6F0E6");
    expect(result.theme_color).toBe("#F6F0E6");
    expect(result.display).toBe("standalone");
    expect(result.icons).toHaveLength(5);
    for (const icon of result.icons) {
      expect(existsSync(resolve(PUBLIC_ROOT, icon.src.slice(1))), icon.src).toBe(true);
    }
    expect(readFileSync(resolve(WEB_ROOT, "src/app/manifest.ts"), "utf8")).toContain(
      "buildManifestConfig()",
    );
  });
});
