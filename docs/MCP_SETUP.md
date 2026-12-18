# Muejam Studio — Maximum MCP Stack Setup

This project combines already-installed local/dev MCP servers, official Antigravity Marketplace plugins, and a disabled-by-default workspace plugin so every developer gets full tooling without Day-0 OAuth startup errors.

## 1. Active Installed MCP Servers (Ready Now)

| Server | Role in Muejam Studio | Status |
| :--- | :--- | :---: |
| **`serena`** | Symbol-level LSP code navigation, safe refactoring & diagnostics across Rust and TypeScript | Installed |
| **`context7`** | Up-to-date primary documentation for WebGPU, WebCodecs, React 19, Vite 8, Hono, Drizzle, Rust crates | Installed |
| **`playwright`** | Real browser verification for `60 fps` playback, `0` root re-renders, `crossOriginIsolated` COOP/COEP & handle leaks | Installed |

## 2. Official Antigravity Marketplace Plugins (1-Click Install in UI)

Install these two official partner plugins directly from the Antigravity Marketplace (do not duplicate them in raw JSON):

| Plugin | Marketplace Catalog ID | Role |
| :--- | :--- | :--- |
| **Cloudflare** | `antigravity-plugins-partners/plugin/cloudflare` | Cloudflare Workers (`apps/edge-api`), R2 buckets (`CORP: cross-origin`), Dynamic Workers V8 Isolates |
| **Sentry** | `antigravity-plugins-partners/plugin/sentry` | Runtime error triage, stack traces, WebGPU `device.lost` & Edge Worker release monitoring |

## 3. Workspace MCP Plugin (`.agents/plugins/muejam-mcp/`)

Configured with verified Streamable HTTP endpoints in `.agents/plugins/muejam-mcp/mcp_config.json`:

| Server | Streamable HTTP Endpoint | Role |
| :--- | :--- | :--- |
| **`github`** | `https://api.githubcopilot.com/mcp/` | Issues, Pull Requests, CI logs, branch protection & review threads |
| **`neon`** | `https://mcp.neon.tech/mcp` | Serverless Postgres 17 schema inspection, `PL/pgSQL` ledger verification & branch previews |

### How to Enable `.agents/plugins/muejam-mcp/`
The plugin ships with `"disabled": true` in `.agents/plugins/muejam-mcp/plugin.json` so fresh clones never fail with unauthenticated OAuth prompts. Once you are ready to connect GitHub and Neon:
1. Open **Antigravity Settings → Plugins** (or run `agy plugin enable muejam-mcp`).
2. Complete the browser OAuth sign-in prompts for **GitHub** and **Neon** when requested.
3. **Security Rule:** Never hardcode personal access tokens or database connection strings inside `.agents/plugins/muejam-mcp/mcp_config.json` or commit `.env` files.
