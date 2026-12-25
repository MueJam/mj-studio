#!/usr/bin/env node
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CSP_MANIFEST_RELATIVE_PATH,
  extractInlineScriptHashes,
  hasInlineStyleTag,
  htmlRelativePathToRoute,
  listFilesRecursive,
  validateCspManifestShape,
} from "./generate-csp-hashes.mjs";
import { assertNoEmbeddedSecrets, sanitizeCloudflareNextEnv } from "./opennext-env-guard.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(HERE, "..");

const WRANGLER_REQUIREMENTS = [
  {
    label: 'main = "src/lib/http/worker-entry.ts"',
    pattern: /^\s*main\s*=\s*"src\/lib\/http\/worker-entry\.ts"\s*$/m,
  },
  {
    label: '[[services]] binding = "EDGE_API" service = "muejam-edge-api"',
    pattern:
      /^\s*\[\[services\]\]\s*$[\s\S]*?^\s*binding\s*=\s*"EDGE_API"\s*$[\s\S]*?^\s*service\s*=\s*"muejam-edge-api"\s*$/m,
  },
  {
    label: 'directory = ".open-next/assets"',
    pattern: /^\s*directory\s*=\s*"\.open-next\/assets"\s*$/m,
  },
  { label: 'binding = "ASSETS"', pattern: /^\s*binding\s*=\s*"ASSETS"\s*$/m },
  { label: "run_worker_first = true", pattern: /^\s*run_worker_first\s*=\s*true\s*$/m },
  { label: 'html_handling = "none"', pattern: /^\s*html_handling\s*=\s*"none"\s*$/m },
  { label: 'not_found_handling = "none"', pattern: /^\s*not_found_handling\s*=\s*"none"\s*$/m },
  {
    label: 'compatibility_flags includes "nodejs_compat"',
    pattern: /^\s*compatibility_flags\s*=\s*\[[^\]]*"nodejs_compat"[^\]]*\]\s*$/m,
  },
];

