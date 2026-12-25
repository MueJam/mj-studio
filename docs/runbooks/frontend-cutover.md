# Frontend Cutover & Rollback Runbook (`muejam-web`)

> Scope: production cutover from legacy Vite/dual-HTML frontend to Next.js 16 + OpenNext on Cloudflare Workers (`muejam-web`) backed by `muejam-edge-api` via Service Binding (`EDGE_API`).

## 1. Pre-Flight Blockers & Readiness

Verify **every** item below before scheduling cutover:

- **Backend bug (`hasura-prod` mode):** `apps/edge-api/src/hasura-prod/data-routes.ts:358` currently routes `GET /api/user/payments` to `handleSharedWallet`. Fix and verify in `apps/edge-api` before enabling `MUEJAM_BACKEND_MODE=hasura-prod` in production.
- **Intentionally gated routes (`TRU-06`):** `/privacy`, `/terms`, `/contact`, `/creators`, `/demo`, `/ai-demo` return HTTP `404` and stay unlinked until legal review, a real support inbox, and opted-in creator datasets are approved (see [FRONTEND_TRUTH_MATRIX.md](../design/FRONTEND_TRUTH_MATRIX.md)).
- **Core production secrets:** Confirm PostgreSQL, Wasabi S3, `BETTER_AUTH_SECRET`, `APP_ORIGIN`, and email sender (`RESEND_API_KEY` + `AUTH_EMAIL_FROM` or SMTP) are operational. Verify password-reset and email-verification delivery against a test mailbox.
- **Optional feature envs:** Confirm `PAYMOB_*`, `HASURA_GRAPHQL_URL`/`HASURA_JWT_SECRET`, `MFA_ENCRYPTION_KEY` (32-byte), and `POSTHOG_*` status matches the intended launch scope.
- **Active Worker version backup:** Record the active production version IDs before deploying:
  ```bash
  bunx wrangler deployments list --name muejam-edge-api
  bunx wrangler deployments list --name muejam-web
  ```
- **Hero film status:** `T-059` shipped as a web-native 24s Live-only Cairo Print sequence (`local -> edit -> recipes -> preview`, zero banned video binaries, `<= 300 KiB` first frame).

## 2. Deploy Order

Always deploy backend **before** frontend:

1. Build & deploy `muejam-edge-api` (`apps/edge-api`):
   ```bash
   bun run --cwd apps/edge-api typecheck
   bunx wrangler deploy --cwd apps/edge-api
   ```
2. Build WASM kernel (if updated), 2-pass Next.js production app, and OpenNext Worker bundle (`apps/web`):
   ```bash
   bun run --cwd apps/web build:wasm
   bun run --cwd apps/web build
   bun run --cwd apps/web build:worker
   ```
3. Dry-run bundle verification (zero secrets required):
   ```bash
   bunx wrangler deploy --cwd apps/web --dry-run --outdir .wrangler-dry-run
   rm -rf apps/web/.wrangler-dry-run
   ```
4. Deploy `muejam-web`:
   ```bash
   bunx wrangler deploy --cwd apps/web
   ```

## 3. Route Ownership

Precedence enforced by `apps/web/src/lib/http/worker-entry.ts` and `apps/web/wrangler.toml`:

| Path Pattern | Handler | Security / Cache Policy |
| --- | --- | --- |
| `/api/*` | Service binding `EDGE_API` (`muejam-edge-api` Hono) | Default-deny auth, `no-store` |
| `/_next/static/*` | `ASSETS` binding (worker-first) | `COEP: require-corp`, `CORP: same-origin`, `immutable` |
| `/wasm/*` | `ASSETS` binding (worker-first) | `COEP: require-corp`, `CORP: same-origin`, `must-revalidate` |
| Documents & redirects | OpenNext (`src/proxy.ts` + App Router) | Hash CSP on `(site)`, nonce CSP on `(app)`/`(auth)`/`(admin)`, COOP/COEP + `private, no-cache` on `(studio)` |

