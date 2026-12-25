# Thin Deployable App Rules (`apps/`)

Applies strictly to `apps/web` (Next.js 16 App Router + React 19 + Tailwind 4 + OpenNext Cloudflare per `ADR-0013`) and `apps/edge-api` (Cloudflare Workers + Hono).

## Core Separation
1. **Zero Core Math in `apps/`:** Keep `apps/web` and `apps/edge-api` thin wiring layers. All timeline math belongs in `crates/muejam-kernel`; all media pipelines belong in `packages/media-engine`; all DB/ledger queries belong in `packages/db`.
2. **Strict Bundle Boundary:** `apps/web` must **never** import `@muejam/db` or server secrets (enforced by Biome `overrides`).
3. **Dedicated Test Directory:** Place app unit/route tests under `apps/<app>/tests/**` (never inside `src/`) and cross-package E2E/security suites under root `tests/e2e/**`; keep `"include": ["src", "tests"]` in every `tsconfig.json`.

## `apps/web` (Studio Frontend) Rules
- **Visual System (`docs/design/DESIGN.md`):** Use the Cairo Print palette and Tailwind 4 tokens in `apps/web/src/styles/tokens.css`, self-hosted Alexandria (Arabic + Latin) + JetBrains Mono via `next/font/local` (`src/styles/fonts.ts`), Base UI-backed/CSP-safe primitives from `apps/web/src/components/ui/**`, logical-property RTL/LTR layout, 44px targets, 2px focus rings, WCAG 2.1 AA contrast/axe checks, and zero inline style attributes or legacy `@muejam/ui` CSS imports in Next code (`T-057`).
- **0 React Root Re-Renders/s Playback:** Read playhead time directly from the shared `Atomics` buffer inside Canvas/WebGPU loops; never push `currentTime` into React `useState` or Zustand during playback.
- **Route-Group COOP/COEP Isolation (`ADR-0013`):** Separate `(site)`, `(auth)`, `(app)` and `(studio)` root layouts plus `apps/web/src/proxy.ts` emit `COOP: same-origin` + `COEP: require-corp` + `CORP: same-origin` + `Cache-Control: private, no-cache` + nonce CSP (`'wasm-unsafe-eval'` only) for `/studio/*`; auth/app/admin use `COOP: same-origin-allow-popups` + `private, no-store`. Crossing into or out of Studio must use plain document links / `window.location.assign()`, never client-side router `pushState`/`<Link>` across root layouts. Legacy Vite `studio.html`/`app.html`/dual-HTML files are retained only until `T-072` removes them.
- **Component Size:** Logic hooks & handlers `<= 60` LOC; declarative JSX layout components `<= 150` LOC; soft file cap `<= 400` LOC (`450` hard block — extract cohesive helper modules/sub-components rather than stripping important logic).

## `apps/edge-api` (Cloudflare Workers + Hono) Rules
- **Default-Deny Auth & RBAC (`REQ-SEC-01/02`):** Enforce authenticated `httpOnly` cookie sessions and `owner_id == auth.sub` on every `/api/*` route outside the explicit allowlist (rate-limited public-fields-only `GET /api/recipes/:slug` in `P0`).
- **Hasura Data API & Atomic `PL/pgSQL` Ledger (`REQ-SEC-07`):** Use Hasura GraphQL (`/api/graphql`, user JWT claims, allowlisted operations) for browser/app data reads; never expose `HASURA_ADMIN_SECRET`. Keep PostgreSQL as Hasura's backing database (standard `postgres` driver, no Neon serverless) for Better Auth and single-statement `PL/pgSQL` functions (`READ COMMITTED` + `SELECT ... FOR UPDATE`) for wallet reservations and billing webhook settlement.
- **Egress & Uploads (`REQ-SEC-03/06/08`):** Allowlist-only stock HTTPS egress (`redirect: 'manual'`, literal-IP rejection); `256 KiB` JSON body cap (`413`); magic-byte `PNG`/`WebP` Brand Kit logos only (reject `.svg`); pin OAuth callbacks to server `APP_ORIGIN` and encrypt tokens via versioned `AES-256-GCM`.
