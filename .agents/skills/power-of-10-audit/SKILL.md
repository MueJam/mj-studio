---
name: power-of-10-audit
description: >-
  Use before committing or opening a PR on Muejam Studio to audit changed Rust DOD
  or TypeScript SOLID/OOP files against the calibrated NASA JPL Power of 10 rules,
  hardware handle safety, and acyclic import boundaries.
---

# Calibrated Power of 10 & DOD/SOLID Audit

Run this targeted audit against `git diff --cached` (or your current branch diff against `main`).

## Automated Checks First

1. Run `bun run rust:check` (`cargo fmt --check` + `cargo clippy --workspace --all-targets -- -D warnings`).
2. Run `bun run check` (`biome check` + `tsc --noEmit`).
3. Run `node scripts/git-guard.mjs --staged` to check source LOC (`<= 400` warn, `> 450` block), binary caps, and secret hygiene.

## Manual Calibration Checklist (No Compliance Theater)

- **Tier 1 (`crates/*` & `packages/media-engine` hot paths):**
  - [ ] `#![forbid(unsafe_code)]` intact (no undocumented `unsafe`).
  - [ ] Zero direct/indirect recursion; every `while`/`loop`/solver has an explicit upper bound; `MAX_CLIPS`/`MAX_TRACKS` enforced at mutation/ingest.
  - [ ] Zero heap allocations inside `AudioWorkletProcessor.process()` and Rust `FramePlan` queries; zero per-frame `TypedArray`/buffer/texture allocations in Media Worker.
  - [ ] Every `VideoFrame` submits GPU work (`device.queue.submit()`) strictly before `frame.close()` in `try/finally`; every `AudioData` calls `audioData.close()` immediately after `copyTo()`.
  - [ ] Invariants encoded in types first (`Flicks`, `NonZeroU32`, enums); `debug_assert!` used strictly for numeric/range/ordering checks (zero trivial `debug_assert!(true)` filler).
  - [ ] Every Rust function `<= 60` executable lines; zero `.unwrap()`/`.expect()`/`panic!` outside `#[cfg(test)]`.
- **Tier 2 (`packages/sdk|sandbox|storage|ai|db|ui` & `apps/*`):**
  - [ ] Logic functions & hooks `<= 60` LOC; declarative JSX components `<= 150` LOC; files `<= 400` LOC (`450` block — extract cohesive helpers/adapters into small files instead of cutting important invariants/tests).
  - [ ] Cognitive complexity `<= 10`; all external trust boundaries validated via Zod.
  - [ ] SOLID boundaries respected (`apps/web` never imports `@muejam/db`; `packages/storage` never imports `packages/media-engine`; zero `currentTime` in React `useState`).
  - [ ] `packages/sdk` passes `erasableSyntaxOnly: true` for `ts-blank-space`.
  - [ ] Zero `*.test.*` or `*.spec.*` files inside `src/`; all tests live under dedicated `tests/` directories (`packages/*/tests/**`, `apps/*/tests/**`, `crates/*/tests/**`, or root `tests/**`).

## Verification
- Fix any violation before invoking `fresh-context-verifier` or opening the PR.
