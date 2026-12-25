# Muejam Studio — Naming Conventions (`MJS-NAME-001`)

Consistent, self-documenting names prevent unit bugs (`studio`'s ms/sec and `px/%` confusion), bundle leaks, and cross-developer friction.

---

## 1. Repository Files & Directories

| Artifact | Convention | Examples (Good) | Avoid |
| :--- | :--- | :--- | :--- |
| **Package / Crate dirs** | `kebab-case` matching workspace name | `crates/muejam-kernel`, `packages/media-engine`, `apps/edge-api` | `mediaEngine`, `Media_Engine` |
| **TypeScript / TSX files** | `kebab-case.ts` / `kebab-case.tsx` | `timeline-canvas.tsx`, `quickjs-host.ts`, `blob-store.ts` | `TimelineCanvas.tsx`, `utils.ts` |
| **Rust modules** | `snake_case.rs` | `time.rs`, `interval_index.rs`, `soft_knee.rs` | `TimeUtils.rs`, `helpers.rs` |
| **Tests** | Dedicated `<pkg>/tests/<module>/*.test.ts` (TS), `#[cfg(test)]` + `crates/<crate>/tests/*.rs` (Rust), root `tests/e2e/*.spec.ts` (E2E) — zero test files inside `src/` | `packages/media-engine/tests/capabilities/probes.test.ts`, `crates/muejam-kernel/tests/undo_proptest.rs`, `tests/e2e/coop-isolation.spec.ts` | `src/probes.test.ts`, `test1.ts`, `misc.test.ts` |
| **ADRs & Docs** | `docs/adr/NNNN-kebab-title.md` · `UPPER_SNAKE_CASE.md` for top manuals | `0009-simd-avx2-lane.md`, `STYLE_GUIDE.md`, `NAMING_RULES.md` | `adr9.md`, `notes_final_v2.md` |

---

## 2. TypeScript & SOLID/OOP Identifiers (`packages/`, `apps/`)

| Construct | Convention | Exact Rules & Examples |
| :--- | :--- | :--- |
| **Types / Classes / Components** | `PascalCase` | `TimelineSnapshot`, `CanvasTimeline`, `GenerateIntent`, `BrandKitLogo` |
| **Ports / Provider Interfaces** | `I` prefix + noun (`PascalCase`) | `ILLMProvider`, `ITTSProvider`, `IGenMediaProvider`, `IBlobStore`, `IBillingAdapter` |
| **Functions / Variables** | `camelCase`, verb-first for fns | `computeFitMatrix()`, `reserveCredits()`, `isConfigSupported()` |
| **Compile-time Constants** | `UPPER_SNAKE_CASE` | `FLICKS_PER_SECOND`, `MAX_CLIPS_PER_TRACK`, `VIDEO_QUEUE_LIMIT` |
| **Unit Suffixes (MANDATORY)** | Explicit physical/time unit suffix | `startFlicks`, `inFlicks`, `durationMs`, `sampleRateHz`, `widthPx`, `offsetNorm`, `luFsTarget` — **never** bare `time`, `duration`, or `size` |
| **Branded Wire Types** | Exact domain aliases | `FlicksInt53`, `ClipId`, `TrackId`, `Sha256Hex`, `DocumentHash` |
| **React Hooks / Workers** | `use*` hooks · `*.worker.ts` / `*.worklet.ts` | `useInspectorSelection()`, `media.worker.ts`, `pcm-ring.worklet.ts` |

---

## 3. Rust DOD Identifiers (`crates/`)

- **Crates & Modules:** `snake_case` (`muejam_kernel`, `dirty_index`).
- **Types / Enums / Traits:** `PascalCase` (`Flicks(pub i64)`, `MediaKind::Video`, `TrackStorage`, `FramePlan`).
- **Error Enums:** `*Error` implementing `std::error::Error` with contextual variants (`FlicksOverflowError`, never bare `Err("failed")`).
- **Invariants & Constants:** `UPPER_SNAKE_CASE` (`pub const FLICKS_PER_SECOND: i64 = 705_600_000;`, `pub const MAX_UNDO_STEPS: usize = 200;`).
- **WASM Exports (`wasm-bindgen`):** Suffix raw pointer / byte-slice exports cleanly (`eval_frame_plan_into`, `apply_tx_cbor`) and range-checked JS boundary wrappers (`flicks_to_int53`).

---

## 4. Database, API, Env Vars & Git

| Layer | Convention | Examples |
| :--- | :--- | :--- |
| **Postgres Tables & Columns** | `snake_case` plural tables, `_flicks`/`_json`/`_r2_key` suffixes | `project_assets`, `user_wallets`, `duration_flicks`, `caption_preset_json`, `logo_r2_key` |
| **`PL/pgSQL` Functions** | Verb-first `snake_case` | `reserve_credits`, `settle_or_release_credits`, `settle_billing_webhook` |
| **HTTP Routes** | Lowercase `kebab-case` nouns + `:param` | `/api/projects/:id`, `/api/recipes/:slug`, `/api/billing/webhook`, `/r/:slug` |
| **Environment Variables** | `UPPER_SNAKE_CASE` (prefix public client vars `NEXT_PUBLIC_`) | `APP_ORIGIN`, `DATABASE_URL`, `OAUTH_ENC_KEY_V1`, `NEXT_PUBLIC_POSTHOG_KEY` |
| **Git Branches** | `<type>/t-<NNN>-<kebab-slug>` | `feat/t-001-flicks-math`, `fix/t-013-dpb-submit-order`, `docs/adr-0009-simd` |
| **Commit Messages** | Conventional Commits (`<type>(<scope>): <imperative>`) | `feat(kernel): implement Flicks i64/int53 bounds`, `test(storage): add 409 rebase spec` |
| **Task & Req IDs** | `T-NNN` · `REQ-<DOM>-NN` · `ADR-NNNN` | `T-006`, `REQ-TIM-04`, `ADR-0005` |
