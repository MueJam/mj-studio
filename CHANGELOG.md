# Changelog

All notable changes to Muejam Studio are documented in this file following [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Conventional Commits](https://www.conventionalcommits.org/).

## [Unreleased]

### Added
- **`T-013` (`REQ-MED-03`, `REQ-PERF-02`, `REQ-PERF-05`) DPB-Safe WebCodecs Video Decode & Tiered `GPUTexture` Cache** in `@muejam/media-engine`:
  - Frozen ports & byte helper [`types.ts`](packages/media-engine/src/decode/types.ts) (`TextureCacheKey` including SDR/HDR `format`, `computeTextureByteSize()`, `ITextureCachePort`, `IGpuFrameUploaderPort`, `ITextureLease`, `IDpbHandleAuditor`).
  - Implemented `WeakSet`-idempotent lifecycle & VRAM auditor [`dpb-auditor.ts`](packages/media-engine/src/decode/dpb-auditor.ts) and pin-safe `128 / 256 / 512 MiB` LRU pool [`texture-cache.ts`](packages/media-engine/src/decode/texture-cache.ts) (pre-allocation `evictToFit()`, redundant-texture destroy on `pinCount > 0`, idempotent `release()`, `invalidateAll()` on `device.lost`).
  - Implemented 100% synchronous WGSL fullscreen blit uploader [`gpu-uploader.ts`](packages/media-engine/src/decode/gpu-uploader.ts) guaranteeing `importExternalTexture` → `encode` → `device.queue.submit()` strictly before `frame.close()` in `try/finally`.
  - Implemented $O(\log N)$ cursor seek session [`video-decoder-session.ts`](packages/media-engine/src/decode/video-decoder-session.ts) and adapters [`decoder-adapters.ts`](packages/media-engine/src/decode/decoder-adapters.ts) (`getKeyPacket(ts + 1e-6, { verifyKeyPackets: true })`, async drain before `+16` B-frame lookahead / `flush()`, `configure()` after `reset()`, error-safe `output(frame)` with cache short-circuit & zero double-close) wired via [`decode/index.ts`](packages/media-engine/src/decode/index.ts).
  - Verified by 5 suites (29 tests) under [`packages/media-engine/tests/decode/`](packages/media-engine/tests/decode/seek-benchmark-audit.test.ts), including the 1,000-seek randomized proxy audit across `128 / 256 / 512 MiB` tiers (`0` leaks, `0` ordering violations, `<= 45 ms` algorithmic scrub gate).
- **`T-012` (`REQ-TIM-07`, `REQ-MED-06`, `REQ-MED-07`, `REQ-PERF-02`) Mediabunny VFR Demuxer, Short-GOP Proxy & Peak Mipmap Writer** in `@muejam/media-engine`:
  - Pinned `mediabunny@1.66.7` (clearing 7-day `bunfig.toml` release quarantine) and decoupled storage behind [`IIngestBlobStore`](packages/media-engine/src/ingest/types.ts) (`hasProxy`, `openProxyStream`, `writePeaks`) with random-access `ProxyStreamChunk`.
  - Implemented $O(\log N)$ VFR PTS index and metadata-only Mediabunny demuxer in [`pts-index.ts`](packages/media-engine/src/ingest/pts-index.ts) and [`demuxer.ts`](packages/media-engine/src/ingest/demuxer.ts) (async track getters, `{ metadataOnly: true }`, decode-order GOPs before presentation backfill, signed pre-roll exclusion, 30 fps WebM `1 ms`-jitter filter, PAR + `tkhd` normalization, audio-only/silent/1-frame support).
  - Implemented streaming orientation-agnostic short-GOP 720p H.264 proxy writer in [`proxy-transcoder.ts`](packages/media-engine/src/ingest/proxy-transcoder.ts) and [`proxy-mediabunny-backend.ts`](packages/media-engine/src/ingest/proxy-mediabunny-backend.ts) (`Mp4OutputFormat({ fastStart: false })` + 2 MiB `StreamTarget`, `encodeQueueSize <= 6` abort-safe backpressure, `VideoFrame.close()` in `try/finally`, GOP yields, `output.cancel()` + `encoder.close()` before `proxyStream.abort()`).
  - Implemented streaming `f32-planar` chunked waveform peak mipmaps in [`peak-mipmap.ts`](packages/media-engine/src/ingest/peak-mipmap.ts) (`AudioData.close()` in `try/finally`, cross-chunk carry, 32-byte aligned `MJPK` v1 format with `u64 totalSamples`, unaligned `DataView` decode) and wired [`ingestMediaAsset`](packages/media-engine/src/ingest/index.ts), verified by 50 Vitest tests under [`packages/media-engine/tests/ingest/`](packages/media-engine/tests/ingest/pts-index.test.ts).
- **`T-011` (`REQ-INT-03`) Startup Capability Probe & §7.2 Fallback Router** in `@muejam/media-engine`:
  - Implemented dependency-inverted port [`ICapabilityEnvironment`](packages/media-engine/src/capabilities/types.ts) and main-thread adapter [`createBrowserCapabilityEnvironment`](packages/media-engine/src/capabilities/browser-env.ts) with Safari/Firefox `userAgent` mobile fallback.
  - Added bounded async probes (`probeWebGpu`, `probeMediaGlobals`, `probeCodecs`, `probeAudioIsolation`, `probeStorage`) and leak-free `withTimeout` cleanup in [`probes.ts`](packages/media-engine/src/capabilities/probes.ts) (covering `AudioDecoder`/`AudioEncoder`, `VideoDecoder`/`VideoEncoder` `avc: { format: "avc" }`, `OffscreenCanvas`, `VideoFrame`, async OPFS `SecurityError`, and nullable/finite storage estimates).
  - Implemented deterministic §7.2 router [`routeCapabilities`](packages/media-engine/src/capabilities/fallback-router.ts) selecting `128 / 256 / 512 MiB` texture caps (handling Chromium's 8 GiB `deviceMemory` clamp and Firefox/Safari `null`), `canRunStudio` + `blockingReasons[]`, AAC-decoupled `local-720p-h264` proxy ingest, and `detectAndRouteCapabilities()` entry point.
  - Added 20 Vitest unit & integration tests under [`packages/media-engine/tests/capabilities/`](packages/media-engine/tests/capabilities/probes.test.ts).

### Changed
- **Dedicated `tests/` Directory Convention:** Enforced strict separation between source (`src/`) and test suites (`packages/*/tests/**`, `apps/*/tests/**`, `crates/*/tests/**`, root `tests/e2e/**`) across `AGENTS.md`, package/app/crate rules, `docs/NAMING_RULES.md`, `docs/GUIDEBOOK.md`, `.agents/skills/`, all 10 workspace `tsconfig.json` files (`"include": ["src", "tests"]`), `biome.json`, `scripts/git-guard.mjs`, and `.agents/state/features.json`.

### Fixed
- Exempted `bun.lock`, `Cargo.lock`, and `docs/**/*.html` from the 500 KiB blob blocker in [`scripts/git-guard.mjs`](scripts/git-guard.mjs) and initialized Git on `main` (`f0b823a`) with executable `.githooks/*` bits on Windows.

## [0.1.0] - 2026-12-18

### Added
- Baseline specification freeze (`MJS-SRS-001 v1.2.2`, `MJS-GTM-001 v1.0.1`), ADRs `0001..0008`, 32-task `P0` ledger, 10-package Turborepo/Bun + 2-crate Rust workspace scaffold, and zero-dependency `.githooks/` + Antigravity hooks.
