# Changelog

All notable changes to Muejam Studio are documented in this file following [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Conventional Commits](https://www.conventionalcommits.org/).

## [Unreleased]

### Added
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
