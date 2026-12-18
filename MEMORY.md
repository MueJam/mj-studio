# Muejam Studio — Institutional Memory (`MEMORY.md`)

> Curated durable engineering facts ONLY. **Hard cap: `< 200` lines.** Never paste raw transcripts or build logs here; move durable architecture changes to `docs/adr/` and rolling shift handoffs to `docs/PROGRESS.md`.

## Frozen Baselines
- **Engineering SRS:** `docs/specs/SRS.md` (`MJS-SRS-001 v1.2.2`, Approved Baseline Freeze, 2026-12-17).
- **Commercial & GTM:** `docs/specs/GTM_AND_ECONOMICS.md` (`MJS-GTM-001 v1.0.1`, Investor-Ready Freeze, 2026-12-17).
- **Delivery Split:** Strictly `P0` (Weeks 1–12 / M1–M3, launches M4) → `P1` (Weeks 13–20 / M4–M5, ships M6) → `P2` (Weeks 21+, ships M8+). Never scaffold or implement `P1`/`P2` (`apps/render-worker`, Stage 2 Critic, `L1` Reframe, Plugins, YouTube loop) during `P0`.

## Verified Local Environment (Windows Workstation)
- **OS / Shell:** Windows 11 / PowerShell (`pwsh`) + Git Bash (for `.githooks/*` with LF endings and `+x`).
- **Installed Runtimes:** `git 2.56.0`, `node v24.16.0`, `bun 1.3.3`, `cargo 1.88.0`, `rustc 1.88.0`, `wasm-pack 0.13.1`.
- **Not Globally Installed:** `proto`, `biome`, `wrangler` (Biome/TS/Vitest/Turbo run via local `bun install` devDependencies).
- **Hooks Runtime Rule:** All `.agents/hooks/*.mjs` and `scripts/*.mjs` scripts run on zero-dependency `node` (`v24+`) and resolve `REPO_ROOT` via `import.meta.dirname` so they work identically from `.agents/`, repo root, and Linux CI.

## Forensic Gotchas (Never Re-Introduce)
1. **Hardware Decoder DPB Deadlock:** NVDEC/VideoToolbox/MediaCodec expose only ~8–16 surfaces. Caching open `VideoFrame` objects stalls `VideoDecoder`. Always `importExternalTexture` → `device.queue.submit()` **strictly before** `frame.close()` in `try/finally`, and `audioData.close()` right after `copyTo()`.
2. **Web Audio Worker Restriction:** `AudioContext` and `AudioWorklet` cannot be constructed inside Dedicated Web Workers. Instantiate on Main Thread and stream one pre-ducked stereo PCM ring + atomic sample clock via SAB from Media Worker.
3. **OPFS Lock Preservation:** Never run WebGPU ASR inside the Storage Worker; terminating the ASR worker to reclaim GPU memory would drop active `SyncAccessHandle` locks. Keep Storage (Worker 6) and ASR (Worker 7) strictly separate.
4. **Neon HTTP vs. `PL/pgSQL` Isolation:** Neon's stateless HTTP driver does not support multi-round-trip interactive SQL transactions, and PostgreSQL rejects `SET TRANSACTION ISOLATION LEVEL SERIALIZABLE` inside `PL/pgSQL`. Use single-statement `PL/pgSQL` functions running `READ COMMITTED` + `SELECT ... FOR UPDATE` + `UNIQUE(provider, provider_tx_id)` + `CHECK (available >= 0)`.
5. **SPA `pushState` COOP Trap:** Navigating client-side from `/auth` (`same-origin-allow-popups`) to `/studio` leaves `crossOriginIsolated === false` and disables `SharedArrayBuffer`. Enforce dual static HTML fallbacks (`studio.html` vs. `app.html`), `Cache-Control: private, no-cache`, and hard navigation (`window.location.assign`).
6. **Untrusted Brand Kit SVGs:** Never allow user-uploaded SVGs or attempt SVG rasterization inside Cloudflare Workers. Validate magic bytes for `PNG`/`WebP` only and serve via R2 with `CORP: cross-origin`.
7. **Rust `clippy` + `proptest` Tension:** Global `clippy::panic = "deny"` breaks `assert!`/`proptest!` in tests. Use `#![cfg_attr(not(test), deny(clippy::panic))]` plus `allow-unwrap-in-tests = true` and `allow-expect-in-tests = true` in `clippy.toml`.
8. **`navigator.deviceMemory` W3C Clamp & Mobile Fallback:** Chromium clamps `navigator.deviceMemory` at `8` GiB max and Safari/Firefox return `undefined`; `512 MiB` texture caps must key on `deviceMemoryGiB === null || >= 8` + WebGPU limits, and mobile detection must fall back from `userAgentData?.mobile` to `navigator.userAgent` regex.
9. **Dedicated `tests/` Directory & Helper-Split Rule:** Keep zero `*.test.*` inside `src/`; place all TS tests under `<pkg>/tests/<module>/*.test.ts` (included in every `tsconfig.json` `"include": ["src", "tests"]`). When important source or test logic nears the `400/450` LOC cap, split cohesive helpers/adapters into small files rather than trimming invariants. Windows `.githooks/*` require `git update-index --chmod=+x`; `git-guard.mjs` exempts `bun.lock`/`Cargo.lock`/`docs/*.html` from the 500 KiB cap while blocking inline `src/*.test.*`.
10. **Mediabunny Ingest & Proxy Invariants (`T-012`):** Pass `{ metadataOnly: true }` to `EncodedPacketSink.packets()` and track GOP/keyframe indices in decode order before sorting presentation entries + backfilling durations; use `Mp4OutputFormat({ fastStart: false })` + `StreamTarget(writable, { chunked: true, chunkSize: 2 MiB })` (calling `output.cancel()` + `encoder.close()` before `proxyStream.abort()`); extract waveform peaks via `copyTo(scratch, { planeIndex, format: "f32-planar" })` with cross-chunk carry into 32-byte aligned `MJPK` (`u64 totalSamples` @ offset 24).
11. **DPB-Safe WebCodecs Decode & Texture Cache (`T-013`):** Keep `VideoDecoder.output(frame)` and `uploadVideoFrameToTexture()` 100% synchronous (`importExternalTexture` expires per task/microtask) inside `try/catch` (never throw out of `output(frame)`) with `try/finally { markFrameClosed(); }` around upload so errors never double-close `frame`. Always run `evictToFit()` before allocating, `getAndPin()` short-circuits before upload, `decoder.configure()` after `reset()`, async drain before `+16` B-frame lookahead/`flush()`, and `getKeyPacket(ts + 1e-6, { verifyKeyPackets: true })`.
12. **Chunked Audio Decode & Eq. (4) Ducking (`T-015`):** Lock `AudioSampleHandle` strictly to seconds (never mix raw WebCodecs `AudioData` µs); close every handle in `try/finally` + `await iterator.return?.()` on early exits; fold multi-channel planes one-by-one (`format: "f32-planar"`, BS.775 5.1 center/surround `-3 dB`) with per-window resampler state, `(-1, 0)` contiguous seam check (`prevEndSec`), and symmetric `AUDIO_DECODE_MARGIN_SEC = 0.05`. Keep ducking envelope warm via `advanceEnvelopeOnly()` when `!hasMusic`, sanitize `NaN`/`Infinity`, check buffer bounds, and update `expectedNextFrame` only after decode + ducking succeed.

## Pruning Protocol
- When adding a new durable fact, delete or consolidate any obsolete bullet so this file stays strictly under 200 lines.
- Any architectural decision altering `SRS v1.2.2` must be recorded in `docs/adr/0009-*.md+` first.
