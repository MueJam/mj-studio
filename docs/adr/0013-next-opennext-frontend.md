# ADR-0013: Next.js App Router + OpenNext Frontend on the Existing Hono Edge API

- **Status:** Accepted (Gate 0 owner-approved 2026-12-25; T-055)
- **Date:** 2026-12-25
- **Traceability:** `REQ-INT-01`, `REQ-INT-03`, `REQ-PERF-01`, `REQ-SEC-04`; `T-055`–`T-073`
- **Supplements / supersedes:** Supersedes the dual-HTML delivery portion of [ADR-0008](0008-dual-html-coop-direct-r2-and-allowlist-egress.md); preserves its COOP/COEP and hard-navigation security intent. ADR-0008's storage/billing portions remain superseded by ADR-0010/0011.

## Context

The current public/workspace/Studio frontend is a Vite 7.3.8 + React 19.3.1 application with a hand-written router (`apps/web/src/routes/**`), two static HTML entrypoints (`app.html`, `studio.html`), prerendered marketing pages and extensive global CSS in `@muejam/ui`. The legacy Studio in `C:\FM\studio` is a Next 15 / React 18 / Tailwind 3 codebase with legacy API routes, mixed CSS systems and no shared design contract. The owner approved a ground-up full-frontend redesign with one production cutover across public site, auth, workspace, admin and Studio, fully bilingual `/ar` + `/en`, a Cairo Print identity, a web-native hero film, consent-gated product analytics and full Studio editing on supported phones/tablets.

The backend already has a Cloudflare Worker Hono application (`apps/edge-api/src/worker.ts`) with authentication, PostgreSQL/Hasura, Wasabi storage, Paymob ledger and hardened edge middleware. The Studio editor engine (Rust/WASM kernel, media workers, WebGPU/WebCodecs playback, SAB audio, OPFS storage, export pipeline) is tested and must not be rewritten for a visual redesign.

The T-055 audit established two facts that constrain this ADR:

- `createEdgeRuntime()` currently mounts 48 method+path registrations across 38 distinct path patterns, plus the Better Auth `/api/auth/*` wildcard, with optional billing, Hasura GraphQL, MFA, AI Code Mode and cron groups. Twenty-five optional handler groups (24 listed groups plus legacy auth handlers) exist and are unit-tested but are not composed into the runtime; the truth matrix classifies them **Not ready**, not Live.
- Some Studio flows are local-only and working (editing, local OPFS persistence, transcript-JSON rough cut, starter Recipes, local diff review, WAV export), while video export's default frame source and several AI panels are placeholder/not wired.

This ADR chooses the frontend runtime, deployment topology, isolation model, rendering/security contract and Studio integration boundary. It does not claim any Not-ready capability; the truth matrix governs public copy until each row is upgraded by evidence.

## Decision

### 1. Runtime and dependency baseline

Replace the `apps/web` Vite application with **Next.js 16.5.3 App Router** using exact pinned versions verified on 2026-12-25:

| Package | Version | Role |
| :--- | :--- | :--- |
| `next` | `16.5.3` | App Router, RSC, metadata, route groups, `proxy.ts` |
| `react` / `react-dom` | `19.3.1` | UI runtime (already the repo baseline) |
| `typescript` | `7.1.2` | Strict type checking, subject to the compatibility gate below |
| `tailwindcss` / `@tailwindcss/postcss` | `4.3.5` | CSS-first design tokens and utilities |
| `lucide-react` | `1.96.0` | Sole icon library |
| `@base-ui/react` | `1.10.0` | Accessible unstyled primitives for dialogs, menus, tabs, popovers, tooltips |
| `@opennextjs/cloudflare` | `1.21.2` | Next.js deployment adapter to Cloudflare Workers; peer range for Next 16.5.3 |
| `@playwright/test` | `1.66.1` | Release proof browser suite |

- **TypeScript 7 compatibility gate:** Before T-056 merges, `next build`/typegen, `tsc --noEmit`, Biome, Vitest and the OpenNext build must all pass on `typescript@7.1.2`. If any tool fails, record the newest mutually supported TypeScript line as an addendum to this ADR before merging; no silent version drift. The gate is a task acceptance condition, not an open-ended exception.
- Node requirement is `>=20.9.0` (Next 16 engine); local package manager remains Bun `1.3.3`.
- No second UI framework or component kit (no shadcn copy-in kit, no Radix + Base UI mix, no CSS-in-JS runtime). Tailwind 4 tokens live in CSS; CSS Modules are allowed only for complex Studio canvas/timeline visuals.

