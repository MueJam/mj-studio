import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import {
  buildHtmlHeaders,
  HTML_NONCE_BYTES,
  injectNonceIntoHtml,
  resolveHtmlDocument,
} from "./src/routes/dual-html-policy";

const WEB_ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)));

function prerenderSitePlugin(): Plugin {
  let outDir = resolve(WEB_ROOT, "dist");
  return {
    name: "muejam-site-prerender",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      execFileSync("bun", [resolve(WEB_ROOT, "scripts/prerender-site.tsx"), outDir], {
        cwd: WEB_ROOT,
        stdio: "pipe",
        env: { ...process.env, NODE_ENV: "development" },
      });
    },
  };
}

/**
 * Vite refuses to transform imports that resolve inside `public/`, which breaks the staged
 * kernel glue (`dynamic import("/wasm/muejam_kernel.js")`) during `vite dev`. Serve that glue
 * verbatim before Vite's transform middleware so the real WASM kernel loads in dev too.
 */
const DEV_WASM_JS_PATH = /^\/wasm\/[A-Za-z0-9._-]+\.js$/;

function tryServeDevWasm(req: IncomingMessage, res: ServerResponse): boolean {
  const method = req.method ?? "GET";
  if (method !== "GET" && method !== "HEAD") return false;
  const pathname = (req.url ?? "").split("?")[0] ?? "";
  if (!DEV_WASM_JS_PATH.test(pathname)) return false;
  const filePath = resolve(WEB_ROOT, "public", pathname.slice(1));
  if (!existsSync(filePath)) return false;
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/javascript; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.end(readFileSync(filePath));
  return true;
}

function devWasmPassthroughPlugin(): Plugin {
  return {
    name: "muejam-dev-wasm-passthrough",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!tryServeDevWasm(req, res)) next();
      });
    },
  };
}

function assetCorpPlugin(): Plugin {
  type Middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
  const register = (middlewares: { use(handler: Middleware): void }): void => {
    middlewares.use((req, res, next) => {
      const rawUrl = req.url ?? "";
      const pathname = rawUrl.split("?")[0] ?? "";
      const isAsset =
        pathname.startsWith("/assets/") ||
        pathname.startsWith("/@vite/") ||
        pathname.startsWith("/src/") ||
        pathname.startsWith("/node_modules/") ||
        /\.(?:js|mjs|css|wasm|json|webp|png|svg|woff2?|webm)$/i.test(pathname);
      if (isAsset) {
        res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
        res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      }
      next();
    });
  };
  return {
    name: "muejam-asset-corp",
    configureServer(server) {
      register(server.middlewares);
    },
    configurePreviewServer(server) {
      register(server.middlewares);
    },
  };
}

interface HtmlServeContext {
  readonly rootDir: string;
  readonly dev: boolean;
  readonly transformIndexHtml?: (url: string, html: string) => Promise<string>;
}

function dualHtmlIsolationPlugin(): Plugin {
  return {
    name: "muejam-dual-html-isolation",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void serveDualHtmlRequest(req, res, {
          rootDir: server.config.root,
          dev: true,
          transformIndexHtml: (url, html) => server.transformIndexHtml(url, html),
        }).then(
          (handled) => {
            if (!handled) next();
          },
          (error: unknown) => next(error),
        );
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        void serveDualHtmlRequest(req, res, {
          rootDir: resolve(server.config.root, server.config.build.outDir),
          dev: false,
        }).then(
          (handled) => {
            if (!handled) next();
          },
          (error: unknown) => next(error),
        );
      });
    },
  };
}

type HtmlRequestTarget =
  | { readonly kind: "pass" }
  | { readonly kind: "not_found" }
  | { readonly kind: "redirect"; readonly location: string }
  | {
      readonly kind: "document";
      readonly resolution: NonNullable<ReturnType<typeof resolveHtmlDocument>>;
    };

async function serveDualHtmlRequest(
  req: IncomingMessage,
  res: ServerResponse,
  context: HtmlServeContext,
): Promise<boolean> {
  const target = classifyHtmlRequest(req);
  if (target.kind === "pass") return false;
  if (target.kind === "not_found") {
    sendText(res, 404, "Not found");
    return true;
  }
  if (target.kind === "redirect") {
    sendRedirect(res, target.location);
    return true;
  }
  await sendHtmlDocument(req, res, context, target.resolution);
  return true;
}

function classifyHtmlRequest(req: IncomingMessage): HtmlRequestTarget {
  const url = parseRequestUrl(req.url);
  if (url === null) return { kind: "not_found" };
  const normalized = normalizeRequestPath(url.pathname);
  if (normalized === null || isBlockedHtmlPath(normalized)) return { kind: "not_found" };
  return classifyNormalizedRequest(normalized, req.method ?? "GET");
}

function classifyNormalizedRequest(normalized: string, method: string): HtmlRequestTarget {
  const isReadMethod = method === "GET" || method === "HEAD";
  const resolution = resolveHtmlDocument(normalized);
  if (resolution !== null) {
    return isReadMethod ? { kind: "document", resolution } : { kind: "not_found" };
  }
  return isBlockedHtmlAlias(normalized) ? { kind: "not_found" } : { kind: "pass" };
}

function isBlockedHtmlAlias(normalized: string): boolean {
  const lowered = normalized.toLowerCase();
  return lowered === "/app" || lowered === "/studio";
}

