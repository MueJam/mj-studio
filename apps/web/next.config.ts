import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";
import { parseHttpOrigin } from "./src/lib/http/origin";

const STATIC_ISOLATION_HEADERS = [
  { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
];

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
    turbopack: {
      rules: {
        "*.ts": {
          condition: { query: /^\?raw$/ },
          loaders: ["./scripts/turbopack-raw-loader.cjs"],
          as: "*.js",
        },
      },
    },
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