### 2. Deployment topology: one origin, two Cloudflare Workers

- **Same origin** (`https://muejam.com` or the approved production origin): Cloudflare routes `/api/*` to the existing Hono edge worker and every other request to the **OpenNext Next worker**.
- **Next Worker** serves documents, RSC payloads, static assets and `/_next/static/*`. It does not own business APIs. No Hono route moves into Next Route Handlers.
- **Local development:** Next `rewrites` proxy `/api/*` to the local Hono edge worker (`EDGE_API_ORIGIN`). Without it, pages must degrade honestly (local Studio still works; account routes redirect to sign-in).
- **Server Components that need private data** call the edge API through a server-only HTTP client using the internal edge URL/service binding and forward the user's cookies. `apps/web` never imports `@muejam/db`, Drizzle, database URLs or server secrets (Biome restricted import + architecture tests).
- **Cookies:** Better Auth `httpOnly` cookies remain issued by the same origin; no cross-domain cookie or CORS expansion. Hosted payment redirects keep exact same-origin return URLs.
- **Email links:** reset emails currently use unprefixed `/auth/reset-password?token=…`; verification emails use `/api/auth/verify-email?token=…&callbackURL=/auth/verify-email` (Better Auth wildcard) and then land on `/auth/verify-email`. Unprefixed legacy `/auth/reset-password` and `/auth/verify-email` redirect to canonical `/en/auth/*` preserving `token`/`callbackURL`; email templates and callbacks are updated to localized URLs in T-062/T-072.
- **Analytics proxy:** PostHog EU (configurable) is reached only through a first-party `/ingest/*` route handler/proxy after consent; no third-party script origin is added to CSP.

### 3. Routing, locales and document boundaries

- Canonical locales are `/ar/*` and `/en/*`; `/` is a `307` locale detector (saved preference → `Accept-Language` → `en`, `Vary: Accept-Language, Cookie`, private no-store). Old unprefixed English URLs `308` to `/en/*`; localized legacy URLs redirect within their locale. Full rules live in [FRONTEND_ROUTE_MAP.md](../design/FRONTEND_ROUTE_MAP.md).
- **Route groups with separate root layouts:** `(site)`, `(auth)`, `(app)`, `(admin)`, `(studio)`. Each group defines its own `<html>/<body>` root layout and surface chrome. Next performs a hard document load when navigating between groups with different root layouts.
- **Studio boundary:** every link into or out of `(studio)` is a plain `<a>` / `window.location.assign()`; no Next client-side navigation across the isolation boundary. `/studio` and `/studio/[id]` are noindex, dynamic and isolated.
- **Server Components by default** for public content; `"use client"` only at interactive leaves (forms, dialogs, Studio, timeline, menus). Public marketing pages are static/ISR; auth, workspace, admin and Studio are dynamic.
- **SEO:** localized metadata, canonical + `hreflang` (`ar`, `en`, `x-default` → `/`), JSON-LD, sitemap/robots generated only from launched indexable routes. Gated/Not-ready routes are excluded from sitemap and navigation.

### 4. Security, CSP and cross-origin isolation

- **CSP:** strict, no `unsafe-inline`/`unsafe-eval`.
  - Static/ISR public pages use **build-time script hashes** generated from the Next build output so they remain cacheable without a per-request nonce.
  - Dynamic private and Studio routes use **per-request nonces** generated in `proxy.ts` and propagated through Next's nonce header.
  - Studio adds `'wasm-unsafe-eval'` only where required by the Studio document; all other pages forbid it.
  - `worker-src 'self'`; no third-party scripts; analytics connects only to same-origin `/ingest/*`; fonts self-hosted.
