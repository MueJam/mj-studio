# Muejam Studio — Delivery Roadmap (`MJS-ROADMAP-001`)

Synchronized 100% with [SRS.md](specs/SRS.md) (`MJS-SRS-001 v1.2.2`), [GTM_AND_ECONOMICS.md](specs/GTM_AND_ECONOMICS.md) (`MJS-GTM-001 v1.0.1`), and `.agents/state/features.json` (`T-001`–`T-032`).

> **Scope Discipline Rule:** Never start `P1` work until **all 32 `P0` contracts** flip to `PASS` and pass the M4 Launch Gate.

---

## Phase Overview

```mermaid
flowchart LR
  PRE["Pre-Code Sprint\n(30-Day Validation)\n40+ Founding Passes"] --> P0A["P0 Wave 1 · Wks 1–4\nKernel, Probe, Demux,\n@muejam/sdk, Drizzle"]
  P0A --> P0B["P0 Wave 2 · Wks 5–8\nText WASM, GPU, SAB Audio,\nEdge Auth/R2/Stripe"]
  P0B --> P0C["P0 Wave 3 · Wks 9–12\nParakeet ASR, Transcript UI,\nDiff Drawer & E2E Gate"]
  P0C --> P1["P1 · Wks 13–20 (Ships M6)\nStage 2 Critic, Director, L1,\nwgpu Cloud, Team Seats"]
  P1 --> P2["P2 · Wks 21+ (Ships M8+)\nPlugin Sandbox, Batch CLI,\nYouTube Loop, RTL & Paymob"]
```

---

