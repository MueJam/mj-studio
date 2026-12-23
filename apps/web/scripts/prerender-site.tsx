/// <reference types="node" />
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server.browser";
import { SITE } from "../src/features/site/data/site";
import { SITE_ROUTES, type SiteRouteMeta } from "../src/features/site/routes";

const FONT_PRELOADS = [
  "/assets/fonts/instrument-serif-latin-400-normal.woff2",
  "/assets/fonts/instrument-serif-latin-400-italic.woff2",
  "/assets/fonts/instrument-sans-latin-wght-normal.woff2",
];

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function safeJson(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

function canonicalUrl(path: string): string {
  return path === "/" ? `${SITE.url}/` : `${SITE.url}${path}`;
}

const ORGANIZATION = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Muejam Studio",
  url: SITE.url,
  logo: `${SITE.url}/favicon.svg`,
  description:
    "Muejam Studio is a browser video studio for creators who publish every week. Cut dead air, add captions, and keep raw footage on your computer.",
};

const WEBSITE = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "Muejam Studio",
  url: SITE.url,
};

function renderHead(meta: SiteRouteMeta): string {
  const canonical = canonicalUrl(meta.path);
  const ogUrl = new URL(meta.ogImage, SITE.url).href;
  const graphs = [
    ORGANIZATION,
    WEBSITE,
    ...(meta.jsonLd ?? []).map((item) => ({ "@context": "https://schema.org", ...item })),
  ];
  const lines = [
    `<title>${escapeHtml(meta.title)}</title>`,
    `<meta name="description" content="${escapeHtml(meta.description)}" />`,
    `<link rel="canonical" href="${canonical}" />`,
    meta.noindex ? '<meta name="robots" content="noindex, nofollow" />' : "",
    '<meta name="theme-color" content="#f6f0e6" />',
    '<meta name="color-scheme" content="light" />',
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="Muejam Studio" />',
    '<meta property="og:locale" content="en_US" />',
    `<meta property="og:title" content="${escapeHtml(meta.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}" />`,
    `<meta property="og:url" content="${canonical}" />`,
    `<meta property="og:image" content="${ogUrl}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    `<meta property="og:image:alt" content="${escapeHtml(`${SITE.name} - ${meta.title}`)}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${escapeHtml(meta.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(meta.description)}" />`,
    `<meta name="twitter:image" content="${ogUrl}" />`,
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml" />',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
    '<link rel="manifest" href="/site.webmanifest" />',
    ...FONT_PRELOADS.map(
      (href) => `<link rel="preload" href="${href}" as="font" type="font/woff2" crossorigin />`,
    ),
    ...graphs.map((graph) => `<script type="application/ld+json">${safeJson(graph)}</script>`),
  ];
  return lines.filter(Boolean).join("\n    ");
}

function prerenderRoute(template: string, meta: SiteRouteMeta): string {
  let html = template;
  html = html.replace(/<title>[\s\S]*?<\/title>/, "");
  html = html.replace(/<link rel="icon" href="data:," \/>\s*/i, "");
  html = html.replace("</head>", `    ${renderHead(meta)}\n  </head>`);
  const markup = renderToString(<meta.Component />);
  const rootPattern = /(<div id="app-root" data-document="app">)(<\/div>)/;
  if (!rootPattern.test(html)) throw new Error(`app.html root element not found for ${meta.path}`);
  return html.replace(
    rootPattern,
    (_match, open: string, close: string) => `${open}${markup}${close}`,
  );
}

function main(): void {
  const outDir = process.argv[2];
  if (outDir === undefined) throw new Error("Usage: bun src/site/prerender.tsx <outDir>");
  const template = readFileSync(join(outDir, "app.html"), "utf8");
  for (const meta of SITE_ROUTES) {
    const html = prerenderRoute(template, meta);
    writeFileSync(join(outDir, meta.file), html);
  }
  console.log(`Prerendered ${SITE_ROUTES.length} site routes into ${outDir}`);
}

main();
process.exit(0);