- **Isolation headers on `/studio/*`:** `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`, `Cross-Origin-Resource-Policy: same-origin`, fresh CSP nonce, `Cache-Control: private, no-cache`. Other app/auth surfaces keep `COOP: same-origin-allow-popups` for OAuth/payment flows. Studio module-worker chunks and WASM assets must also carry the required COEP/CORP headers. T-056 proves the Worker/Next static-asset header boundary with a tracked `/wasm/csp-probe.txt` asset and `/_next/static` chunks; actual WebAssembly compilation, Studio kernel WASM and module-worker boot are proven in T-069/T-070.
- **No inline style attributes:** styles come from Tailwind/CSS Modules/CSS custom properties set through refs/CSSOM; hard-rule audit rejects `style={{...}}` except where an approved, CSP-safe dynamic value requires it.
- **Edge HTML middleware retirement:** `apps/edge-api/src/middleware/html-security-headers.ts` and dual-HTML fallback logic are removed from the edge API in T-072 once Next owns all documents and headers. The Hono worker remains API-only with its existing API security middleware (default-deny auth, CSRF/origin, 256 KiB body cap, rate limits, owner guards).
- **Old Studio HTML page:** `adr 0008` dual-HTML hard-navigation is replaced structurally by separate root layouts; its security outcomes (`crossOriginIsolated === true`, hard nav, no CSP regressions) remain mandatory verification gates.

### 5. Studio integration

- Move the tested Studio engine (editor stores, timeline kernel bridge, controller, viewport/stage engines, media-bin workers, OPFS persistence, project schema/migrations, code-mode runner, export pipeline) into `apps/web/src/studio-runtime/**` with behavior and test assertions intact. Only imports/paths adapt.
- The Next Studio route group owns only route hydration, project resolution and the UI shell; no site/workspace providers or bundles are imported into `(studio)`.
- **Project loading (T-069):** `/studio` opens the local active OPFS project; `/studio/[id]` resolves local OPFS first, then an owned cloud project through the edge API, else localized `404`/permission state. Workspace cards link only after the target is resolvable.
- **Video export (truth gate):** the default browser frame renderer must compose real timeline/stage frames (media frames, captions, transforms) before MP4/WebM export is marketed. The test-pattern renderer currently in `export-runtime.ts` is not a product capability.
- **Mobile/tablet editing (T-071):** full touch timeline model (select, scrub, trim handles, pinch zoom, track reorder, bottom-sheet inspector, safe areas, capped DPR), preserving 0 React renders/s during SAB playback and no leaked `VideoFrame`/`AudioData` handles. Unsupported devices receive a localized capability fallback, never a broken editor.
- **Budgets:** Studio entry JS budget recorded from the new build and enforced no-regression; marketing entry JS ≤150 KiB gzip; film poster + first frame ≤300 KiB; 0 React renders/s during playback; no committed file >500 KiB or banned binary extension.

### 6. Analytics and consent

- PostHog product analytics is enabled **only after explicit opt-in** via a compact consent/preferences control; no script, cookie or network request before consent. Global Privacy Control is honored.
- Traffic goes through first-party `/ingest/*`; session replay is off by default; no footage, voice, raw inputs, tokens or PII in event properties.
- Typed event schema covers CTA clicks, sign-up started/completed, project created, first edit approved, tool used, checkout started/completed and consent changes. CSP `connect-src` stays `'self'` for analytics.

### 7. Legacy retirement

- T-072 deletes Vite configs/entrypoints, hand-written router, dual-HTML policy, legacy site/app/Studio markup and CSS, `packages/ui`, stale scripts/assets/tests, and edge HTML fallback middleware. `T-073` proves no stale imports remain and all redirects/404/410 rules behave.
- The new product is built in `apps/web` on the approved branch/worktree; no parallel second frontend is shipped.

## Alternatives rejected

- **Keep Vite and restyle incrementally:** fails the ground-up mandate, keeps dual HTML/custom router and the old CSS system, and cannot deliver the required Next App Router/Server Component/content/SEO model cleanly.
- **Static export (`output: "export"`) Next app:** cannot provide per-request nonce CSP, cookie-authenticated RSC data, or dynamic auth/workspace routing without adding a separate server.
- **Vercel-hosted Next with Cloudflare edge API:** adds cross-provider routing, cookie/domain and latency complexity for no product benefit; Cloudflare already hosts the API and assets.
- **Move Hono business APIs into Next Route Handlers:** duplicates hardened default-deny/CSRF/ownership/body-cap/rate-limit logic, splits deployments and breaks the existing tested edge API.
- **Pages Router / Tailwind 3 / React 18 or a generic copy-in component kit:** returns to the legacy stack or imports an opinionated visual layer that conflicts with the Cairo Print design system and hard rules.

