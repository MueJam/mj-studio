import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  fetchEdgeViewer,
  forwardableEdgeHeaders,
  getEdgeApiBaseUrl,
  parseHttpOrigin,
  resolveDevApiOrigin,
  safeNextPath,
} from "../../src/lib/http";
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
    expect(pkg.scripts["build:worker"]).toContain("opennextjs-cloudflare build");
    expect(pkg.scripts["build:worker"]).toContain("verify-opennext.mjs");
    expect(pkg.scripts["build:next"]).toBeUndefined();
    expect(pkg.scripts.typecheck).toContain("next typegen");
    expect(pkg.scripts.typecheck).toContain("tsconfig.node.json");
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
      "apps/web/scripts/generate-csp-hashes.mjs",
      "apps/web/scripts/verify-opennext.mjs",
    ];
    for (const file of required) expect(existsRepo(file), file).toBe(true);

    const wrangler = readText("apps/web/wrangler.toml");
    expect(wrangler).toContain('main = ".open-next/worker.js"');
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

describe("T-056 edge HTTP helpers", () => {
  it("validates origins and only rewrites dev /api when explicitly configured", () => {
    expect(parseHttpOrigin("http://127.0.0.1:8787/")).toBe("http://127.0.0.1:8787");
    expect(parseHttpOrigin("https://edge.example.com")).toBe("https://edge.example.com");
    expect(parseHttpOrigin("https://user:pass@edge.example.com")).toBeNull();
    expect(parseHttpOrigin("https://edge.example.com/path")).toBeNull();
    expect(parseHttpOrigin("javascript:alert(1)")).toBeNull();
    expect(parseHttpOrigin("")).toBeNull();
    expect(resolveDevApiOrigin(undefined)).toBeNull();
    expect(resolveDevApiOrigin("http://127.0.0.1:8787")).toBe("http://127.0.0.1:8787");
    expect(() => resolveDevApiOrigin("ftp://bad")).toThrow();
    expect(
      getEdgeApiBaseUrl({
        EDGE_API_ORIGIN: "http://127.0.0.1:8787",
        APP_ORIGIN: "https://muejam.com",
      }),
    ).toBe("http://127.0.0.1:8787");
    expect(getEdgeApiBaseUrl({ APP_ORIGIN: "https://muejam.com" })).toBe("https://muejam.com");
    expect(getEdgeApiBaseUrl({})).toBeNull();
  });

  it("forwards only allowlisted headers and validates safe next paths", () => {
    const picked = forwardableEdgeHeaders(
      new Headers({
        cookie: "session=abc",
        "accept-language": "ar",
        "user-agent": "vitest",
        authorization: "Bearer secret",
        "x-internal": "nope",
      }),
    );
    expect(picked.get("cookie")).toBe("session=abc");
    expect(picked.get("accept-language")).toBe("ar");
    expect(picked.get("user-agent")).toBe("vitest");
    expect(picked.has("authorization")).toBe(false);
    expect(picked.has("x-internal")).toBe(false);

    expect(safeNextPath("/ar/projects?x=1")).toBe("/ar/projects?x=1");
    expect(safeNextPath("//evil.example")).toBe("/en/projects");
    expect(safeNextPath("/\\evil")).toBe("/en/projects");
    expect(safeNextPath("https://evil.example")).toBe("/en/projects");
    expect(safeNextPath("/%2f%2fevil")).toBe("/en/projects");
    expect(safeNextPath(null)).toBe("/en/projects");
  });

  it("fetches the viewer through the edge with cookies and fails closed", async () => {
    const calls: Array<{ url: string; init: RequestInit; headers: Headers }> = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      calls.push({ url: String(url), init: init ?? {}, headers });
      return new Response(
        JSON.stringify({
          user: {
            id: "u1",
            email: "a@b.co",
            displayName: "Viewer",
            avatarUrl: null,
            mfaEnabled: false,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const viewer = await fetchEdgeViewer(new Headers({ cookie: "session=abc", "x-secret": "no" }), {
      env: { EDGE_API_ORIGIN: "http://edge.test" },
      fetchImpl,
    });
    expect(viewer?.displayName).toBe("Viewer");
    expect(calls[0]?.url).toBe("http://edge.test/api/auth/me");
    expect(calls[0]?.headers.get("cookie")).toBe("session=abc");
    expect(calls[0]?.headers.has("x-secret")).toBe(false);
    expect(calls[0]?.init.redirect).toBe("manual");
    expect(calls[0]?.init.cache).toBe("no-store");

    let called = 0;
    const noCookieFetch = (async () => {
      called += 1;
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    expect(
      await fetchEdgeViewer(new Headers(), {
        env: { EDGE_API_ORIGIN: "http://edge.test" },
        fetchImpl: noCookieFetch,
      }),
    ).toBeNull();
    expect(called).toBe(0);
  });
});
