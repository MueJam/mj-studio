#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sanitizeCloudflareNextEnv } from "./opennext-env-guard.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(HERE, "..");
const OPEN_NEXT_DIR = join(WEB_ROOT, ".open-next");
const BUILD_STAMP_PATH = join(OPEN_NEXT_DIR, ".muejam-build-stamp.json");
const STATIC_ASSET_CACHE_DIR = join(OPEN_NEXT_DIR, "assets", "cdn-cgi", "_next_cache");

function resolveOpenNextCli() {
  try {
    const pkgPath = createRequire(import.meta.url).resolve("@opennextjs/cloudflare/package.json");
    const cliPath = join(dirname(pkgPath), "dist", "cli", "index.js");
    if (existsSync(cliPath)) return cliPath;
  } catch {
    // fall through to local node_modules path
  }
  const localCli = join(
    WEB_ROOT,
    "node_modules",
    "@opennextjs",
    "cloudflare",
    "dist",
    "cli",
    "index.js",
  );
  if (existsSync(localCli)) return localCli;
  throw new Error(
    "Cannot resolve @opennextjs/cloudflare CLI. Install dependencies in apps/web before building.",
  );
}

function runStep(label, command, args, env) {
  console.log(`[build-worker] ${label}`);
  const result = spawnSync(command, args, { cwd: WEB_ROOT, env, stdio: "inherit" });
  if (result.error !== undefined) {
    throw new Error(`${label} failed to start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`${label} failed with exit code ${result.status ?? "unknown"}.`);
  }
}

function removeEmbeddedEnvSecrets() {
  try {
    const removed = sanitizeCloudflareNextEnv(OPEN_NEXT_DIR);
    if (removed > 0) {
      console.log(
        `[build-worker] Removed ${removed} non-public env key(s) from .open-next/cloudflare/next-env.mjs.`,
      );
    }
  } catch (error) {
    console.error(
      `[build-worker] Failed to sanitize OpenNext env module: ${error instanceof Error ? error.message : String(error)}`,
    );
    throw error;
  }
}

function findFilesNamed(directory, fileName) {
  const found = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...findFilesNamed(fullPath, fileName));
    else if (entry.name === fileName) found.push(fullPath);
  }
  return found;
}

function removeUnservedGlobalErrorCacheEntry() {
  const cacheDir = join(OPEN_NEXT_DIR, "cache");
  if (!existsSync(cacheDir)) return 0;
  const entries = findFilesNamed(cacheDir, "_global-error.cache");
  for (const entry of entries) rmSync(entry, { force: true });
  return entries.length;
}

function populateStaticAssetsCache() {
  const source = join(OPEN_NEXT_DIR, "cache");
  rmSync(STATIC_ASSET_CACHE_DIR, { recursive: true, force: true });
  if (!existsSync(source)) {
    throw new Error(`Missing OpenNext cache directory at ${source}.`);
  }
  mkdirSync(dirname(STATIC_ASSET_CACHE_DIR), { recursive: true });
  cpSync(source, STATIC_ASSET_CACHE_DIR, { recursive: true });
  console.log("[build-worker] Populated Workers static assets incremental cache.");
}

function writeBuildStamp() {
  const buildIdPath = join(WEB_ROOT, ".next", "BUILD_ID");
  const buildId = existsSync(buildIdPath) ? readFileSync(buildIdPath, "utf8").trim() : "";
  writeFileSync(
    BUILD_STAMP_PATH,
    `${JSON.stringify({ buildId, completedAt: new Date().toISOString() })}\n`,
    "utf8",
  );
}

function main() {
  const env = {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: process.env.NEXT_TELEMETRY_DISABLED ?? "1",
  };
  rmSync(BUILD_STAMP_PATH, { force: true });
  let buildError;
  try {
    runStep("opennextjs-cloudflare build", process.execPath, [resolveOpenNextCli(), "build"], env);
  } catch (error) {
    buildError = error;
  } finally {
    // Always strip local non-public env values even if the adapter build fails mid-way.
    try {
      removeEmbeddedEnvSecrets();
    } catch (cleanupError) {
      buildError ??= cleanupError;
    }
  }
  if (buildError !== undefined) throw buildError;
  const removedErrorEntries = removeUnservedGlobalErrorCacheEntry();
  if (removedErrorEntries > 0) {
    console.log(
      "[build-worker] Removed Next's static _global-error cache entry; runtime errors render dynamic global-error.tsx with a nonce.",
    );
  }
  populateStaticAssetsCache();
  runStep("verify OpenNext output", process.execPath, [join(HERE, "verify-opennext.mjs")], env);
  writeBuildStamp();
  console.log("[build-worker] OpenNext build verified.");
}

try {
  main();
} catch (error) {
  console.error(`[build-worker] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