## Consequences and verification

- **Benefit:** one modern App Router stack, strict RSC/Client boundaries, first-class locales and metadata, isolated Studio bundles, reusable Tailwind 4 design system and a single Cloudflare origin for auth, payments and assets.
- **Tradeoff / risk 1 — static pages vs CSP nonces:** nonces force dynamic rendering. Mitigation: build-time hash CSP for static public pages, nonce for private/Studio; T-056 proves both with real browser CSP-violation listeners and build output.
- **Tradeoff / risk 2 — OpenNext + WASM/workers:** Turbopack/OpenNext bundling of Studio workers/WASM and COEP headers on chunks must be proven before production Studio pages are built. T-056 verifies the static-header boundary with a tracked `/wasm/csp-probe.txt`; real WebAssembly compilation, Studio kernel WASM and module-worker boot are gated in T-069/T-070. If Turbopack worker bundling fails there, use an explicit worker build step within the same Next app rather than changing the API topology.
- **Tradeoff / risk 3 — TypeScript 7 toolchain:** gated by T-056 acceptance and committed ADR addendum on fallback.
- **Tradeoff / risk 4 — mobile Studio performance:** touch editing and export frame source are gated; T-069/T-071/T-073 require browser proof on 390×844, 768×1024 and 1280×800 plus real-device smoke before cutover.
- **Tradeoff / risk 5 — truth debt:** 34 of 62 audited capability rows are Not ready. The frontend cannot market them; either wire them in new Dev C/B tasks or keep them out of navigation/film/pricing as recorded in the truth matrix.
- **Verification gates:** T-056 (`bun run --cwd apps/web build`, foundation route/header tests, browser isolation/CSP checks); T-057/58/59/60/61 (design system, media budgets, i18n/SEO); T-062–068 (auth, analytics consent, workspace, billing); T-069–071 (runtime extraction, desktop Studio, mobile touch); T-072 (legacy removal/redirect tests); T-073 (`bun run check`, full unit suite, `bun run --cwd apps/web build`, Playwright `tests/e2e/frontend/**`, axe/Lighthouse/budgets, Cloudflare dry-run cutover + rollback).

## Addendum — 2026-12-25: quarantine-compliant dependency pins (T-056)

The owner approved using the closest quarantine-compliant pins under the repository's 7-day npm release quarantine (`bunfig.toml` `minimumReleaseAge = 604800`, `REQ-SEC-08`) rather than adding release-age exclusions. `bunfig.toml` is unchanged.

| Package | Initial ADR pin | Approved pin | Reason |
| :--- | :--- | :--- | :--- |
| `next` | `16.5.3` | `16.5.3` | Within quarantine window |
| `react` / `react-dom` | `19.3.1` | `19.3.1` | Existing repo baseline |
| `typescript` | `7.1.2` | `7.1.2` | Within quarantine window; T-056 Wave 0 spike passed Next 16.5.3 build + OpenNext build on TS 7.1.2 |
| `tailwindcss` / `@tailwindcss/postcss` | `4.3.5` | `4.3.5` | Within quarantine window |
| `lucide-react` | `1.96.0` | `1.94.0` | `1.96.0` blocked until 2026-12-30 by 7-day quarantine |
| `@base-ui/react` | `1.10.0` | `1.9.0` | `1.10.0` still inside 7-day quarantine at approval time |
| `@opennextjs/cloudflare` | `1.21.2` | `1.21.1` | `1.21.2` still inside 7-day quarantine; same `next >=16.5.2` peer range |
| `wrangler` | not listed | `4.160.1` | OpenNext peer `^4.160.1`; required by OpenNext build |
| `playwright-core` | not listed | `1.66.0` | Existing repo version reused for T-056; `@playwright/test@1.66.1` deferred to T-073 |

T-056 acceptance wording is updated for Lucide `1.94.0` and Base UI `1.9.0`; all other architecture decisions in this ADR are unchanged. This addendum becomes effective when T-056 verification passes and the task ledger is flipped to `PASS`.

## Addendum - 2026-12-25: T-056 runtime, routing, secret and skeleton notes

