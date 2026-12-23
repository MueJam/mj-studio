# Muejam Studio — Per-Developer Task Board (`TASKS.md`)

> **AUTO-GENERATED — DO NOT EDIT MANUALLY.** Source of truth is `.agents/state/features.json`. Regenerate via `bun run tasks:sync`.
> Baselines: `MJS-SRS-001 v1.2.2` · `MJS-GTM-001 v1.0.1` · Progress: **24/32 PASS**

| Developer Track | Scope & Handoff Rule | Total | Ready Now | Passed |
| :--- | :--- | :-: | :-: | :-: |
| **`core-rust`** | `core-rust` | 10 | **0** | 10 |
| **`media-gpu`** | `media-gpu` | 9 | **2** | 7 |
| **`app-edge`** | Core UI/API; Dev A/B assist on `T-031`/`T-032` | 13 | **3** | 7 |

---

## Developer A — Core Rust, Text WASM & OPFS Storage (`core-rust`)

| Task | State | Window | Deliverable | Deps | SRS Reqs | Owned Paths |
| :--- | :-: | :-: | :--- | :--- | :--- | :--- |
| [x] `T-001` | `PASS` | Wk 1 | Flicks i64/int53 timebase & overflow guards | — | `REQ-TIM-01` | `crates/muejam-kernel/src/time/**` |
| [x] `T-002` | `PASS` | Wk 1 | Discriminated media enums & immutable track store | T-001 | `REQ-TIM-02` `REQ-TIM-06` | `crates/muejam-kernel/src/model/**`<br>`crates/muejam-kernel/src/store/**` |
| [x] `T-003` | `PASS` | Wk 2 | O(1) 200-step snapshot undo & canonical BLAKE3 CBOR commit hash | T-002 | `REQ-TIM-02` `REQ-TIM-03` `REQ-DATA-05` `REQ-PERF-03` | `crates/muejam-kernel/src/history/**`<br>`crates/muejam-kernel/src/hash/**` |
| [x] `T-004` | `PASS` | Wk 2 | Dirty-track flat sorted interval index & criterion benchmark | T-002 | `REQ-TIM-02` `REQ-PERF-03` | `crates/muejam-kernel/src/index/**`<br>`crates/muejam-kernel/benches/**` |
| [x] `T-005` | `PASS` | Wk 3 | Ordered magnetic-sequence ripple with Gap items & delete base case | T-003 | `REQ-TIM-04` | `crates/muejam-kernel/src/ripple/**` |
| [x] `T-006` | `PASS` | Wk 3 | Speed-exact content-locked anchors (Eq. 3) & orphan policy | T-005 | `REQ-TIM-04` `REQ-TIM-07` | `crates/muejam-kernel/src/anchor.rs` |
| [x] `T-007` | `PASS` | Wk 3 | Proxy-invariant affine matrix (Eq. 2), tkhd/PAR bake & FitMode | T-002 | `REQ-TIM-05` | `crates/muejam-kernel/src/spatial/**` |
| [x] `T-008` | `PASS` | Wk 4 | Stage 1 deterministic Rust verifier (<10 ms) & 100k proptest + WASM cap | T-004, T-006, T-007 | `REQ-AGT-04` `REQ-TIM-03` | `crates/muejam-kernel/src/verifier.rs`<br>`crates/muejam-kernel/src/wasm.rs`<br>`crates/muejam-kernel/tests/**` |
| [x] `T-009` | `PASS` | Wk 5 | Lazy crates/muejam-text WASM (HarfRust + Swash/MSDF + RGBA bitmap emoji) | T-001 | `REQ-MED-05` | `crates/muejam-text/**` |
| [x] `T-010` | `PASS` | Wk 6 | Storage Worker OPFS WAL, LRU quota, IBlobStore & clip_id 409 rebase | T-008 | `REQ-DATA-01` `REQ-DATA-04` `REQ-DATA-05` `REQ-PERF-08` | `packages/storage/**` |

---

## Developer B — Media Worker, WebCodecs/WebGPU, AudioWorklet & ASR (`media-gpu`)