function normalizeRequestPath(pathname: string): string | null {
  if (!isAcceptableRawPath(pathname)) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (!isAcceptableDecodedPath(decoded)) return null;
  const segments = collectPathSegments(decoded);
  if (segments === null) return null;
  return segments.length === 0 ? "/" : `/${segments.join("/")}`;
}

function isAcceptableRawPath(pathname: string): boolean {
  if (pathname.length === 0 || pathname.length > 2_048) return false;
  if (!pathname.startsWith("/") || pathname.startsWith("//")) return false;
  if (pathname.includes("\\") || hasControlCharacter(pathname)) return false;
  return !hasUnsafePercentEncoding(pathname);
}

function isAcceptableDecodedPath(decoded: string): boolean {
  if (decoded.startsWith("//") || decoded.includes("//")) return false;
  if (decoded.includes("\\") || decoded.includes("%")) return false;
  return !hasControlCharacter(decoded);
}

function collectPathSegments(decoded: string): string[] | null {
  const segments: string[] = [];
  for (const segment of decoded.split("/").slice(1)) {
    if (segment === "") continue;
    if (segment === "." || segment === "..") return null;
    segments.push(segment);
  }
  return segments;
}

function isBlockedHtmlPath(normalized: string): boolean {
  const lowered = normalized.toLowerCase();
  if (lowered.endsWith(".html")) return true;
  return lowered
    .split("/")
    .slice(1)
    .some((segment) => segment === "studio.html" || segment === "app.html");
}

function hasUnsafePercentEncoding(pathname: string): boolean {
  for (let index = 0; index < pathname.length; index++) {
    if (pathname.charCodeAt(index) !== 0x25) continue;
    const hex = pathname.slice(index + 1, index + 3);
    if (hex.length !== 2 || !/^[0-9a-fA-F]{2}$/.test(hex)) return true;
    const code = Number.parseInt(hex, 16);
    if (
      code === 0x2f ||
      code === 0x5c ||
      code === 0x00 ||
      code === 0x0a ||
      code === 0x0d ||
      code === 0x23 ||
      code === 0x3f
    ) {
      return true;
    }
    index += 2;
  }
  return false;
}

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

async function sendHtmlDocument(
  req: IncomingMessage,
  res: ServerResponse,
  context: HtmlServeContext,
  resolution: NonNullable<ReturnType<typeof resolveHtmlDocument>>,
): Promise<void> {
  const nonce = randomBytes(HTML_NONCE_BYTES).toString("base64url");
  const headers = buildHtmlHeaders(resolution.document, nonce, context.dev ? { dev: true } : {});
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  const sourceFile =
    context.dev && resolution.document === "app" ? "app.html" : resolution.filename;
  let html = readFileSync(join(context.rootDir, sourceFile), "utf8");
  if (context.transformIndexHtml !== undefined) {
    html = await context.transformIndexHtml("/app.html", html);
  }
  html = injectNonceIntoHtml(html, nonce);
  res.statusCode =
    resolution.filename === "404.html" ? 404 : resolution.filename === "405.html" ? 405 : 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Content-Length", String(Buffer.byteLength(html, "utf8")));
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  res.end(html);
}

function sendRedirect(res: ServerResponse, location: string): void {
  res.statusCode = 302;
  res.setHeader("Location", location);
  res.setHeader("Cache-Control", "private, no-cache");
  res.end();
}

function parseRequestUrl(rawUrl: string | undefined): URL | null {
  try {
    return new URL(rawUrl ?? "/", "http://127.0.0.1");
  } catch {
    return null;
  }
}

function sendText(res: ServerResponse, status: number, body: string): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-cache");
  res.end(body);
}

const edgeApiOrigin = process.env.EDGE_API_ORIGIN?.trim();

export default defineConfig({
  root: WEB_ROOT,
  appType: "mpa",
  plugins: [
    devWasmPassthroughPlugin(),
    react(),
    assetCorpPlugin(),
    dualHtmlIsolationPlugin(),
    prerenderSitePlugin(),
  ],
  envPrefix: ["VITE_", "PUBLIC_"],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // Single lazy-loaded media toolkit chunk (media-toolkit-*.js) is ~786 kB raw / ~205 kB gzip;
    // splitting it internally creates Rollup circular chunk warnings across format registries.
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      input: {
        studio: resolve(WEB_ROOT, "studio.html"),
        app: resolve(WEB_ROOT, "app.html"),
      },
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, "/");
          if (
            normalized.includes("/node_modules/react/") ||
            normalized.includes("/node_modules/react-dom/") ||
            normalized.includes("/node_modules/scheduler/")
          ) {
            return "react-vendor";
          }
          if (normalized.includes("/node_modules/mediabunny/")) {
            return "media-toolkit";
          }
          if (normalized.includes("/node_modules/lucide-react/")) {
            return "icons-vendor";
          }
          return undefined;
        },
      },
    },
  },
  server: {
    host: "127.0.0.1",
    cors: false,
    ...(edgeApiOrigin !== undefined && edgeApiOrigin.length > 0
      ? { proxy: { "/api": { target: edgeApiOrigin, changeOrigin: false } } }
      : {}),
  },
  preview: {
    host: "127.0.0.1",
    cors: false,
    ...(edgeApiOrigin !== undefined && edgeApiOrigin.length > 0
      ? { proxy: { "/api": { target: edgeApiOrigin, changeOrigin: false } } }
      : {}),
  },
});