## Stage 0 — Pre-Code Paper Validation & Harness Ready (Current Gate)
- **Status:** Engineering Harness & Zero-LOC Monorepo (`c:\FM\Muejam`) **READY**.
- **Commercial Validation Track ([GTM §7](specs/GTM_AND_ECONOMICS.md#7-pre-code-selling-plan-how-to-sell-muejam-on-paper-in-30-days)):**
  - **Wk 1:** 30 switcher & agency interviews (`>= 65%` switch commitment).
  - **Wk 2:** Outcome-only landing page + 3 smoke-test creatives (`>= 12%` waitlist conversion).
  - **Wk 3:** Batch 1 Concierge Rough-Cut Sprint + Founding Annual Pass (`$99` / `$299` agency; `>= 40` paid pre-orders).
  - **Wks 4–5:** Rolling Batch 1 concierge delivery locking real rough-cut benchmarks & `P0` acceptance criteria.

---

## Tier `P0` — MVP Core (Weeks 1–12 / M1–M3, Launches Month 4)

3-Developer parallel execution with strict non-overlapping `owned_paths` (run `bun run tasks --ready`):

| Window | Dev A (`core-rust`) | Dev B (`media-gpu`) | Dev C (`app-edge`) | Milestone Gate |
| :--- | :--- | :--- | :--- | :--- |
| **Wks 1–2** | `T-001` Flicks `i64`/`int53`, `T-002` Immutable Track Store, `T-003` `O(1)` Undo + BLAKE3 CBOR, `T-004` Flat Index | `T-011` Browser Probe & `§7.2` Fallback, `T-012` Mediabunny VFR + Proxy/Peak Writer | `T-020` `@muejam/sdk`, `T-024` Drizzle Schema (assets, subscriptions, wallets, recipes) | Kernel query `<= 0.05 ms`, SDK `erasableSyntaxOnly` |
| **Wks 3–4** | `T-005` Magnetic Ripple, `T-006` Speed-Exact Anchors (`Eq. 3`), `T-007` Affine Matrix (`Eq. 2`), `T-008` Stage 1 Verifier + 100k `proptest` | `T-013` DPB-safe `VideoFrame` Decode (`submit()` → `close()`) + Tiered `GPUTexture` Cache | `T-021` `ts-blank-space` + `@jitl/quickjs-ng` Sandbox, `T-022` `GenerateIntent` Firewall, `T-023` AI Providers, `T-025` `PL/pgSQL` Ledger | `muejam-kernel <= 250 KB` gz, 0 leaked handles, 0 spend-bypass |
| **Wks 5–8** | `T-009` Lazy `crates/muejam-text` (`<= 500 KB`), `T-010` OPFS Storage Worker (`IBlobStore`, `clip_id` 409 rebase) | `T-014` WebGPU Graph (HDR, `JFA+1`, captions), `T-015` Chunked Audio Ducking, `T-016` SAB `AudioWorklet`, `T-017` Audio-PTS Slave, `T-018` HW Export | `T-026` Hono Auth/Allowlist Egress, `T-027` Direct R2 (`CORP`) + PNG/WebP Logos, `T-028` Stripe Checkout/Webhook, `T-029` Dual-HTML COOP, `T-030` Thin React UI | `60 fps` playback @ `0` React re-renders/s, `<= 5s` 30s export, `crossOriginIsolated === true` |
| **Wks 9–12** | **Assists Dev C:** `T-031` (Recipe/BrandKit UI) & `T-032` | `T-019` Isolated Parakeet WebGPU ASR (`<= 2s` teardown) → **Assists Dev C:** `T-031`/`T-032` | `T-031` Transcript Rough-Cut + Public JSON Recipes (`/r/:slug`), `T-032` Visual Diff Drawer & Playwright/DAST CI | **All 32 `P0` tasks `PASS` → Public M4 Launch** (`$0` clean 1080p Free, `$19` Creator, `$39` Pro) |

---

## Tier `P1` — Agent Craft, Cloud & Teams (Weeks 13–20 / M4–M5, Ships Month 6)

Unlocks immediately after `P0` Exit Gate passes:
1. **Stage 2 Perceptual Critic (`REQ-AGT-05/06`):** Cut-boundary triplet evaluation ($K \le 2$ bounded repair) + Prompt/Script-to-Timeline Director.
2. **Rate-Normalized $L_1$+DP Auto-Reframe & Highlights (`REQ-SEM-03/04`):** `crates/muejam-kernel/src/reframe.rs` solving `Eq. (6)` on canonical 30 Hz grid + Active Speaker Detection.
3. **Cloud Headless Render Farm (`REQ-MED-08`):** `apps/render-worker` (`Rust wgpu` + NVENC/FFmpeg mux) achieving **$\text{SSIM} \ge 0.995$ on pre-encode RGBA** (unlocks Pro tier's 20 Cloud 4K exports/mo).
4. **Shared Team Workspaces & Review Links (`REQ-DATA-03`, `REQ-SEC-01`):** `workspace_members` RBAC seats (`+$22/seat`) + token-scoped `GET /api/review/:token` (unlocks full `$79/mo` Studio/Agency plan).
5. **Craft Upgrades:** Curved WSOLA speed ramps (`REQ-TIM-07`), `COLRv1` vector emoji (`REQ-MED-05`), In-Editor TypeScript Scripting Tab (`REQ-EXT-01`), `.otio` interchange (`REQ-INT-05`), and optional CrisperWhisper verbatim disfluency pass (`REQ-SEM-01`).

---

## Tier `P2` — Ecosystem & Retention Closed Loop (Weeks 21+ / M6+, Ships Month 8+)

1. **Third-Party Plugin Sandbox (`REQ-EXT-02`):** Capability-manifest plugins + static Naga/Tint bounded-loop WGSL verification (`0` OS GPU TDR crashes).
2. **Headless Batch CLI & Ad Variant Engine (`REQ-EXT-03`):** Executes parameterized Code Mode scripts locally or via Cloud Render Workers.
3. **YouTube Direct Publish & Excess Retention Loop (`REQ-INT-06`, `REQ-PUB-01/02`):** Resumable YouTube upload + `audienceWatchRatio` ingestion computing `Eq. (7)` log-capped excess retention decay (plus manual CSV import for TikTok/Reels).
4. **Global Localization Adapter:** Arabic/MENA RTL UI (`unicode-bidi` + HarfRust in `muejam-text`) and regional Paymob adapter (`REQ-SEC-07` `PL/pgSQL` parity).