| Task | State | Window | Deliverable | Deps | SRS Reqs | Owned Paths |
| :--- | :-: | :-: | :--- | :--- | :--- | :--- |
| [x] `T-011` | `PASS` | Wk 1 | Startup browser capability probe & Section 7.2 fallback router | — | `REQ-INT-03` | `packages/media-engine/src/capabilities/**`<br>`packages/media-engine/tests/capabilities/**` |
| [x] `T-012` | `PASS` | Wk 2 | Mediabunny VFR demuxer + throttled short-GOP proxy & peak mipmap writer | T-011 | `REQ-TIM-07` `REQ-MED-06` `REQ-MED-07` `REQ-PERF-02` | `packages/media-engine/src/ingest/**`<br>`packages/media-engine/tests/ingest/**` |
| [x] `T-013` | `PASS` | Wk 3 | DPB-safe WebCodecs video decode & tiered GPUTexture cache | T-012 | `REQ-MED-03` `REQ-PERF-02` `REQ-PERF-05` | `packages/media-engine/src/decode/**`<br>`packages/media-engine/tests/decode/**` |
| [x] `T-014` | `PASS` | Wk 5 | WebGPU WGSL compositor (Eq. 2 affine, optional HDR toggle, JFA+1, device.lost) | T-013, T-007, T-009 | `REQ-MED-04` `REQ-MED-05` `REQ-MED-08` `REQ-PERF-01` | `packages/media-engine/src/gpu/**`<br>`packages/media-engine/tests/gpu/**` |
| [x] `T-015` | `PASS` | Wk 5 | Chunked 2-4s audio decode (AudioData.close) & Eq. 4 soft-knee ducking | T-012 | `REQ-MED-03` `REQ-MED-06` `REQ-PERF-05` | `packages/media-engine/src/audio/dsp/**`<br>`packages/media-engine/tests/audio/dsp/**` |
| [x] `T-016` | `PASS` | Wk 6 | Main-thread AudioContext + zero-alloc AudioWorklet stereo SAB ring & master clock | T-015 | `REQ-MED-01` `REQ-MED-02` | `packages/media-engine/src/audio/worklet/**`<br>`packages/media-engine/tests/audio/worklet/**` |
| [x] `T-017` | `PASS` | Wk 7 | Audio-master video PTS slaving (+-15 ms) & constant-speed pitch-preserving playback | T-014, T-016 | `REQ-MED-02` `REQ-TIM-07` `REQ-PERF-01` | `packages/media-engine/src/playback/**`<br>`packages/media-engine/tests/playback/**` |
| [ ] `T-018` | **READY** | Wk 8 | Hardware export (encodeQueueSize backpressure, 2-pass BS.1770-4, OPFS stream) | T-017, T-010 | `REQ-MED-06` `REQ-MED-07` `REQ-PERF-04` | `packages/media-engine/src/export/**`<br>`packages/media-engine/tests/export/**` |
| [ ] `T-019` | **READY** | Wk 9 | Isolated Parakeet TDT 0.6B WebGPU ASR Worker (<=2s teardown, <=1.5 GiB cache) | T-010, T-015 | `REQ-SEM-01` `REQ-PERF-07` | `packages/ai/src/asr/**`<br>`packages/ai/tests/asr/**` |

---

## Developer C — SDK, Code Mode Sandbox, Edge API, DB/Stripe & React UI (`app-edge`)

