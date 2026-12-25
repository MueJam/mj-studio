# MJw Web Port Matrix (Phase 0)

Frozen reference: `C:\FM\MJw` commit `2b8add1` (post-cleanup). Reference screenshots at 390 / 768 /
1440 px for all 14 routes live in the local temp folder `mjw-reference/` (not committed because full-page
PNGs exceed the 500 KiB tracked-blob cap).

## Locked decisions

- React stack (superseded 2026-12-25 by `ADR-0013` / `T-056`): `apps/web` now builds on Next.js 16 App Router + React 19 + Tailwind 4 + OpenNext Cloudflare; legacy Vite 7 MPA config and dual-HTML files remain only until `T-072` removes them. Historical references below describe the Phase 0 porting baseline, not the current runtime.
- Design system: MJw Neo-Cairo Paper/Iris is canonical for public pages and `/studio`; video stage keeps dark `--stage: #111113`. Darkroom remains only optional under `[data-theme="dark"]`.
- Security profiles: current Next route-group layouts, `apps/web/src/proxy.ts` CSP/COOP/COEP rules and `docs/design/FRONTEND_ROUTE_MAP.md` are canonical per `ADR-0013`; the Phase 0 `dual-html-policy.ts`/`html-security-headers.ts` files are legacy and removed in `T-072`.
- Media: `.webm` clips + `.webp` posters only; no committed `.mp4` / `.mov` / `.mkv`.
- Dynamic geometry: canvas only (timeline clips, playhead, drag ghosts, snap lines, viewport gizmo); static CSS classes / `data-*` for discrete states. No `style={{...}}` or `style.setProperty` inline style mutations under strict nonce CSP.
- Assets/dependencies: copy static OG PNGs directly; no `sharp`/`satori`/`@resvg/resvg-js` build deps.
- Auth: port exact MJw `/sign-in`, `/sign-up`, `/forgot-password` UI and wire to real T-026 httpOnly cookie/OAuth PKCE endpoints; `/auth` + `/auth/*` clean redirects/aliases. `/early-access` waitlist uses `PUBLIC_WAITLIST_ENDPOINT`, with clearly labelled local preview fallback only when unset.
- Task ledger: T-019, T-031, T-032 preserved as remaining P0 items; migration/post-P0 tasks added as T-033..T-040 in `.agents/state/features.json` + `TASKS.md`.

## Two security profiles

| Family | Routes | COOP | COEP / CORP | CSP |
| --- | --- | --- | --- | --- |
| `studio` | `/studio`, `/studio/*` | `same-origin` | `require-corp` / `same-origin` | nonce scripts + `'wasm-unsafe-eval'`, `worker-src 'self'`, `form-action 'self'` |
| `app` / public | `/`, `/recipes`, `/pricing`, `/for-agencies`, `/early-access`, `/privacy`, `/terms`, `/design-system`, `/404`, `/405`, `/sign-in`, `/sign-up`, `/forgot-password`, `/auth`, `/auth/*`, `/billing`, `/billing/*`, `/r/:slug`, `/projects`, `/brand-kits` | `same-origin-allow-popups` | none | nonce scripts/styles, no `wasm-unsafe-eval`, `form-action 'self' https://checkout.stripe.com` |

## MJw file mapping

| MJw source | Muejam target |
| --- | --- |
| `src/styles/{tokens,global,fonts}.css` | `packages/ui/src/styles/` + `packages/ui/src/tokens.css` (canonical MJw tokens, shared UI primitives in `packages/ui/src/components/`) |
| 28 Astro `<style>` blocks | extracted ordered CSS in `packages/ui/src/styles/scoped/` (same class names/rules) |
| `src/data/*.ts` | `apps/web/src/features/site/data/*.ts` (Astro-only `ImageMetadata` replaced with public URL/dimension metadata) |
| `src/lib/{auth,demo-machine,format,studio-keys,studio-state,video-sync,waitlist,studio-drawer}.ts` | `apps/web/src/features/site/lib/*.ts` (session/token wiring added separately) |
| `src/components/ui/{Icon,FaqList,ArtPlate}.astro`, `brand/Logo.astro`, layout `Header/Footer` | `apps/web/src/features/site/components/` React TSX with equivalent markup/CSS |
| `src/components/sections/*.astro`, `pricing/PlanCards.astro` | `apps/web/src/features/site/components/sections/` React TSX |
| `src/components/interactive/*` (CutRoom, Waitlist) | `apps/web/src/features/site/components/interactive/` React TSX; `.webm`/poster only; no inline styles |
| `src/components/studio/*` (MJw light preview UI) | `apps/web/src/features/studio/` React TSX shell, wired onto Muejam canvas timeline/SAB bridge |
| `src/pages/*.astro` (14 routes) | `apps/web/src/features/site/pages/` React route components + `routes.tsx`; prerendered clean-URL HTML |
| `src/assets/art`, `src/assets/brand`, `src/assets/fonts`, `src/assets/video/*.webm/webp`, `public/*` | `apps/web/public/assets/...`, `apps/web/public/og`, `apps/web/public/{favicon.svg,...}` |
| `emails/` | `emails/` at repository root (or `apps/web/emails` reference copy) |
| `docs/RESEARCH_BRIEF.md`, `PRODUCT.md`, `DESIGN.md` | `docs/design/` reference docs; `docs/STYLE_GUIDE.md` updated for Neo-Cairo default |