## 4. Cache Invalidation

After `muejam-web` deploy succeeds, purge **HTML documents and redirect responses** in Cloudflare (do **not** purge immutable `/_next/static/*`):

- Purge by hostname/prefix for `/`, `/en*`, `/ar*`, `/sitemap.xml`, `/robots.txt`, `/manifest.webmanifest`, and retired `410` URLs (`/studio.html`, `/remotion-poc`, etc.).
- Wait 30–60s before running smoke verification.

## 5. Smoke Verification (`curl -sI`)

Run against `https://<prod-host>` immediately after purge:

```bash
# 1. Root locale negotiation (307)
curl -sI https://<prod-host>/ | head -n 5

# 2. Legacy 308 single-hop redirect (must NOT chain)
curl -sI https://<prod-host>/login | head -n 5

# 3. Retired 410 Gone (Cache-Control: public, max-age=3600)
curl -sI https://<prod-host>/remotion-poc | head -n 5

# 4. Static (site) route: hash-based CSP (zero unsafe-eval)
curl -sI https://<prod-host>/en | grep -iE 'HTTP/|content-security-policy'

# 5. Isolated (studio) route: COOP + COEP + CORP + private, no-cache + wasm-unsafe-eval
curl -sI https://<prod-host>/en/studio | grep -iE 'HTTP/|cross-origin-|cache-control|content-security-policy'

# 6. Admin fail-closed guard (unauthenticated)
curl -sI https://<prod-host>/en/admin/payments | head -n 5
curl -sI https://<prod-host>/api/admin/payments | head -n 5   # Expect 401/403
```

Also verify unauthenticated `/en/studio/<uuid>` returns `307` directly to `/en/sign-in?next=...` (single hop).

## 6. Analytics Consent Smoke

1. Open `/en` in a fresh incognito tab with DevTools Network filtered to `/ingest`. Confirm **0** requests before interacting with the consent banner.
2. Click **Accept** on the consent banner. Confirm first-party `/ingest/*` request returns `2xx`/`204` (no third-party `posthog.com` calls).
3. Open consent settings and **Decline / Revoke**. Confirm analytics cookies are cleared and subsequent navigation fires **0** `/ingest/*` requests.

## 7. Rollback

If any smoke check fails, error rate spikes, or Studio fails `crossOriginIsolated`:

1. Roll back `muejam-web` immediately to the recorded prior `<version-id>` (or omit `<version-id>` to roll back to the previous active deployment):
   ```bash
   bunx wrangler rollback <version-id> --name muejam-web
   ```
2. If backend incompatibility caused the failure, roll back `muejam-edge-api`:
   ```bash
   bunx wrangler rollback <version-id> --name muejam-edge-api
   ```
3. Purge HTML documents and redirect responses again in Cloudflare.
4. Re-run `curl -sI` smoke checks and log incident timestamp + version IDs.

## 8. Post-Cutover Field Monitoring (24h & 7d)

Lab Playwright budgets (`LCP <= 2.0s`, `CLS <= 0.03`, `INP <= 200ms`) validate loopback only. Track real user **field p75** over 24h and 7d post-cutover via CrUX / Search Console / consented first-party PostHog:

- Mobile p75 `LCP <= 2.0s`, `INP <= 200ms`, `CLS <= 0.03` on `/en` and `/ar`.
- Worker 5xx rate `< 0.1%`, zero CSP violation spikes on `/en`, `/ar`, `/en/studio`, `/ar/studio`.
- Zero redirect-chain reports in Search Console after `308`/`410` crawl.

## 9. Owner Sign-Off

| Role | Name | Decision | Date (UTC) | Notes |
| --- | --- | --- | --- | --- |
| Engineering Lead | Pending | Pending | Pending | — |
| Security / Auth Owner | Pending | Pending | Pending | Verify `data-routes.ts:358` & email delivery |
| Product Owner | Pending | Pending | Pending | Confirm `TRU-06` gated route scope |
