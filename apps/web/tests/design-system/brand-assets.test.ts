import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  BRAND_ICON_PNGS,
  BRAND_LOCKUP_ASSETS,
  BRAND_MARK_ASSETS,
  BRAND_WORDMARK_ASSETS,
  BrandLockup,
  BrandMark,
  BrandWordmark,
} from "../../src/components/brand";
import { ART_MANIFEST, ArtPicture, OG_ASSETS } from "../../src/modules/marketing/art";
import { REPO_ROOT, WEB_ROOT } from "../routes/next-foundation-helpers";

const PUBLIC_DIR = path.join(WEB_ROOT, "public");
const MAX_BYTES = 500 * 1024;
const BANNED_EXT_RE = /\.(wasm|mp4|mov|mkv|onnx|pdf)$/i;
const PHYSICAL_CLASS_RE =
  /(?:^|[\s"'`])(?:-?(?:ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|text-left|text-right|origin-left|origin-right)(?:-|\b))/;
const BANNED_COPY_RE =
  /\b(auto[- ]?captions?|voice clon(e|ing)|youtube|mp4 export|early access|founding|waitlist|cloud sync)\b/i;

function walkFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walkFiles(full) : [full];
  });
}

function readPngSize(filePath: string): { width: number; height: number } {
  const buf = readFileSync(filePath);
  expect(buf.subarray(0, 8).toString("hex"), filePath).toBe("89504e470d0a1a0a");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function mimeType(filePath: string): string {
  if (filePath.endsWith(".svg")) return "image/svg+xml";
  if (filePath.endsWith(".png")) return "image/png";
  if (filePath.endsWith(".webp")) return "image/webp";
  if (filePath.endsWith(".avif")) return "image/avif";
  if (filePath.endsWith(".woff2")) return "font/woff2";
  return "application/octet-stream";
}

function buildShowcaseHtml(locale: "en" | "ar"): string {
  const dir = locale === "ar" ? "rtl" : "ltr";
  const label = locale === "ar" ? "اختبار أصول الهوية البصرية" : "Brand Assets Verification";
  const brandMarkup = [
    renderToStaticMarkup(createElement(BrandMark, { variant: "color", size: "lg", label })),
    renderToStaticMarkup(createElement(BrandMark, { variant: "mono-dark", size: "lg" })),
    renderToStaticMarkup(createElement(BrandWordmark, { tone: "dark", size: "lg", label })),
    renderToStaticMarkup(createElement(BrandLockup, { variant: "color", size: "lg", label })),
  ].join("");
  const darkMarkup = [
    renderToStaticMarkup(createElement(BrandMark, { variant: "mono-light", size: "lg" })),
    renderToStaticMarkup(createElement(BrandWordmark, { tone: "light", size: "lg" })),
    renderToStaticMarkup(createElement(BrandLockup, { variant: "light", size: "lg" })),
  ].join("");
  const artMarkup = Object.values(ART_MANIFEST)
    .map((asset) =>
      renderToStaticMarkup(
        createElement(ArtPicture, {
          asset,
          locale,
          priority: asset.id === "plate-tiger",
        }),
      ),
    )
    .join("");
  const ogMarkup = Object.values(OG_ASSETS)
    .map(
      (og) =>
        `<img src="${og.src}" width="${og.width}" height="${og.height}" alt="${og.alt}" class="og-img" />`,
    )
    .join("");
  return `<!doctype html><html lang="${locale}" dir="${dir}"><head><meta charset="utf-8" />
<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<link rel="stylesheet" href="/_sheet.css" /></head><body>
<main class="wrap">
  <h1>${label}</h1>
  <section class="row paper">${brandMarkup}</section>
  <section class="row night">${darkMarkup}</section>
  <section class="row oxblood">${darkMarkup}</section>
  <section class="grid">${artMarkup}</section>
  <section class="og-grid">${ogMarkup}</section>
</main></body></html>`;
}

const SHEET_CSS = `
*{box-sizing:border-box}
html,body{margin:0;background:#f6f0e6;color:#1b1714;font-family:sans-serif}
.wrap{max-width:1360px;margin:0 auto;padding:24px;display:flex;flex-direction:column;gap:20px}
.row{display:flex;flex-wrap:wrap;gap:24px;align-items:center;padding:24px;border:2px solid #1b1714}
.paper{background:#f6f0e6;color:#1b1714}
.night{background:#111113;color:#f6f0e6;border-color:#f6f0e6}
.oxblood{background:#5c1b21;color:#f6f0e6;border-color:#f6f0e6}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}
.og-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px}
img{display:block;max-width:100%;height:auto}
picture img,.og-img{width:100%;height:auto;border:2px solid #1b1714}
.h-5{height:1.25rem}.h-6{height:1.5rem}.h-7{height:1.75rem}.h-8{height:2rem}.h-9{height:2.25rem}.h-11{height:2.75rem}.h-12{height:3rem}.w-auto{width:auto}
`;

function assertDerivativeGroup(group: readonly { src: string; width: number; bytes: number }[]) {
  for (let i = 0; i < group.length; i += 1) {
    const item = group[i];
    if (!item) continue;
    const full = path.join(PUBLIC_DIR, item.src);
    expect(existsSync(full), item.src).toBe(true);
    expect(statSync(full).size, item.src).toBe(item.bytes);
    expect(item.bytes, item.src).toBeLessThanOrEqual(MAX_BYTES);
    if (i > 0) expect(item.width).toBeGreaterThan(group[i - 1]?.width ?? 0);
  }
}

function assertOgAndIconParity() {
  for (const og of Object.values(OG_ASSETS)) {
    const full = path.join(PUBLIC_DIR, og.src);
    expect(existsSync(full), og.src).toBe(true);
    expect(statSync(full).size, og.src).toBe(og.bytes);
    expect(readPngSize(full), og.src).toEqual({ width: 1200, height: 630 });
    expect(og.alt).not.toMatch(BANNED_COPY_RE);
    if (og.locale === "ar") expect(og.alt).toMatch(/[\u0600-\u06FF]/);
  }
  for (const [key, icon] of Object.entries(BRAND_ICON_PNGS)) {
    const full = path.join(PUBLIC_DIR, icon.src);
    expect(existsSync(full), key).toBe(true);
    expect(readPngSize(full), key).toEqual({ width: icon.width, height: icon.height });
  }
  expect(readPngSize(path.join(WEB_ROOT, "src/app/apple-icon.png"))).toEqual({
    width: 180,
    height: 180,
  });
}

function assertArtAndBrandParity() {
  for (const asset of Object.values(ART_MANIFEST)) {
    expect(asset.alt.en).not.toMatch(BANNED_COPY_RE);
    expect(asset.alt.ar).toMatch(/[\u0600-\u06FF]/);
    expect(asset.avif.length).toBeGreaterThanOrEqual(2);
    expect(asset.webp.length).toBe(asset.avif.length);
    assertDerivativeGroup(asset.avif);
    assertDerivativeGroup(asset.webp);
    if (asset.id === "illustration-speak" || asset.id === "illustration-publish") {
      expect(asset.claimScope).toBe("illustrative-only");
    }
  }
  for (const meta of [
    ...Object.values(BRAND_MARK_ASSETS),
    ...Object.values(BRAND_WORDMARK_ASSETS),
    ...Object.values(BRAND_LOCKUP_ASSETS),
  ]) {
    expect(existsSync(path.join(PUBLIC_DIR, meta.src)), meta.src).toBe(true);
  }
}

function sendStaticFile(res: http.ServerResponse, pathname: string) {
  const target = path.resolve(PUBLIC_DIR, `.${pathname}`);
  if (!target.startsWith(PUBLIC_DIR) || !existsSync(target)) {
    res.writeHead(404);
    res.end("Not Found");
    return;
  }
  res.writeHead(200, { "content-type": mimeType(target) });
  res.end(readFileSync(target));
}

function handleShowcaseRequest(req: http.IncomingMessage, res: http.ServerResponse) {
  const { pathname } = new URL(req.url ?? "/", "http://127.0.0.1");
  if (pathname === "/_sheet.css") {
    res.writeHead(200, { "content-type": "text/css; charset=utf-8" });
    res.end(SHEET_CSS);
    return;
  }
  if (pathname === "/en" || pathname === "/ar") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(buildShowcaseHtml(pathname === "/ar" ? "ar" : "en"));
    return;
  }
  sendStaticFile(res, pathname);
}

