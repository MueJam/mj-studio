import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOCALE,
  detectLocale,
  getLocaleDirection,
  isLocale,
  LOCALE_COOKIE,
  localizePath,
  parseLocalePath,
  resolveLocaleRedirect,
  SUPPORTED_LOCALES,
} from "../../src/lib/locale";
import {
  buildCsp,
  buildSecurityHeaders,
  classifySurface,
  createNonce,
  staticHashesForPath,
  validateCspManifest,
} from "../../src/lib/security";
import { existsRepo, readText, WEB_ROOT } from "./next-foundation-helpers";

const VALID_MANIFEST = {
  version: 1,
  buildId: "test-build",
  pages: { "/en": { scriptHashes: ["sha256-abc123"] } },
};
const VALID_HASH = "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

describe("T-056 package, config and scope invariants", () => {
  const pkg = JSON.parse(readText("apps/web/package.json")) as {
    scripts: Record<string, string>;
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
  };

  it("pins the approved quarantine-compliant toolchain and Next-first scripts", () => {
    expect(pkg.dependencies.next).toBe("16.5.3");
    expect(pkg.dependencies.react).toBe("19.3.1");
    expect(pkg.dependencies["react-dom"]).toBe("19.3.1");
    expect(pkg.dependencies["lucide-react"]).toBe("1.94.0");
    expect(pkg.dependencies["@base-ui/react"]).toBe("1.9.0");
    expect(pkg.devDependencies.typescript).toBe("7.1.2");
    expect(pkg.devDependencies.tailwindcss).toBe("4.3.5");
    expect(pkg.devDependencies["@tailwindcss/postcss"]).toBe("4.3.5");
    expect(pkg.devDependencies["@opennextjs/cloudflare"]).toBe("1.21.1");
    expect(pkg.devDependencies.wrangler).toBe("4.160.1");
    expect(pkg.devDependencies["playwright-core"]).toBe("1.66.0");
    expect(pkg.devDependencies["@playwright/test"]).toBeUndefined();
    expect(pkg.scripts.dev).toBe("next dev");
    expect(pkg.scripts.build).toBe("node scripts/build-next.mjs");
    expect(pkg.scripts["build:worker"]).toBe("node scripts/build-worker.mjs");
    const buildWorker = readText("apps/web/scripts/build-worker.mjs");
    expect(buildWorker).toContain("opennextjs-cloudflare build");
    expect(buildWorker).toContain("verify-opennext.mjs");
    expect(pkg.scripts["build:next"]).toBeUndefined();
    expect(pkg.scripts.typecheck).toContain("next typegen");
    expect(pkg.scripts.typecheck).not.toContain("tsconfig.node.json");
  });

  it("declares all required foundation files and OpenNext worker assets config", () => {
    const required = [
      "apps/web/next.config.ts",
      "apps/web/open-next.config.ts",
      "apps/web/wrangler.toml",
      "apps/web/postcss.config.mjs",
      "apps/web/tsconfig.json",
      "apps/web/.gitignore",
      "apps/web/src/proxy.ts",
      "apps/web/src/app/global-not-found.tsx",
      "apps/web/src/app/(site)/[locale]/layout.tsx",
      "apps/web/src/app/(site)/[locale]/(marketing)/page.tsx",
      "apps/web/src/app/(auth)/[locale]/layout.tsx",
      "apps/web/src/app/(auth)/[locale]/(auth)/sign-in/page.tsx",
      "apps/web/src/app/(app)/[locale]/layout.tsx",
      "apps/web/src/app/(app)/[locale]/(workspace)/projects/page.tsx",
      "apps/web/src/app/(studio)/[locale]/layout.tsx",
      "apps/web/src/app/(studio)/[locale]/studio/page.tsx",
      "apps/web/src/styles/foundation.css",
      "apps/web/scripts/build-next.mjs",
      "apps/web/scripts/build-worker.mjs",
      "apps/web/scripts/generate-csp-hashes.mjs",
      "apps/web/scripts/opennext-env-guard.mjs",
      "apps/web/scripts/verify-opennext.mjs",
      "apps/web/src/lib/http/worker-entry.ts",
      "apps/web/src/lib/http/edge-proxy.ts",
      "apps/web/src/lib/http/origin.ts",
    ];
    for (const file of required) expect(existsRepo(file), file).toBe(true);

    const wrangler = readText("apps/web/wrangler.toml");
    expect(wrangler).toContain('main = "src/lib/http/worker-entry.ts"');
    expect(wrangler).toContain('binding = "EDGE_API"');
    expect(wrangler).toContain('service = "muejam-edge-api"');
    expect(wrangler).toContain('directory = ".open-next/assets"');
    expect(wrangler).toContain('binding = "ASSETS"');
    expect(wrangler).toContain("run_worker_first = true");
    expect(wrangler).toContain('html_handling = "none"');
    expect(wrangler).toContain('not_found_handling = "none"');
    const compat = /compatibility_date\s*=\s*"(\d{4}-\d{2}-\d{2})"/.exec(wrangler)?.[1] ?? "";
    expect(compat >= "2026-11-10").toBe(true);

    const nextConfig = readText("apps/web/next.config.ts");
    expect(nextConfig).toContain("PHASE_DEVELOPMENT_SERVER");
    expect(nextConfig).toContain("skipTrailingSlashRedirect");
    expect(nextConfig).toContain("globalNotFound");
    expect(nextConfig).toContain("generateBuildId");

    const ignore = readText("apps/web/.gitignore");
    for (const line of [".next/", ".open-next/", ".wrangler/", "next-env.d.ts", "*.tsbuildinfo"]) {
      expect(ignore).toContain(line);
    }
    const tsconfig = JSON.parse(readText("apps/web/tsconfig.json")) as {
      compilerOptions: { resolveJsonModule?: boolean; plugins?: Array<{ name: string }> };
      include: string[];
    };
    expect(tsconfig.compilerOptions.resolveJsonModule).toBe(true);
    expect(tsconfig.compilerOptions.plugins?.some((plugin) => plugin.name === "next")).toBe(true);
    expect(tsconfig.include.some((entry) => entry.includes(".next/types"))).toBe(true);
    expect(readText("apps/web/src/styles/foundation.css")).toContain('@import "tailwindcss"');
    expect(existsSync(resolve(WEB_ROOT, "src/app/api"))).toBe(false);
    expect(readText("apps/web/src/proxy.ts")).toContain("api(?:/|$)");
    const openNextConfig = readText("apps/web/open-next.config.ts");
    expect(openNextConfig).toContain("static-assets-incremental-cache");
    expect(openNextConfig).toContain("incrementalCache: staticAssetsIncrementalCache");
    expect(existsRepo("apps/web/public/wasm/csp-probe.txt")).toBe(true);
  });

  it("keeps server-only code free of db imports and client secrets", () => {
    for (const rel of [
      "apps/web/src/lib/http/index.ts",
      "apps/web/src/lib/security/index.ts",
      "apps/web/src/lib/locale/index.ts",
    ]) {
      const source = readText(rel);
      expect(source).not.toContain("@muejam/db");
      expect(source).not.toContain("NEXT_PUBLIC_");
      expect(source).not.toContain("DATABASE_URL");
    }
  });
});

