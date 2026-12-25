import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  EXACT_LEGACY_REDIRECTS,
  isSafeRelativeLocation,
  RETIRED_410_PATHS,
  resolveRoutingAction,
  UNPREFIXED_ENGLISH_PREFIXES,
} from "../../src/lib/routing";

const WEB_ROOT = resolve(import.meta.dirname, "../..");
const REPO_ROOT = resolve(WEB_ROOT, "../..");
const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  ".open-next",
  ".wrangler",
  "target",
  "dist",
  "pkg",
  ".git",
]);
const MAX_COMMITTED_BYTES = 500 * 1024;
const BANNED_EXTS = /\.(?:mp4|mov|mkv|avi|webm|wav|mp3|flac|zip|tar|gz|exe|dll|so|dylib)$/i;

const DELETED_PATHS = [
  "apps/web/vite.config.ts",
  "apps/web/app.html",
  "apps/web/studio.html",
  "apps/web/tsconfig.node.json",
  "apps/web/scripts/prerender-site.tsx",
  "apps/web/src/features",
  "apps/web/src/routes",
  "apps/web/public/assets",
  "apps/web/public/site.webmanifest",
  "apps/web/src/modules/studio/touch-spike",
  "packages/ui",
  "apps/edge-api/src/middleware/html-security-headers.ts",
  "apps/edge-api/tests/security/html-security-headers.test.ts",
  "apps/web/tests/features",
  "apps/web/tests/routes/dual-html-policy.test.ts",
  "apps/web/tests/routes/hard-navigation.test.ts",
  "apps/web/tests/routes/vite-build-preview.test.ts",
  "apps/web/tests/routes/preview-server.ts",
  "apps/web/tests/site/auth-client.test.ts",
  "apps/web/tests/site/i18n-and-parity-routes.test.ts",
  "apps/web/tests/site/site-pages.test.ts",
];

function walkFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

function splitLocation(loc: string): { pathname: string; search: string } {
  const idx = loc.indexOf("?");
  return idx === -1
    ? { pathname: loc, search: "" }
    : { pathname: loc.slice(0, idx), search: loc.slice(idx) };
}

function assertFinalDestination(source: string, search = ""): void {
  const action = resolveRoutingAction({ pathname: source, search });
  expect(action?.kind, source).toBe("redirect");
  if (action?.kind !== "redirect") return;
  expect(isSafeRelativeLocation(action.location), `${source} -> ${action.location}`).toBe(true);
  const next = splitLocation(action.location);
  expect(resolveRoutingAction(next), `chain detected: ${source} -> ${action.location}`).toBeNull();
}

function assertNoStaleImports(root: string, stalePattern: RegExp): void {
  const files = walkFiles(resolve(REPO_ROOT, root)).filter((f) => /\.(?:ts|tsx|mjs)$/.test(f));
  for (const file of files) {
    expect(stalePattern.test(readFileSync(file, "utf8")), `stale import in ${file}`).toBe(false);
  }
}

describe("T-072 legacy retirement, dependency cleanup & chain-free redirect contract", () => {
  it("confirms all legacy files, directories, deps and workspace references are gone", () => {
    for (const rel of DELETED_PATHS) {
      expect(existsSync(resolve(REPO_ROOT, rel)), `must be deleted: ${rel}`).toBe(false);
    }
    const pkg = JSON.parse(readFileSync(join(WEB_ROOT, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(pkg.dependencies["@muejam/ui"]).toBeUndefined();
    expect(pkg.devDependencies.vite).toBeUndefined();
    expect(pkg.devDependencies["@vitejs/plugin-react"]).toBeUndefined();
    expect(pkg.scripts["dev:legacy"]).toBeUndefined();
    expect(pkg.scripts["build:legacy"]).toBeUndefined();
    expect(pkg.scripts["preview:legacy"]).toBeUndefined();
    expect(pkg.scripts.typecheck).not.toContain("tsconfig.node.json");

    const lockText = readFileSync(resolve(REPO_ROOT, "bun.lock"), "utf8");
    expect(lockText).not.toContain("@muejam/ui");
  });

  it("finds zero stale imports of legacy UI, routes, prerender or edge HTML middleware", () => {
    const stalePattern =
      /from\s+["'](?:@muejam\/ui|[^"']*\/features\/|[^"']*\/routes\/dual-html-policy|[^"']*\/routes\/hard-navigation|[^"']*html-security-headers)/;
    for (const root of ["apps/web/src", "apps/edge-api/src", "packages"]) {
      assertNoStaleImports(root, stalePattern);
    }
    for (const file of walkFiles(join(WEB_ROOT, "public"))) {
      expect(statSync(file).size, `${file} exceeds 500 KiB`).toBeLessThanOrEqual(
        MAX_COMMITTED_BYTES,
      );
      expect(BANNED_EXTS.test(file), `${file} banned binary`).toBe(false);
    }
  });

  it("proves zero redirect chains, safe relative targets & full tracking/functional query behavior", () => {
    for (const legacy of Object.keys(EXACT_LEGACY_REDIRECTS)) {
      assertFinalDestination(legacy);
      assertFinalDestination(`${legacy}/`, "?utm_source=x&token=abc&ref=mail");
      assertFinalDestination(`/en${legacy}`);
      assertFinalDestination(`/ar${legacy}/`, "?fbclid=1&plan=pro");
    }
    for (const prefix of UNPREFIXED_ENGLISH_PREFIXES) {
      assertFinalDestination(`/${prefix}`);
      assertFinalDestination(`/${prefix}/`, "?gclid=1&product=creator_monthly");
    }
    for (const retired of RETIRED_410_PATHS) {
      expect(resolveRoutingAction({ pathname: retired })?.kind, retired).toBe("gone");
      expect(resolveRoutingAction({ pathname: `${retired}/` })?.kind, `${retired}/`).toBe("gone");
      expect(resolveRoutingAction({ pathname: retired.toUpperCase() })?.kind).toBe("gone");
      expect(resolveRoutingAction({ pathname: `/en${retired}` })?.kind).toBe("gone");
      expect(resolveRoutingAction({ pathname: `/ar${retired}/` })?.kind).toBe("gone");
    }
    expect(
      resolveRoutingAction({ pathname: "/auth/reset-password", search: "?token=abc" }),
    ).toEqual({
      kind: "redirect",
      status: 308,
      location: "/en/auth/reset-password?token=abc",
    });
    expect(
      resolveRoutingAction({
        pathname: "/checkout",
        search: "?product=creator_monthly&utm_source=ads&fbclid=1",
      }),
    ).toEqual({
      kind: "redirect",
      status: 308,
      location: "/en/checkout?product=creator_monthly",
    });
    expect(
      resolveRoutingAction({ pathname: "/studio", search: "?project=abc-1&gclid=z&brandKitId=k1" }),
    ).toEqual({
      kind: "redirect",
      status: 308,
      location: "/en/studio/abc-1?brandKitId=k1",
    });
    expect(
      resolveRoutingAction({ pathname: "/en", search: "?utm_source=keep-no-loop" }),
    ).toBeNull();
    expect(resolveRoutingAction({ pathname: "//evil.com/login" })).toBeNull();
    expect(resolveRoutingAction({ pathname: "/\\evil.com" })).toBeNull();
    expect(resolveRoutingAction({ pathname: "/favicon.svg" })).toBeNull();
    expect(resolveRoutingAction({ pathname: "/manifest.webmanifest" })).toBeNull();
    expect(resolveRoutingAction({ pathname: "/sitemap.xml" })).toBeNull();
  });
});