- **OpenNext Node middleware warning:** `@opennextjs/cloudflare@1.21.1` emits "Node.js middleware support is experimental in cloudflare, and not officially maintained by OpenNext maintainers." Next 16 `proxy.ts` needs that Node middleware path. It is accepted for the foundation because the exact pinned adapter builds and the workerd preview tests exercise locale redirects, static-hash CSP, dynamic nonce CSP and Studio isolation headers. Re-evaluate the warning and adapter pin before the T-073 cutover.
- **Same-origin `/api/*` routing:** the Cloudflare Worker entry is `apps/web/src/lib/http/worker-entry.ts` (wrangler `main`), wrapping the generated OpenNext worker. It proxies `/api` and `/api/*` to the Hono edge worker through the `EDGE_API` service binding (`[[services]]` in `apps/web/wrangler.toml`, service `muejam-edge-api`) before delegating every other path to OpenNext. `EDGE_API_ORIGIN` remains an explicit HTTP fallback for local preview/tests and distinct internal origins; it rejects invalid origins and same-origin HTTP targets to prevent Worker fetch recursion. Next dev keeps the phase-gated `EDGE_API_ORIGIN` rewrite. RSC `fetchEdgeViewer` prefers an explicit HTTP base and otherwise uses the `EDGE_API` binding, forwarding only cookie/Accept-Language/User-Agent.
- **Prerender cache and CSP proof:** `apps/web/open-next.config.ts` uses `staticAssetsIncrementalCache` (not the default dummy cache) so `/en` and `/ar` are served from the Workers static-assets cache instead of being re-rendered with unreferenced RSC flight scripts. `build-worker.mjs` copies `.open-next/cache` into `.open-next/assets/cdn-cgi/_next_cache`; `verify-opennext.mjs` verifies only those served cache HTML documents against `csp-hashes.generated.json`. `next-foundation-worker.test.ts` recomputes served `/en`/`/ar` inline-script hashes and opens both pages (plus isolated `/en/studio` with the WASM probe) in Chromium against real workerd preview with zero CSP violations; `next start` browser checks alone are not accepted as Worker proof. This cache is read-only prerender-only; ISR/revalidation would require a later R2/KV cache override.
- **OpenNext env compilation guard:** OpenNext 1.21.1 compiles every `.env*` value it finds (including monorepo-root `.env.local`) into `.open-next/cloudflare/next-env.mjs`. `apps/web/scripts/build-worker.mjs` always runs `sanitizeCloudflareNextEnv` after (or on failure of) `opennextjs-cloudflare build`, retaining only `NEXT_PUBLIC_*` keys; `opennext-env-guard.mjs` / `verify-opennext.mjs` fail if the env module is missing, if local non-public secret values remain in any non-binary generated output file (including `.cache`, HTML and RSC payloads), or if zero served HTML documents/pages are verified. Production non-public vars/secrets must be configured as Cloudflare Worker bindings/secrets. Values legitimately shared with a `NEXT_PUBLIC_*` key are not treated as leaks.
- **Asset caching:** the custom Worker entry serves `/_next/static/*` from the `ASSETS` binding with `Cache-Control: public, max-age=31536000, immutable`; `/wasm/*` filenames are not content-hashed, so it uses `public, max-age=0, must-revalidate`, both with COEP/CORP/nosniff. The proxy matcher anchors `api` as `api(?:/|$)`. `next-foundation-worker.test.ts` asserts the Worker asset Cache-Control header directly.
- **Freshness and tooling docs:** the Worker build stamp stores `buildId`; tests reject stale output when the build ID differs from `.next/BUILD_ID`/`MUEJAM_BUILD_ID` or when `.env*` (root and app), lockfiles, configs or sources changed after the stamp. A tracked `/wasm/csp-probe.txt` asset exercises the `/wasm/*` route headers/cache boundary through both Next start and workerd (real WASM compilation is deferred to T-069/T-070 because the repository guard blocks committed `.wasm` binaries); `build-wasm.mjs` preserves the probe. `docs/NAMING_RULES.md`, `docs/GUIDEBOOK.md`, `docs/MJW_WEB_PORT_MATRIX.md`, `apps/AGENTS.md` and `docs/specs/SRS.md` now point to `NEXT_PUBLIC_*`, `ADR-0013`, Next route groups and OpenNext; remaining legacy Vite code removal stays in T-072.
- **Dynamic 404/error CSP:** `apps/web/src/app/global-not-found.tsx` is `force-dynamic` and reads `headers()`, so unmatched routes, `/fr/*`, missing Studio paths, `/sitemap.xml` and `/favicon.ico` render per request with matching nonce-bearing inline scripts and Studio/standard COOP/COEP/CORP headers. `apps/web/src/app/global-error.tsx` is a custom CSP-safe error boundary (no inline styles); the proxy rewrites the reserved `/_global-error` path to a dynamic not-found response, and `build-worker.mjs` removes Next's unused static `_global-error.cache` (whose built-in shell contains inline style) before populating the static-assets cache. `verify-opennext.mjs` fails if any served cache HTML document is not covered by the CSP manifest. Browser tests on both `next start` and workerd open all 404/reserved/Studio-error/`/_global-error` paths and assert zero CSP violations and zero console errors. The proxy matcher excludes only `/api`/`/api/*`, `/_next/static/*` (anchored with trailing slash) and exact `/robots.txt`; lookalike paths (`/_next/staticfoo`, `/_next/static`, `/robots.txtfoo`, `/robots.txt/x`) pass through the proxy and receive nonce CSP/COOP headers.
- **Missing asset paths:** `/wasm/*` responses use per-request nonce CSP plus COOP/COEP/CORP/mutable cache headers through the proxy, so a missing `/wasm/*` file on Next start renders the nonce-CSP 404 page; the Cloudflare Worker entry returns a plain-text `404` with `CSP: default-src 'none'`, COEP/CORP and `no-store` for missing `/_next/static/*` or `/wasm/*` assets and a plain-text `405 Method Not Allowed` (`Allow: GET, HEAD`) for non-GET/HEAD requests to those isolated asset paths. Missing `/_next/static/*` on Next start remains Next's plain-text 404.
- **Parallel test build lock:** `next-foundation-build.ts` (split from `next-foundation-helpers.ts` to keep both files under the 400-LOC soft cap) serializes `build:worker` across test processes with an atomic `.next-build.lock` directory (gitignored), and all Next foundation suites (including dev) await it before starting servers. Clean parallel `bun run test -- apps/web/tests/routes/next-foundation` without a prebuild passes from a missing stamp; no shared `.next`/`.open-next` race.
- **Locale redirects (T-056 core):** in addition to root `307`, uppercase/trailing-slash `308`, T-056 redirects unprefixed canonical English route prefixes (`/studio`, `/projects`, `/sign-in`, `/sign-up`, `/forgot-password`, `/auth`, `/billing`, `/brand-kits`, `/templates`, `/tools`, `/youtube`, `/checkout`, `/subscription`, `/settings`, `/admin`) to `/en/*` with `308`. Full legacy alias/retirement rules (`/login`, `/register`, `/compare`, products, solutions, creators, `/404`/`/405` `410`, etc.) remain the approved T-072 redirect surface.
- **Guard and freshness tests:** `opennext-env-guard.mjs` parses `export`, escaped double quotes (including trailing escaped backslashes), literal single-quoted contents and inline comments; scans local env files plus sensitive CI-injected `process.env` keys; covers sensitive short values (excluding common placeholder literals) and scans all non-binary output files including `.cache`. `next-foundation-guard.test.ts` exercises parsing, sanitization idempotency, escaped/commented/short/CI secret leaks, public-value exemptions and the pure Worker freshness evaluator (manifest/build-id/stamp/mtime mismatches).
- **Scope note:** the earlier branch commits `6561417`, `315de12`, `36f7261` fix pre-existing full-suite blockers (sandbox raw SDK module map, legacy JSX LOC splits including checkout/admin/inspector/auth-preview, Vite build chunk size) and are listed in T-056 `owned_paths` so the mandatory full `bun run test` gate passes on this branch; they do not change T-056 acceptance claims. Extracted component copy matches the pre-split checkout strings exactly (labels and Arabic validation/status messages restored).
- **Walking-skeleton debt and hard-rule audit:** T-056 ships only truthful walking-skeleton pages: neutral AR/EN copy states that sign-in, projects and editing are not available yet, uses seeded Instrument Sans/Instrument Serif/JetBrains Mono via local WOFF2, flat Cairo Print colors, semantic landmarks/headings, visible focus rings and 44px links. Checked against `ACC-01/02/08/09`, `COL-01..06`, `TYP-01`, `TRU-01..07`, `CPY-01..16`, `MOB-01..06`; motion rules are N/A (no motion exists). No full marketing page, legal page, auth form or editor has shipped yet; those remain gated by the truth matrix and T-057 (design system/Arabic Alexandria font), T-060 (bilingual content/SEO), T-062 (auth), T-064 (workspace shell), T-065 (projects), T-069/T-070 (Studio runtime, worker chunks and actual WASM browser proof), T-072 (legacy Vite removal and full route/redirect surface) and T-073 (release proof). `.env.example` and `apps/edge-api/README.md` already document the Next dev/Worker routing model.