describe("T-056 locale policy", () => {
  it("detects cookie, Accept-Language q-values and safe fallbacks", () => {
    expect(SUPPORTED_LOCALES).toEqual(["ar", "en"]);
    expect(DEFAULT_LOCALE).toBe("en");
    expect(LOCALE_COOKIE).toBe("muejam_locale");
    expect(isLocale("ar")).toBe(true);
    expect(isLocale("fr")).toBe(false);
    expect(getLocaleDirection("ar")).toBe("rtl");
    expect(getLocaleDirection("en")).toBe("ltr");
    expect(detectLocale({})).toBe("en");
    expect(
      detectLocale({ cookieHeader: `x=1; ${LOCALE_COOKIE}=ar`, acceptLanguage: "en-US,en;q=0.9" }),
    ).toBe("ar");
    expect(detectLocale({ acceptLanguage: "en;q=0.5, ar-EG;q=0.9" })).toBe("ar");
    expect(detectLocale({ acceptLanguage: "ar;q=0, en;q=0.8" })).toBe("en");
    expect(detectLocale({ acceptLanguage: "fr-FR, ar;q=0.7" })).toBe("ar");
    expect(detectLocale({ cookieHeader: `${LOCALE_COOKIE}=de`, acceptLanguage: "ar" })).toBe("ar");
    expect(detectLocale({ acceptLanguage: "%%%" })).toBe("en");
  });

  it("parses and localizes paths without double-prefixing", () => {
    expect(parseLocalePath("/ar/projects")).toEqual({
      locale: "ar",
      pathname: "/projects",
      hasLocalePrefix: true,
    });
    expect(parseLocalePath("/projects")).toEqual({
      locale: "en",
      pathname: "/projects",
      hasLocalePrefix: false,
    });
    expect(localizePath("ar", "/projects?x=1#top")).toBe("/ar/projects?x=1#top");
    expect(localizePath("en", "/")).toBe("/en");
    expect(localizePath("ar", "/ar/studio")).toBe("/ar/studio");
    expect(localizePath("en", "https://muejam.com")).toBe("https://muejam.com");
  });

  it("resolves root 307 and uppercase/trailing-slash 308 without touching unsupported locales", () => {
    expect(resolveLocaleRedirect({ pathname: "/", cookieHeader: `${LOCALE_COOKIE}=ar` })).toEqual({
      status: 307,
      location: "/ar",
    });
    expect(resolveLocaleRedirect({ pathname: "/", acceptLanguage: "ar-EG,ar;q=0.9" })).toEqual({
      status: 307,
      location: "/ar",
    });
    expect(resolveLocaleRedirect({ pathname: "/", acceptLanguage: "en-US" })).toEqual({
      status: 307,
      location: "/en",
    });
    expect(resolveLocaleRedirect({ pathname: "/EN/projects", search: "?x=1" })).toEqual({
      status: 308,
      location: "/en/projects?x=1",
    });
    expect(resolveLocaleRedirect({ pathname: "/ar/studio/", search: "?a=1" })).toEqual({
      status: 308,
      location: "/ar/studio?a=1",
    });
    expect(resolveLocaleRedirect({ pathname: "/en" })).toBeNull();
    expect(resolveLocaleRedirect({ pathname: "/fr/foo" })).toBeNull();
    expect(resolveLocaleRedirect({ pathname: "/studioevil" })).toBeNull();
    expect(resolveLocaleRedirect({ pathname: "/studio" })).toEqual({
      status: 308,
      location: "/en/studio",
    });
    expect(resolveLocaleRedirect({ pathname: "/projects/new", search: "?tab=1" })).toEqual({
      status: 308,
      location: "/en/projects/new?tab=1",
    });
    expect(
      resolveLocaleRedirect({ pathname: "/auth/reset-password", search: "?token=abc" }),
    ).toEqual({ status: 308, location: "/en/auth/reset-password?token=abc" });
    expect(resolveLocaleRedirect({ pathname: "/auth/verify-email" })).toEqual({
      status: 308,
      location: "/en/auth/verify-email",
    });
    expect(resolveLocaleRedirect({ pathname: "/studio/" })).toEqual({
      status: 308,
      location: "/en/studio",
    });
  });
});