| Task | State | Window | Deliverable | Deps | SRS Reqs | Owned Paths |
| :--- | :-: | :-: | :--- | :--- | :--- | :--- |
| [x] `T-020` | `PASS` | Wk 1 | Unified @muejam/sdk SemVer types, Transaction builders & discover() manifest | — | `REQ-INT-02` `REQ-AGT-01` `REQ-PERF-06` | `packages/sdk/**` |
| [ ] `T-021` | **READY** | Wk 3 | ts-blank-space (~5 KB) + patched @jitl/quickjs-ng Sandbox Worker | T-020, T-008 | `REQ-AGT-02` `REQ-PERF-06` `REQ-SEC-05` | `packages/sandbox/src/runtime/**`<br>`packages/sandbox/tests/runtime/**` |
| [ ] `T-022` | WAIT | Wk 4 | Pure execute() + GenerateIntent spend firewall & 3 direct read helpers | T-021 | `REQ-AGT-01` `REQ-AGT-03` `REQ-SEC-05` | `packages/sandbox/src/firewall/**`<br>`packages/sandbox/tests/firewall/**` |
| [x] `T-023` | `PASS` | Wk 4 | Stateless AI provider adapters (ILLM, ITTS, IGenMedia) in packages/ai/src/providers | T-020 | `REQ-INT-04` | `packages/ai/src/providers/**`<br>`packages/ai/tests/providers/**` |
| [x] `T-024` | `PASS` | Wk 2 | Drizzle Postgres schema (tenant assets, subscriptions, wallets, recipes, BIGINT->int53) | T-020 | `REQ-DATA-03` | `packages/db/src/schema/**`<br>`packages/db/tests/schema/**` |
| [x] `T-025` | `PASS` | Wk 3 | Single-statement PL/pgSQL atomic wallet & webhook functions (READ COMMITTED + FOR UPDATE) | T-024 | `REQ-PUB-03` `REQ-SEC-07` `REQ-DATA-03` | `packages/db/src/ledger/**`<br>`packages/db/sql/**`<br>`packages/db/tests/ledger/**` |
| [x] `T-026` | `PASS` | Wk 5 | Hono edge middleware (default-deny auth, cookies, allowlist egress, OAuth PKCE & AES-GCM) | T-024 | `REQ-SEC-01` `REQ-SEC-02` `REQ-SEC-03` `REQ-SEC-06` `REQ-SEC-08` | `apps/edge-api/src/middleware/**`<br>`apps/edge-api/src/egress/**`<br>`apps/edge-api/src/auth/**`<br>`apps/edge-api/tests/security/**` |
| [ ] `T-027` | **READY** | Wk 6 | Direct R2 presigned uploads (CORP), LocalOnly->CloudBacked promotion & PNG/WebP logos | T-026, T-010 | `REQ-DATA-02` `REQ-SEC-03` | `apps/edge-api/src/routes/media.ts`<br>`apps/edge-api/src/routes/brand-kits.ts`<br>`apps/edge-api/tests/routes/**` |
| [x] `T-028` | `PASS` | Wk 7 | Hosted Stripe Checkout redirect & HMAC-SHA256 idempotent webhook settlement | T-025, T-026 | `REQ-SEC-06` `REQ-SEC-07` `REQ-PUB-03` | `apps/edge-api/src/routes/billing.ts`<br>`apps/edge-api/src/routes/billing/**`<br>`apps/edge-api/tests/routes/billing.test.ts`<br>`apps/edge-api/tests/routes/billing/**` |
| [x] `T-029` | `PASS` | Wk 7 | Dual-HTML Vite entrypoints (studio.html strict COOP/COEP vs app.html, hard nav, no-cache) | T-026 | `REQ-SEC-04` | `apps/web/vite.config.ts`<br>`apps/web/studio.html`<br>`apps/web/app.html`<br>`apps/web/tsconfig.node.json`<br>`apps/web/src/routes/**`<br>`apps/web/tests/routes/**`<br>`apps/edge-api/src/middleware/html-security-headers.ts`<br>`apps/edge-api/tests/security/html-security-headers.test.ts` |
| [ ] `T-030` | **READY** | Wk 8 | Thin React 19 OKLCH UI shell & Canvas Timeline reading SAB Atomics (0 re-renders/s) | T-029, T-017, T-008 | `REQ-INT-01` `REQ-MED-02` `REQ-PERF-01` | `packages/ui/**`<br>`apps/web/src/features/timeline/**`<br>`apps/web/src/features/viewport/**`<br>`apps/web/tests/features/**` |
| [ ] `T-031` | WAIT | Wk 10 | Transcript rough-cut UI, Public JSON Recipe (/r/:slug) & Brand Kit UI (Dev A/B assist) | T-030, T-019, T-027 | `REQ-SEM-02` `REQ-EXT-01` | `apps/web/src/features/transcript/**`<br>`apps/web/src/features/recipes/**`<br>`apps/web/tests/features/**` |
| [ ] `T-032` | WAIT | Wk 11-12 | Visual Timeline Diff drawer & full Playwright E2E/Security CI proof (Dev A/B assist) | T-031, T-022, T-023, T-018, T-028 | `REQ-AGT-03` `REQ-PERF-01` `REQ-PERF-04` `REQ-PERF-05` `REQ-PERF-08` `REQ-SEC-01` `REQ-SEC-04` | `apps/web/src/features/diff/**`<br>`tests/**` |