## MJw route classification

- Studio isolated: `/studio`.
- App/public prerendered: `/`, `/recipes`, `/pricing`, `/for-agencies`, `/early-access`, `/privacy`, `/terms`, `/design-system`, `/404`, `/405`, `/sign-in`, `/sign-up`, `/forgot-password`.
- App family (existing): `/auth`, `/auth/*`, `/billing`, `/billing/*`; planned `/projects`, `/brand-kits`, `/r/:slug`.

## OpenCut parity matrix (classic UX checklist)

Tier 1 (ship on current Muejam engine / flat typed WASM ABI; no kernel schema changes):

- Projects: create/rename/delete/info, OPFS persistence, migration, import/export project.
- Media: local import + drag-drop, metadata, proxies/peaks, thumbnails/waveforms, filter/sort, drag to timeline, drop overlays.
- Preview: real playback/scrub, WebGPU compositor framing, transform handles/snap guides, selection hit-testing, aspect/fit controls, captions overlay, context menu/toolbar, fullscreen/zoom.
- Timeline: tracks (main/overlay/audio/caption) add/remove/mute/hide, selection, move/trim/split/delete/ripple/lift, duplicate, copy/paste, snapping, bookmarks, zoom, undo/redo through SDK/kernel.
- Properties: speed, fit, transform, opacity, gain, ducking, fades, captions/text basics.
- Export: presets, progress/cancel, encodeQueue backpressure, audio loudness pipeline.
- Muejam P0 flows: transcript rough-cut (T-019/T-031), Brand Kits/Recipes `/r/:slug`, visual diff + GenerateIntent preview (T-032), onboarding/shortcuts help.
- Studio chrome: editor header/export button, onboarding, mobile gate, empty/loading/error states.

Tier 2 (deferred; requires new Rust/WGSL/CBOR/WASM work + RFC):

- Keyframe/easing curve evaluator and timeline keyframe editing.
- Arbitrary video effects/filters stacks.
- Interactive vector mask drawing.
- Audio separation.
- Stickers and bundled sound-effect libraries.
- Dedicated mobile/desktop editor shells, plugins, MCP/headless/scripting.

## Reorganization note (2026-12-23)

- Shared UI components (`Icon`, `Logo`, `ArtPlate`, `FaqList`, `Picture`, `cx`) and all site/studio CSS live in `packages/ui/src/{components,styles,styles/scoped}`.
- Site feature code lives in `apps/web/src/features/site/**`; studio code in `apps/web/src/features/studio/**`, `features/projects/**`, `features/media-bin/**`, `features/timeline/**`, and `features/viewport/**`; prerender script in `apps/web/scripts/prerender-site.tsx`.
- `T-037` wires the studio editor store, OPFS project/asset persistence and lazy T-012 media ingest worker. `/assets/*` responses now carry `COEP: require-corp` + `CORP: same-origin` so module workers load inside the isolated studio profile.
- `T-038` makes the Rust kernel the timeline edit authority via staged (gitignored) WASM `muejam_kernel` with a deterministic in-memory fallback: flat typed edits + `apply_command_cbor` batches, canonical RFC 8949 snapshot CBOR parity, interactive canvas drag/trim/split/clipboard/snap/bookmarks/zoom/tracks (mouse-drag playhead scrub, Main magnetic reorder, colored deletable bookmarks, non-overlap placement and complete imported-clip metadata), track `hidden` state, schema v2 migration and CSP-safe static track headers/accessible mirror. Audio fades remain deferred to Phase 6.

## Auth, waitlist, and endpoint map

- Existing T-026 public routes: `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/oauth/:provider/start`, `GET /api/auth/oauth/:provider/callback`.
- Required browser flow wiring: `/sign-in`, `/sign-up`, `/forgot-password` call corresponding T-026 endpoints/OAuth starts; if credential sign-up/sign-in or forgot-password endpoints are absent they get explicit edge-api tasks rather than local-only mock success.
- Waitlist: `apps/web` reads `PUBLIC_WAITLIST_ENDPOINT`; when absent, preview mode saves capped localStorage entries and visibly labels "Preview build — nothing is sent"; when set, POST JSON with abort timeout, 429/5xx/network mapping, and honeypot.

## Phase 0 deliverable checks

- Frozen reference screenshots: 42 files (14 routes × 390/768/1440) captured from MJw `dist` with reduced motion.
- MJw source inventory: 14 pages, 28 style-bearing Astro components/pages, 190 tracked files, 34 inline-style occurrences to eliminate, 13 `.mp4` references to drop.
- Task ledger: T-033..T-040 added and `TASKS.md` synced via `bun run tasks:sync`.