function toPosixPath(value) {
  return value.split(sep).join("/");
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyFile(filePath) {
  if (!existsSync(filePath)) return false;
  const stats = statSync(filePath);
  return stats.isFile() && stats.size > 0;
}

function readTrimmedFile(filePath, label) {
  if (!existsSync(filePath)) throw new Error(`Missing ${label} at ${filePath}.`);
  const value = readFileSync(filePath, "utf8").trim();
  if (value.length === 0) throw new Error(`Empty ${label} at ${filePath}.`);
  return value;
}

function parseJson(filePath, label) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid ${label} at ${filePath}: ${detail}`);
  }
}

function assertWorkerAndAssets(openNextDir) {
  const workerPath = join(openNextDir, "worker.js");
  if (!isNonEmptyFile(workerPath)) {
    throw new Error(
      `Missing OpenNext worker bundle at ${workerPath}. Run opennextjs-cloudflare build first.`,
    );
  }
  const assetsDir = join(openNextDir, "assets");
  if (!existsSync(assetsDir) || !statSync(assetsDir).isDirectory()) {
    throw new Error(
      `Missing OpenNext assets directory at ${assetsDir}. Run opennextjs-cloudflare build first.`,
    );
  }
  const envModulePath = join(openNextDir, "cloudflare", "next-env.mjs");
  if (!isNonEmptyFile(envModulePath)) {
    throw new Error(
      `Missing OpenNext env module at ${envModulePath}. Run opennextjs-cloudflare build first.`,
    );
  }
  return assetsDir;
}

function assertWranglerConfig(webRoot) {
  const wranglerPath = join(webRoot, "wrangler.toml");
  if (!existsSync(wranglerPath)) throw new Error(`Missing wrangler config at ${wranglerPath}.`);
  const source = readFileSync(wranglerPath, "utf8");
  for (const requirement of WRANGLER_REQUIREMENTS) {
    if (!requirement.pattern.test(source)) {
      throw new Error(`wrangler.toml is missing binding-relevant setting: ${requirement.label}`);
    }
  }
}

function assertAssetsBuildId(assetsDir, buildId) {
  const assetBuildIdPath = join(assetsDir, "BUILD_ID");
  if (!existsSync(assetBuildIdPath)) return;
  const assetBuildId = readFileSync(assetBuildIdPath, "utf8").trim();
  if (assetBuildId !== buildId) {
    throw new Error(
      `OpenNext assets BUILD_ID "${assetBuildId}" does not match .next/BUILD_ID "${buildId}".`,
    );
  }
}

function readCspManifest(webRoot, buildId) {
  const manifestPath = join(webRoot, CSP_MANIFEST_RELATIVE_PATH);
  if (!existsSync(manifestPath)) {
    throw new Error(
      `Missing CSP hash manifest at ${manifestPath}. Run the Next build before verifying OpenNext output.`,
    );
  }
  const manifest = parseJson(manifestPath, "CSP hash manifest");
  if (!validateCspManifestShape(manifest)) {
    throw new Error(`Invalid CSP hash manifest shape at ${manifestPath}.`);
  }
  if (manifest.buildId !== buildId) {
    throw new Error(
      `CSP manifest buildId "${manifest.buildId}" does not match .next/BUILD_ID "${buildId}".`,
    );
  }
  return manifest;
}

function routeCandidatesFromKeySuffix(suffix) {
  const trimmed = suffix.replace(/^\/+/, "").replace(/\.html$/, "");
  if (trimmed.length === 0) return ["/"];
  const segments = trimmed.split("/");
  if (segments[segments.length - 1] === "index") segments.pop();
  if (segments.length === 0) return ["/"];
  return [`/${segments.join("/")}`];
}

function routeCandidatesFromCacheKey(key) {
  const clean = key
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\.cache$/, "");
  const marker = "/$/";
  const markerIndex = clean.lastIndexOf(marker);
  const suffix = markerIndex === -1 ? clean : clean.slice(markerIndex + marker.length);
  return routeCandidatesFromKeySuffix(suffix);
}

function resolveCacheBaseDir(cacheDir, buildId) {
  const buildCacheDir = join(cacheDir, buildId);
  if (existsSync(buildCacheDir) && statSync(buildCacheDir).isDirectory()) return buildCacheDir;
  if (existsSync(cacheDir) && statSync(cacheDir).isDirectory()) return cacheDir;
  return null;
}

function collectCacheDocuments(cacheDir, buildId) {
  const baseDir = resolveCacheBaseDir(cacheDir, buildId);
  if (baseDir === null) return [];
  const documents = [];
  const cacheFiles = listFilesRecursive(baseDir, (filePath) => filePath.endsWith(".cache"));
  for (const filePath of cacheFiles) {
    const parsed = parseJson(filePath, "OpenNext cache entry");
    if (!isRecord(parsed) || typeof parsed.html !== "string" || parsed.html.length === 0) continue;
    const rel = toPosixPath(relative(baseDir, filePath)).replace(/\.cache$/, "");
    documents.push({
      source: `.open-next/cache/${toPosixPath(relative(cacheDir, filePath))}`,
      html: parsed.html,
      routes: routeCandidatesFromCacheKey(rel),
    });
  }
  return documents;
}

function htmlPathRouteCandidates(relPosix) {
  const posix = `/${relPosix}`;
  const appMarker = "/.next/server/app/";
  const appIndex = posix.indexOf(appMarker);
  if (appIndex !== -1) {
    const route = htmlRelativePathToRoute(posix.slice(appIndex + appMarker.length));
    return route === null ? [] : [route];
  }
  const pagesMarker = "/.next/server/pages/";
  const pagesIndex = posix.indexOf(pagesMarker);
  if (pagesIndex === -1) return [];
  const route = htmlRelativePathToRoute(posix.slice(pagesIndex + pagesMarker.length));
  return route === null ? [] : [route];
}

function collectHtmlDocuments(openNextDir) {
  const documents = [];
  for (const filePath of listFilesRecursive(openNextDir, (path) => path.endsWith(".html"))) {
    const rel = toPosixPath(relative(openNextDir, filePath));
    documents.push({
      source: `.open-next/${rel}`,
      html: readFileSync(filePath, "utf8"),
      routes: htmlPathRouteCandidates(rel),
    });
  }
  return documents;
}

function verifyDocumentHashes(document, route, page) {
  if (hasInlineStyleTag(document.html)) {
    throw new Error(
      `Inline <style> tag found in OpenNext HTML ${document.source} (route "${route}").`,
    );
  }
  const allowed = new Set(page.scriptHashes);
  const hashes = extractInlineScriptHashes(document.html);
  const missing = hashes.filter((hash) => !allowed.has(hash));
  if (missing.length > 0) {
    throw new Error(
      `OpenNext HTML ${document.source} (route "${route}") has inline script hash(es) missing from CSP manifest: ${missing.join(", ")}.`,
    );
  }
  return hashes.length;
}

function verifyDocuments(documents, manifest) {
  const verifiedRoutes = new Set();
  const skipped = [];
  let verifiedDocuments = 0;
  let verifiedHashes = 0;
  for (const document of documents) {
    const route = document.routes.find((candidate) => Object.hasOwn(manifest.pages, candidate));
    if (route === undefined) {
      skipped.push(document.source);
      continue;
    }
    verifiedHashes += verifyDocumentHashes(document, route, manifest.pages[route]);
    verifiedDocuments += 1;
    verifiedRoutes.add(route);
  }
  return { verifiedDocuments, verifiedPages: verifiedRoutes.size, verifiedHashes, skipped };
}

export function verifyOpenNext({ webRoot = WEB_ROOT } = {}) {
  const openNextDir = join(webRoot, ".open-next");
  const assetsDir = assertWorkerAndAssets(openNextDir);
  const strippedEnvKeys = sanitizeCloudflareNextEnv(openNextDir);
  assertNoEmbeddedSecrets(openNextDir, webRoot);
  assertWranglerConfig(webRoot);
  const buildId = readTrimmedFile(join(webRoot, ".next", "BUILD_ID"), "Next build id");
  assertAssetsBuildId(assetsDir, buildId);
  const manifest = readCspManifest(webRoot, buildId);
  const documents = [
    ...collectHtmlDocuments(openNextDir),
    ...collectCacheDocuments(join(openNextDir, "cache"), buildId),
  ];
  const result = verifyDocuments(documents, manifest);
  if (result.verifiedDocuments === 0) {
    throw new Error(
      "No mapped production HTML pages found under .open-next; CSP verification failed.",
    );
  }
  if (result.verifiedPages !== Object.keys(manifest.pages).length) {
    throw new Error(
      `OpenNext CSP verification covered ${result.verifiedPages} of ${Object.keys(manifest.pages).length} manifest page(s).`,
    );
  }
  return {
    buildId,
    manifestPages: Object.keys(manifest.pages).length,
    strippedEnvKeys,
    ...result,
  };
}

function printSummary(result) {
  console.log(
    `[opennext] Verified OpenNext worker + assets for build ${result.buildId}; CSP manifest covers ${result.manifestPages} page(s); checked ${result.verifiedDocuments} HTML document(s) across ${result.verifiedPages} page(s) (${result.verifiedHashes} inline script hash(es)).`,
  );
  if (result.skipped.length > 0) {
    const preview = result.skipped.slice(0, 5).join(", ");
    const suffix = result.skipped.length > 5 ? ", ..." : "";
    console.log(
      `[opennext] Skipped ${result.skipped.length} non-page HTML document(s): ${preview}${suffix}`,
    );
  }
  if (result.strippedEnvKeys > 0) {
    console.log(
      `[opennext] Removed ${result.strippedEnvKeys} non-public env key(s) from cloudflare/next-env.mjs; Worker vars/secrets must provide them.`,
    );
  }
}

function isDirectRun() {
  const entry = process.argv[1];
  if (typeof entry !== "string" || entry.length === 0) return false;
  const entryPath = resolve(entry);
  const modulePath = fileURLToPath(import.meta.url);
  if (process.platform === "win32") return entryPath.toLowerCase() === modulePath.toLowerCase();
  return entryPath === modulePath;
}

if (isDirectRun()) {
  try {
    printSummary(verifyOpenNext());
  } catch (error) {
    console.error(`[opennext] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
