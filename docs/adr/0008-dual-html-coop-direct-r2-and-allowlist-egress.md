# ADR-0008: Dual-HTML Hard-Nav COOP/COEP + Direct R2 (`CORP`) + Allowlist Egress

- **Status:** Accepted (Frozen Baseline `MJS-SRS-001 v1.2.2`)
- **Date:** 2026-12-17
- **SRS Traceability:** `REQ-SEC-01`, `REQ-SEC-03`, `REQ-SEC-04`, `REQ-DATA-03`, `T-026`, `T-027`, `T-029`

## Context
Global `COOP: same-origin` severs `window.opener` and breaks OAuth/Stripe popups, while navigating via SPA `pushState` from `/auth` to `/studio` leaves `self.crossOriginIsolated === false` and silently disables `SharedArrayBuffer`. Furthermore, global `media_assets.sha256` dedup creates multi-tenant hash-oracle and GDPR deletion conflicts, Cloudflare Workers cannot perform raw socket-pinned DNS to prevent SSRF rebinding on arbitrary URLs, and inline user SVG logos carry XSS risk.

## Decision
1. Enforce **dual static HTML fallbacks** with `Cache-Control: private, no-cache` and nonce CSP: `/studio/*` (`studio.html`, `COOP: same-origin` + `COEP: require-corp`) vs. `/auth/*` & `/billing/*` (`app.html`, `COOP: same-origin-allow-popups` + hosted Stripe Checkout redirect), triggering **`window.location.assign`** across boundaries.
2. Scope cloud assets strictly per tenant (`project_assets(owner_id, project_id, sha256)`) streaming directly from R2 with `CORP: cross-origin`. Validate Brand Kit logos strictly via **PNG/WebP magic bytes** (rejecting `.svg`).
3. Allowlist explicit public endpoints (`GET /api/recipes/:slug` `P0`, `GET /api/review/:token` `P1`) and restrict `apps/edge-api/src/egress/` to **allowlisted HTTPS stock hostnames** (`redirect: 'manual'`, literal-IP block).

## Alternatives Rejected
- **Global `COOP` or SPA `pushState` routing:** Breaks OAuth/Stripe popups or `SharedArrayBuffer`.
- **Workers DNS-before-fetch on arbitrary URLs:** Leaves a DNS-rebinding TOCTOU window.

## Consequences & Verification
- **Tradeoff / Mitigation:** External arbitrary URL import is excluded from Workers `src/egress/` → if added post-`P0`, isolate behind a dedicated socket-DNS-pinned Node/Rust service.
- **Verification Gate (`T-026`, `T-027`, `T-029`, `T-032`):** Playwright verifies `crossOriginIsolated === true` on `/studio/*` across `/auth → /studio` redirects; DAST suite confirms 401/403 tenant isolation & 0 SSRF/SVG bypasses.