## Addendum - 2026-12-25: T-057 Cairo Print design system and CSP-safe primitive mapping

- **Tokens and fonts:** `apps/web/src/styles/tokens.css` defines Tailwind 4 `@theme static` tokens for paper/ink/iris/Cairo blue/oxblood/night surfaces, status/caption tones, type scale, 4px spacing, radii, 2px focus rings and 120/180/280ms motion durations/easings, plus a scoped `[data-surface="studio"][data-theme="dark"]` palette with accessible dark text/action/status pairs. `apps/web/src/styles/fonts.ts` uses three separate `next/font/local` loaders (Alexandria Arabic, Alexandria Latin with explicit unicode ranges and `adjustFontFallback: false`, and JetBrains Mono 400); WOFF2 files and OFL licenses are committed under `apps/web/src/styles/fonts/`; `biome.json` enables `css.parser.tailwindDirectives` for Biome 2.6.10. All root layouts, global-not-found/error and the gated harness apply the font variables and foundation CSS.
- **Base UI 1.9.0 CSP audit:** installed Base UI `SelectRoot`, `Progress`, `AccordionPanel`, `Dialog` portal/focus guards and Floating UI `Menu`/`Tooltip`/`Toast` positioners emit inline `style` attributes or inline scripts that conflict with T-057's zero-inline-style and strict `style-src 'self'` requirements. The CSP-safe mapping is: Base UI `Button`, `Field.Root`/`Field.Label`, `Tabs` without `Indicator`, and `DirectionProvider`; native `<select>` inside Base UI `Field`; native `<dialog>` (`showModal`, Escape, explicit Tab focus trap/wrap, backdrop, focus restore) for Dialog/Sheet; native `<progress>`; semantic ARIA Accordion; non-portal CSS logical-positioned Menu/Tooltip; `aria-live` Toast region. Every primitive has 44px targets, 2px `:focus-visible` ring, logical RTL/LTR layout, Lucide-only icons and loading/disabled/empty/error/offline states where applicable. `Tabs` resolves direction from explicit `dir`, enclosing `DirectionProvider`, or `document.dir`; `Tooltip` maps `aria-describedby` onto the focusable trigger and closes on `Escape` for hover and focus; `Menu` exposes selected items as `menuitemcheckbox` with `aria-checked` and opens to the last item on `ArrowUp`; `Accordion` skips disabled headers in keyboard navigation. `RuntimeStyleGuard` moves Next's App Router announcer CSSOM `position:absolute` style attribute to `.mj-route-announcer`, so the hydrated light DOM has zero `[style]` attributes; layouts and global error/not-found boundaries import it directly from `components/ui/runtime-style-guard` so no page entry pulls the full client UI barrel. `IconButton` is a true square 44px target, and sheet entrances use direction-aware CSS custom properties instead of a physical `translateX`.
- **Harness and tests:** `/{locale}/harness/design-system` is a dynamic, `robots: noindex, nofollow`, env-gated (`MUEJAM_DESIGN_SYSTEM_HARNESS=1`) root layout + page returning 404 otherwise; `/design-system` remains retired. `apps/web/tests/design-system/**` covers tokens/font contracts, SSR component/AX state (including Field `aria-describedby`/`aria-invalid`), static CSP/RTL/LOC guards, EN/AR axe-core 4.14.1 AA audits (injected via `page.evaluate(axe.source)`, not `<script>` tags), computed contrast (including disabled/placeholder/status/dark Studio), 44px targets, focus rings, keyboard focus traps/overlays, RTL tab direction and mirrored Sheet geometry, 320–1440 overflow, reduced motion, self-hosted font loading and zero CSP violations/inline styles. `axe-core@4.14.1` is pinned exact (MPL-2.0, quarantine-compliant) and the tracked `csp-hashes.generated.json` is refreshed after layout/font changes.
