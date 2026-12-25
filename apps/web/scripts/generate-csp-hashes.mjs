#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

export const WEB_ROOT = resolve(HERE, "..");
export const CSP_MANIFEST_RELATIVE_PATH = "src/lib/security/csp-hashes.generated.json";

const HTML_EXTENSION = ".html";
const EXCLUDED_HTML_NAMES = new Set(["_not-found", "_global-error", "404", "500"]);
const EXCLUDED_ROUTE_SEGMENTS = new Set(["_not-found", "_global-error"]);
const SHA256_HASH_PATTERN = /^sha256-[A-Za-z0-9+/=]+$/;

function toPosixPath(value) {
  return value.split(sep).join("/");
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sha256Hash(text) {
  return `sha256-${createHash("sha256").update(text, "utf8").digest("base64")}`;
}

function parseJsonFile(filePath, label) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid ${label} at ${filePath}: ${detail}`);
  }
}

export function extractInlineScriptHashes(html) {
  const hashes = new Set();
  const pattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let match = pattern.exec(html);
  while (match !== null) {
    const attributes = match[1] ?? "";
    if (!/(?:^|\s)src(?:\s*=|\s|$)/i.test(attributes)) {
      hashes.add(sha256Hash(match[2] ?? ""));
    }
    match = pattern.exec(html);
  }
  return [...hashes].sort();
}

export function hasInlineStyleTag(html) {
  return /<style\b/i.test(html);
}

export function routeToHtmlCandidates(route) {
  const normalized = route.trim();
  if (normalized === "" || normalized === "/") return ["index.html"];
  const trimmed = normalized.replace(/^\/+/, "").replace(/\/+$/, "");
  if (trimmed.length === 0) return ["index.html"];
  if (trimmed.split("/").some((segment) => segment === "." || segment === "..")) return [];
  return [`${trimmed}.html`, `${trimmed}/index.html`];
}

export function htmlRelativePathToRoute(relativePath) {
  const posix = toPosixPath(relativePath).replace(/^\/+/, "");
  if (!posix.endsWith(HTML_EXTENSION)) return null;
  const segments = posix.slice(0, -HTML_EXTENSION.length).split("/");
  const leaf = segments[segments.length - 1] ?? "";
  if (EXCLUDED_HTML_NAMES.has(leaf)) return null;
  if (segments.some((segment) => EXCLUDED_ROUTE_SEGMENTS.has(segment))) return null;
  if (leaf === "index") segments.pop();
  if (segments.length === 0) return "/";
  return `/${segments.join("/")}`;
}

export function listFilesRecursive(rootDir, predicate) {
  if (!existsSync(rootDir)) return [];
  const files = [];
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const fullPath = join(directory, entry.name);
      if (entry.isDirectory()) visit(fullPath);
      else if (entry.isFile() && predicate(fullPath)) files.push(fullPath);
    }
  };
  visit(rootDir);
  return files.sort();
}

export function readBuildId(nextDir) {
  const buildIdPath = join(nextDir, "BUILD_ID");
  if (!existsSync(buildIdPath)) {
    throw new Error(
      `Missing Next build id at ${buildIdPath}. Run the Next build before generating CSP hashes.`,
    );
  }
  const buildId = readFileSync(buildIdPath, "utf8").trim();
  if (buildId.length === 0) throw new Error(`Empty Next build id at ${buildIdPath}.`);
  return buildId;
}

function isStaticPrerenderRoute(route) {
  if (!route.startsWith("/")) return false;
  if (route.startsWith("/_")) return false;
  return !route.includes("[") && !route.includes("]");
}

function readPrerenderRoutes(nextDir) {
  const manifestPath = join(nextDir, "prerender-manifest.json");
  if (!existsSync(manifestPath)) return null;
  const manifest = parseJsonFile(manifestPath, "prerender manifest");
  if (!isRecord(manifest) || !isRecord(manifest.routes)) return null;
  return Object.keys(manifest.routes).filter(isStaticPrerenderRoute).sort();
}

function readHtmlPage(route, filePath, nextDir) {
  const html = readFileSync(filePath, "utf8");
  if (hasInlineStyleTag(html)) {
    throw new Error(
      `Inline <style> tag found in ${toPosixPath(relative(nextDir, filePath))} (route "${route}"). style-src is strict and forbids inline styles.`,
    );
  }
  return { scriptHashes: extractInlineScriptHashes(html) };
}

function addPageFromHtmlFile(pages, nextDir, route, filePath) {
  if (pages.has(route)) return;
  pages.set(route, readHtmlPage(route, filePath, nextDir));
}

function collectManifestPages(routes, serverAppDir, pages, nextDir) {
  for (const route of routes) {
    const filePath = routeToHtmlCandidates(route)
      .map((candidate) => join(serverAppDir, candidate))
      .find((candidate) => existsSync(candidate));
    if (filePath !== undefined) addPageFromHtmlFile(pages, nextDir, route, filePath);
  }
}

function collectFallbackPages(serverAppDir, pages, nextDir) {
  for (const filePath of listFilesRecursive(serverAppDir, (filePath) =>
    filePath.endsWith(HTML_EXTENSION),
  )) {
    const route = htmlRelativePathToRoute(relative(serverAppDir, filePath));
    if (route !== null) addPageFromHtmlFile(pages, nextDir, route, filePath);
  }
}

export function sortPagesRecord(pages) {
  const sorted = {};
  for (const route of Object.keys(pages).sort()) {
    const hashes = pages[route]?.scriptHashes ?? [];
    sorted[route] = { scriptHashes: [...new Set(hashes)].sort() };
  }
  return sorted;
}

export function computeCspManifest({ nextDir = join(WEB_ROOT, ".next") } = {}) {
  const buildId = readBuildId(nextDir);
  const serverAppDir = join(nextDir, "server", "app");
  if (!existsSync(serverAppDir)) {
    throw new Error(`Missing Next app output at ${serverAppDir}. Run the Next build first.`);
  }
  const pages = new Map();
  const routes = readPrerenderRoutes(nextDir);
  if (routes !== null) collectManifestPages(routes, serverAppDir, pages, nextDir);
  collectFallbackPages(serverAppDir, pages, nextDir);
  if (pages.size === 0) {
    throw new Error(
      `No static HTML pages found under ${serverAppDir}; cannot generate CSP hashes.`,
    );
  }
  const record = {};
  for (const route of [...pages.keys()].sort()) record[route] = pages.get(route);
  return { version: 1, buildId, pages: sortPagesRecord(record) };
}

export function writeCspManifest(
  manifest,
  outputPath = join(WEB_ROOT, CSP_MANIFEST_RELATIVE_PATH),
) {
  const normalized = {
    version: 1,
    buildId: manifest.buildId,
    pages: sortPagesRecord(manifest.pages),
  };
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
  return normalized;
}

function isValidManifestPage(page) {
  if (!isRecord(page) || !Array.isArray(page.scriptHashes)) return false;
  return page.scriptHashes.every(
    (hash) => typeof hash === "string" && SHA256_HASH_PATTERN.test(hash),
  );
}

function isValidManifestHeader(value) {
  if (!isRecord(value) || value.version !== 1) return false;
  if (typeof value.buildId !== "string" || value.buildId.trim().length === 0) return false;
  return isRecord(value.pages);
}

export function validateCspManifestShape(value) {
  if (!isValidManifestHeader(value)) return false;
  return Object.values(value.pages).every(isValidManifestPage);
}

function hashesEqual(leftPage, rightPage) {
  const left = leftPage?.scriptHashes ?? [];
  const right = rightPage?.scriptHashes ?? [];
  if (left.length !== right.length) return false;
  return left.every((hash, index) => hash === right[index]);
}

export function cspPagesEqual(left, right) {
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every(
    (route, index) => route === rightKeys[index] && hashesEqual(left[route], right[route]),
  );
}

function describePageMismatch(manifestPages, computedPages) {
  const manifestRoutes = Object.keys(manifestPages).sort();
  const computedRoutes = Object.keys(computedPages).sort();
  return {
    missingRoutes: computedRoutes.filter((route) => !manifestRoutes.includes(route)),
    staleRoutes: manifestRoutes.filter((route) => !computedRoutes.includes(route)),
    changedRoutes: computedRoutes.filter(
      (route) =>
        manifestRoutes.includes(route) && !hashesEqual(manifestPages[route], computedPages[route]),
    ),
  };
}

function summarize(manifest) {
  const pages = Object.values(manifest.pages);
  const hashCount = pages.reduce((total, page) => total + page.scriptHashes.length, 0);
  return { buildId: manifest.buildId, pageCount: pages.length, hashCount };
}

export function generateCspManifest({
  nextDir = join(WEB_ROOT, ".next"),
  outputPath = join(WEB_ROOT, CSP_MANIFEST_RELATIVE_PATH),
} = {}) {
  const manifest = computeCspManifest({ nextDir });
  const written = writeCspManifest(manifest, outputPath);
  return { ...summarize(written), manifest: written };
}

export function verifyCspManifest({
  nextDir = join(WEB_ROOT, ".next"),
  outputPath = join(WEB_ROOT, CSP_MANIFEST_RELATIVE_PATH),
} = {}) {
  if (!existsSync(outputPath)) {
    throw new Error(`Missing CSP hash manifest at ${outputPath}. Run generate-csp-hashes first.`);
  }
  const manifest = parseJsonFile(outputPath, "CSP hash manifest");
  if (!validateCspManifestShape(manifest)) {
    throw new Error(`Invalid CSP hash manifest shape at ${outputPath}.`);
  }
  const computed = computeCspManifest({ nextDir });
  if (manifest.buildId !== computed.buildId) {
    throw new Error(
      `CSP manifest buildId "${manifest.buildId}" does not match .next/BUILD_ID "${computed.buildId}".`,
    );
  }
  if (!cspPagesEqual(manifest.pages, computed.pages)) {
    const diff = describePageMismatch(manifest.pages, computed.pages);
    throw new Error(
      `CSP manifest pages do not match recomputed HTML. Missing from manifest: [${diff.missingRoutes.join(", ")}]; stale in manifest: [${diff.staleRoutes.join(", ")}]; changed hashes: [${diff.changedRoutes.join(", ")}].`,
    );
  }
  return summarize(computed);
}

function isDirectRun() {
  const entry = process.argv[1];
  if (typeof entry !== "string" || entry.length === 0) return false;
  const entryPath = resolve(entry);
  const modulePath = fileURLToPath(import.meta.url);
  if (process.platform === "win32") return entryPath.toLowerCase() === modulePath.toLowerCase();
  return entryPath === modulePath;
}

function runCli(args) {
  if (args.length === 0) {
    const result = generateCspManifest();
    console.log(
      `[csp] Wrote ${result.pageCount} page(s) with ${result.hashCount} inline script hash(es) for build ${result.buildId} -> ${CSP_MANIFEST_RELATIVE_PATH}`,
    );
    return;
  }
  if (args.length === 1 && args[0] === "--verify") {
    const result = verifyCspManifest();
    console.log(
      `[csp] Verified ${result.pageCount} page(s) with ${result.hashCount} inline script hash(es) match build ${result.buildId}.`,
    );
    return;
  }
  throw new Error("Usage: node scripts/generate-csp-hashes.mjs [--verify]");
}

if (isDirectRun()) {
  try {
    runCli(process.argv.slice(2));
  } catch (error) {
    console.error(`[csp] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
