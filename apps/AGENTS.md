# Thin Deployable App Rules (`apps/`)

Applies strictly to `apps/web` (React 19 + Vite SPA) and `apps/edge-api` (Cloudflare Workers + Hono).

## Core Separation
1. **Zero Core Math in `apps/`:** Keep `apps/web` and `apps/edge-api` thin wiring layers. All timeline math belongs in `crates/muejam-kernel`; all media pipelines belong in `packages/media-engine`; all DB/ledger queries belong in `packages/db`.
2. **Strict Bundle Boundary:** `apps/web` must **never** import `@muejam/db` or server secrets (enforced by Biome `overrides`).
3. **Dedicated Test Directory:** Place app unit/route tests under `apps/<app>/tests/**` (never inside `src/`) and cross-package E2E/security suites under root `tests/e2e/**`; keep `"include": ["src", "tests"]` in every `tsconfig.json`.

## `apps/web` (Studio Frontend) Rules
- **Visual System (`docs/STYLE_GUIDE.md`):** Use the canonical OKLCH darkroom tokens, `tabular-nums` monospace SMPTE timecodes, WCAG 2.1 AA contrast + focus rings, and Sage/Clay Visual Diff ghost blocks.
- **0 React Root Re-Renders/s Playback:** Read playhead time directly from the shared `Atomics` buffer inside Canvas/WebGPU loops; never push `currentTime` into React `useState` or Zustand during playback.
- **Dual-HTML COOP/COEP Isolation:** `/studio/*` (`studio.html`) emits `COOP: same-origin` + `COEP: require-corp` + `Cache-Control: private, no-cache`; `/auth/*` and `/billing/*` (`app.html`) emit `COOP: same-origin-allow-popups` + `no-cache`. Crossing the boundary must trigger hard document navigation (`window.location.assign`), never SPA `pushState`.
- **Component Size:** Logic hooks & handlers `<= 60` LOC; declarative JSX layout components `<= 150` LOC; soft file cap `<= 400` LOC (`450` hard block — extract cohesive helper modules/sub-components rather than stripping important logic).

## `apps/edge-api` (Cloudflare Workers + Hono) Rules
- **Default-Deny Auth & RBAC (`REQ-SEC-01/02`):** Enforce authenticated `httpOnly` cookie sessions and `owner_id == auth.sub` on every `/api/*` route outside the explicit allowlist (rate-limited public-fields-only `GET /api/recipes/:slug` in `P0`).
- **Hasura Data API & Atomic `PL/pgSQL` Ledger (`REQ-SEC-07`):** Use Hasura GraphQL (`/api/graphql`, user JWT claims, allowlisted operations) for browser/app data reads; never expose `HASURA_ADMIN_SECRET`. Keep PostgreSQL as Hasura's backing database (standard `postgres` driver, no Neon serverless) for Better Auth and single-statement `PL/pgSQL` functions (`READ COMMITTED` + `SELECT ... FOR UPDATE`) for wallet reservations and billing webhook settlement.
- **Egress & Uploads (`REQ-SEC-03/06/08`):** Allowlist-only stock HTTPS egress (`redirect: 'manual'`, literal-IP rejection); `256 KiB` JSON body cap (`413`); magic-byte `PNG`/`WebP` Brand Kit logos only (reject `.svg`); pin OAuth callbacks to server `APP_ORIGIN` and encrypt tokens via versioned `AES-256-GCM`.