describe("T-056 CSP and surface security", () => {
  it("classifies Studio, auth, workspace, admin, site and assets exactly", () => {
    expect(classifySurface("/en/studio")).toBe("studio");
    expect(classifySurface("/ar/studio/deep/path")).toBe("studio");
    expect(classifySurface("/studioevil")).toBe("site");
    expect(classifySurface("/en/sign-in")).toBe("auth");
    expect(classifySurface("/ar/auth/reset-password")).toBe("auth");
    expect(classifySurface("/en/projects")).toBe("app");
    expect(classifySurface("/en/tools/jobs")).toBe("app");
    expect(classifySurface("/en/admin/payments")).toBe("admin");
    expect(classifySurface("/en")).toBe("site");
    expect(classifySurface("/_next/static/chunks/app.js")).toBe("asset");
    expect(classifySurface("/wasm/muejam_kernel_bg.wasm")).toBe("wasm");
  });

  it("builds strict static-hash, dynamic-nonce and Studio CSP policies", () => {
    const staticCsp = buildCsp({ surface: "site", mode: "static", scriptHashes: [VALID_HASH] });
    expect(staticCsp).toContain(`script-src 'self' '${VALID_HASH}'`);
    expect(staticCsp).toContain("style-src 'self'");
    expect(staticCsp).not.toContain("nonce-");
    expect(staticCsp).not.toContain("unsafe-inline");
    expect(staticCsp).not.toContain("unsafe-eval");
    expect(staticCsp).not.toContain("wasm-unsafe-eval");

    const dynamicCsp = buildCsp({ surface: "app", mode: "dynamic", nonce: "abc123" });
    expect(dynamicCsp).toContain("script-src 'self' 'nonce-abc123'");
    expect(dynamicCsp).toContain("style-src 'self' 'nonce-abc123'");
    expect(dynamicCsp).not.toContain("sha256-");
    expect(dynamicCsp).not.toContain("wasm-unsafe-eval");
    expect(dynamicCsp).toContain("form-action 'self' https://accept.paymob.com");

    const studioCsp = buildCsp({ surface: "studio", mode: "dynamic", nonce: "n1" });
    expect(studioCsp).toContain("'wasm-unsafe-eval'");
    expect(studioCsp).toContain("form-action 'self'");
    expect(studioCsp).not.toContain("accept.paymob.com");
    expect(studioCsp).toContain("worker-src 'self'");
    expect(studioCsp).toContain("frame-ancestors 'none'");

    const devCsp = buildCsp({ surface: "site", mode: "development", nonce: "devnonce" });
    expect(devCsp).toContain("'unsafe-eval'");
    expect(devCsp).toContain("ws:");
    expect(() => buildCsp({ surface: "app", mode: "dynamic" })).toThrow();
    expect(() => buildCsp({ surface: "site", mode: "static", scriptHashes: [] })).toThrow();
  });

  it("emits COOP/COEP/CORP and cache policies per surface", () => {
    const studio = buildSecurityHeaders("studio", "csp");
    expect(studio["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    expect(studio["Cross-Origin-Embedder-Policy"]).toBe("require-corp");
    expect(studio["Cross-Origin-Resource-Policy"]).toBe("same-origin");
    expect(studio["Cache-Control"]).toBe("private, no-cache");
    expect(studio["Content-Security-Policy"]).toBe("csp");

    const app = buildSecurityHeaders("app", "csp");
    expect(app["Cross-Origin-Opener-Policy"]).toBe("same-origin-allow-popups");
    expect(app["Cross-Origin-Embedder-Policy"]).toBeUndefined();
    expect(app["Cache-Control"]).toBe("private, no-store");

    const site = buildSecurityHeaders("site", "csp");
    expect(site["Cross-Origin-Opener-Policy"]).toBe("same-origin-allow-popups");
    expect(site["Cache-Control"]).toBeUndefined();

    const asset = buildSecurityHeaders("asset", "csp");
    expect(asset["Cache-Control"]).toBe("public, max-age=31536000, immutable");
    expect(asset["Cross-Origin-Embedder-Policy"]).toBe("require-corp");
    const wasm = buildSecurityHeaders("wasm", "csp");
    expect(wasm["Cache-Control"]).toBe("public, max-age=0, must-revalidate");
    expect(wasm["Cache-Control"]).not.toContain("immutable");
    expect(wasm["Content-Security-Policy"]).toBe("csp");
    expect(wasm["Cross-Origin-Opener-Policy"]).toBe("same-origin-allow-popups");
    expect(wasm["Cross-Origin-Embedder-Policy"]).toBe("require-corp");
    expect(wasm["Cross-Origin-Resource-Policy"]).toBe("same-origin");
  });

  it("creates unique nonces and validates exact static manifest lookup", () => {
    const first = createNonce();
    const second = createNonce();
    expect(first).not.toBe(second);
    expect(first.length).toBeGreaterThanOrEqual(16);
    expect(validateCspManifest(VALID_MANIFEST)).toBe(true);
    expect(validateCspManifest({ version: 2 })).toBe(false);
    expect(
      validateCspManifest({ ...VALID_MANIFEST, pages: { "/en": { scriptHashes: ["bad"] } } }),
    ).toBe(false);
    expect(staticHashesForPath(VALID_MANIFEST, "/en")).toEqual(["sha256-abc123"]);
    expect(staticHashesForPath(VALID_MANIFEST, "/en/missing")).toBeNull();
  });
});