async function verifyLocaleInBrowser(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  port: number,
  locale: "en" | "ar",
  tmpDir: string,
) {
  const errors: string[] = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`);
  });
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/${locale}`, { waitUntil: "networkidle" });
  const report = await page.evaluate(() => ({
    imgs: [...document.images].map((img) => ({
      src: img.currentSrc || img.getAttribute("src"),
      naturalWidth: img.naturalWidth,
    })),
    inlineStyles: document.querySelectorAll("[style]").length,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  }));
  expect(errors, locale).toEqual([]);
  expect(report.inlineStyles, locale).toBe(0);
  expect(report.overflow, locale).toBeLessThanOrEqual(0);
  expect(report.imgs.length).toBeGreaterThanOrEqual(18);
  for (const img of report.imgs) {
    expect(img.naturalWidth, `${locale} ${img.src}`).toBeGreaterThan(0);
  }
  await page.screenshot({ path: path.join(tmpDir, `t058-${locale}-1440.png`), fullPage: true });
  for (const width of [375, 768, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `${locale} @ ${width}px`).toBeLessThanOrEqual(0);
  }
  await ctx.close();
}

describe("T-058 Cairo Print brand, art, OG & manifest contracts", () => {
  it("keeps all committed assets <= 500 KiB, free of banned binaries and leaves legacy assets untouched", () => {
    const dirs = ["brand", "art", "og"].map((d) => path.join(PUBLIC_DIR, d));
    const files = dirs.flatMap((d) => walkFiles(d));
    expect(files.length).toBeGreaterThan(30);
    for (const file of files) {
      expect(file).not.toMatch(BANNED_EXT_RE);
      const size = statSync(file).size;
      expect(size, file).toBeGreaterThan(0);
      expect(size, file).toBeLessThanOrEqual(MAX_BYTES);
    }
    expect(existsSync(path.join(PUBLIC_DIR, "brand/wordmark-mono.svg"))).toBe(false);
    expect(existsSync(path.join(PUBLIC_DIR, "og/early-access.png"))).toBe(false);
    expect(existsSync(path.join(PUBLIC_DIR, "og/agencies.png"))).toBe(false);
    expect(existsSync(path.join(PUBLIC_DIR, "favicon.ico"))).toBe(false);
    const legacyDiff = execFileSync("git", ["diff", "--", "apps/web/public/assets"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    expect(legacyDiff.trim()).toBe("");
    const legacyStatus = execFileSync(
      "git",
      ["status", "--short", "--", "apps/web/public/assets"],
      {
        cwd: REPO_ROOT,
        encoding: "utf8",
      },
    );
    expect(legacyStatus.trim()).toBe("");
  });

  it("enforces strict SVG security and explicit fills across brand SVGs and webmanifest", () => {
    const svgs = [
      ...walkFiles(path.join(PUBLIC_DIR, "brand")).filter((f) => f.endsWith(".svg")),
      path.join(PUBLIC_DIR, "favicon.svg"),
      path.join(WEB_ROOT, "src/app/icon.svg"),
    ];
    for (const svgPath of svgs) {
      const content = readFileSync(svgPath, "utf8");
      expect(content, svgPath).toContain("<svg ");
      expect(content, svgPath).toContain('viewBox="');
      expect(content, svgPath).not.toMatch(/<script\b|<foreignObject\b|<image\b/i);
      expect(content, svgPath).not.toMatch(/<animate\b|<set\b|<style\b[\s\S]*url\(/i);
      expect(content, svgPath).not.toMatch(/\son[a-z]+\s*=/i);
      expect(content, svgPath).not.toMatch(/\b(?:xlink:)?href\s*=\s*["'](?:https?:|\/\/|data:)/i);
      expect(content, svgPath).not.toMatch(/<use\b[^>]*href\s*=\s*["'](?:https?:|\/\/|#)/i);
      expect(content, svgPath).not.toMatch(/\bdata:|currentColor/i);
    }
    const manifestRaw = readFileSync(path.join(PUBLIC_DIR, "site.webmanifest"), "utf8");
    const manifest = JSON.parse(manifestRaw) as { icons: Array<{ src: string; purpose?: string }> };
    expect(manifest.icons.some((i) => i.src === "/brand/icon-192.png")).toBe(true);
    expect(manifest.icons.some((i) => i.src === "/brand/icon-512.png")).toBe(true);
    expect(
      manifest.icons.some(
        (i) => i.src === "/brand/icon-maskable-512.png" && i.purpose === "maskable",
      ),
    ).toBe(true);
  });

  it("verifies exact PNG dimensions, manifest parity, AR/EN alt text and truthful claims", () => {
    assertOgAndIconParity();
    assertArtAndBrandParity();
  });

  it("enforces static CSP, RTL, hex, raw-SVG and LOC guards on brand and art modules", () => {
    const files = [
      ...walkFiles(path.join(WEB_ROOT, "src/components/brand")),
      ...walkFiles(path.join(WEB_ROOT, "src/modules/marketing/art")),
    ].filter((f) => /\.(ts|tsx)$/.test(f));
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const lines = source.split(/\r?\n/).length;
      expect(lines, file).toBeLessThanOrEqual(file.endsWith(".tsx") ? 150 : 400);
      expect(source, file).not.toMatch(/from\s+["']@muejam\/ui/);
      expect(source, file).not.toMatch(/\bstyle\s*=\s*\{|\bdangerouslySetInnerHTML\b|<svg\b/);
      expect(source, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(source, file).not.toMatch(PHYSICAL_CLASS_RE);
    }
    const pic = renderToStaticMarkup(
      createElement(ArtPicture, {
        asset: ART_MANIFEST.plateTiger,
        locale: "en",
        sizes: "50vw",
        priority: true,
      }),
    );
    expect(pic).toContain('type="image/avif"');
    expect(pic).toContain('type="image/webp"');
    expect(pic.match(/sizes="50vw"/g)?.length).toBe(3);
    expect(pic).toContain('loading="eager"');
    expect(pic).toContain('fetchPriority="high"');
    const deco = renderToStaticMarkup(createElement(BrandMark, { variant: "color" }));
    expect(deco).toContain('alt=""');
    expect(deco).toContain('aria-hidden="true"');
  });

  it("renders all brand, art and OG assets over HTTP in EN/AR without overflow, broken images or [style]", async () => {
    const tmpDir = path.join(os.tmpdir(), "muejam-t058-proof");
    mkdirSync(tmpDir, { recursive: true });
    const server = http.createServer(handleShowcaseRequest);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    if (addr === null || typeof addr === "string") throw new Error("Expected numeric server port");
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    try {
      await verifyLocaleInBrowser(browser, addr.port, "en", tmpDir);
      await verifyLocaleInBrowser(browser, addr.port, "ar", tmpDir);
    } finally {
      await browser.close();
      server.close();
    }
  }, 60_000);
});
