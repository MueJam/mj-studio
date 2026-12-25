# Muejam Edge API

Cloudflare Worker + Hono backend for Muejam Studio. It composes:

- **Better Auth** (`/api/auth/*`) with email/password verification and reset emails
- **PostgreSQL** (`DATABASE_URL`) as the database of record shared with Hasura
- **Hasura GraphQL proxy** (`/api/graphql`) with short-lived HS256 user JWTs and allowlisted operations
- **Wasabi** media/logo storage (`/api/media/*`, `/api/asset-proxy/*`, `/api/brand-kits/*`)
- **Paymob** EGP checkout/webhook (enabled when all `PAYMOB_*` variables are set)
- **Drizzle repositories** for projects, recipes, usage, profile, brand kits and media

## Entry points

- `src/worker.ts` — Cloudflare Worker default export (`wrangler.toml` points at it)
- `src/runtime.ts` — `createEdgeRuntime(env)` composition root (all dependencies injected)
- `src/app.ts` — `createMuejamEdgeApp(deps)` Hono factory used by tests and runtime

## Local web dev

Run the edge API wherever you deploy/host Workers, then point Next dev at it:

```powershell
$env:EDGE_API_ORIGIN = "http://127.0.0.1:8787"
bun run --cwd apps/web dev
```

Next dev rewrites `/api/*` to `EDGE_API_ORIGIN` when that variable is set. On Cloudflare, the web
Worker proxies same-origin `/api/*` through the `EDGE_API` service binding to `muejam-edge-api`;
`EDGE_API_ORIGIN` is only a preview/test or distinct-origin fallback. Without a backend, pages
degrade honestly and account routes are unavailable.

See `.env.example` at the repository root for required secrets and `infra/hasura/README.md` for
Hasura metadata, JWT setup and row permissions.
