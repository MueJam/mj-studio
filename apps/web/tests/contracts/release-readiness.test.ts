import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { WEB_ROOT } from "../routes/next-foundation-helpers";

const REPO_ROOT = resolve(WEB_ROOT, "../..");
const BANNED_VIDEO_EXTS = new Set([".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"]);
const MAX_PUBLIC_FILE_BYTES = 500 * 1024;

function walkFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walkFiles(full) : [full];
  });
}

describe("T-073 release readiness & Cloudflare cutover contracts", () => {
  it("keeps apps/web/wrangler.toml pinned to EDGE_API, ASSETS & worker-first OpenNext routing", () => {
    const wrangler = readFileSync(resolve(WEB_ROOT, "wrangler.toml"), "utf8");
    expect(wrangler).toContain('name = "muejam-web"');
    expect(wrangler).toContain('main = "src/lib/http/worker-entry.ts"');
    expect(wrangler).toContain('binding = "ASSETS"');
    expect(wrangler).toContain("run_worker_first = true");
    expect(wrangler).toContain('html_handling = "none"');
    expect(wrangler).toContain('not_found_handling = "none"');
    expect(wrangler).toContain('binding = "EDGE_API"');
    expect(wrangler).toContain('service = "muejam-edge-api"');
  });

  it("enforces /api/* -> Hono, isolated static assets -> ASSETS, documents -> OpenNext precedence", () => {
    const entry = readFileSync(resolve(WEB_ROOT, "src/lib/http/worker-entry.ts"), "utf8");
    const apiIdx = entry.indexOf("routeApiRequest(request, env)");
    const assetIdx = entry.indexOf("serveStaticAsset(request, env)");
    const openNextIdx = entry.indexOf("openNextWorker.fetch(request, env, ctx)");
    expect(apiIdx).toBeGreaterThan(-1);
    expect(assetIdx).toBeGreaterThan(apiIdx);
    expect(openNextIdx).toBeGreaterThan(assetIdx);
    expect(entry).toContain('"Cross-Origin-Embedder-Policy": "require-corp"');
    expect(entry).toContain('"Cross-Origin-Resource-Policy": "same-origin"');
    expect(entry).toContain('"X-Content-Type-Options": "nosniff"');
  });

  it("ships docs/runbooks/frontend-cutover.md with all required operational sections & blank sign-off", () => {
    const runbookPath = resolve(REPO_ROOT, "docs/runbooks/frontend-cutover.md");
    expect(existsSync(runbookPath)).toBe(true);
    const md = readFileSync(runbookPath, "utf8");
    for (const heading of [
      "Pre-Flight Blockers",
      "Deploy Order",
      "Route Ownership",
      "Cache Invalidation",
      "Smoke Verification",
      "Analytics Consent Smoke",
      "Rollback",
      "Post-Cutover Field",
      "Owner Sign-Off",
    ]) {
      expect(md, heading).toContain(heading);
    }
    expect(md).toContain("data-routes.ts:358");
    expect(md).toContain("wrangler rollback");
    expect(md).toContain("Pending");
  });

  it("enforces zero >500 KiB assets and zero banned video binaries under apps/web/public/", () => {
    const files = walkFiles(resolve(WEB_ROOT, "public"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const rel = relative(WEB_ROOT, file).replace(/\\/g, "/");
      expect(BANNED_VIDEO_EXTS.has(extname(file).toLowerCase()), rel).toBe(false);
      expect(statSync(file).size, rel).toBeLessThanOrEqual(MAX_PUBLIC_FILE_BYTES);
    }
  });
});
