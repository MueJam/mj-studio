import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

const STATIC_ISOLATION_HEADERS = [
  { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
];

function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

function isHttpOriginUrl(url: URL): boolean {
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username !== "" || url.password !== "") return false;
  if (url.pathname !== "/" && url.pathname !== "") return false;
  return url.search === "" && url.hash === "";
}

function parseHttpOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.includes("?") || trimmed.includes("#")) return null;
  const url = parseUrl(trimmed);
  if (url === null || !isHttpOriginUrl(url)) return null;
  return url.origin;
}

function resolveDevApiOrigin(phase: string): string | null {
  const raw = process.env.EDGE_API_ORIGIN;
  if (typeof raw !== "string" || raw.trim().length === 0) return null;
  const origin = parseHttpOrigin(raw);
  if (origin === null) {
    throw new Error(
      `Invalid EDGE_API_ORIGIN "${raw}": expected an absolute http(s) origin with no credentials, path, query, or hash.`,
    );
  }
  return phase === PHASE_DEVELOPMENT_SERVER ? origin : null;
}

export default function nextConfig(phase: string): NextConfig {
  const devApiOrigin = resolveDevApiOrigin(phase);
  return {
    poweredByHeader: false,
    skipTrailingSlashRedirect: true,
    experimental: {
      globalNotFound: true,
    },
    typescript: {
      ignoreBuildErrors: false,
    },
    generateBuildId: () => process.env.MUEJAM_BUILD_ID || "muejam-static",
    headers: () => [
      { source: "/_next/static/:path*", headers: STATIC_ISOLATION_HEADERS },
      { source: "/wasm/:path*", headers: STATIC_ISOLATION_HEADERS },
    ],
    rewrites: () =>
      devApiOrigin === null
        ? []
        : [
            {
              source: "/api/:path*",
              destination: `${devApiOrigin}/api/:path*`,
            },
          ],
  };
}
