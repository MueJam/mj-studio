# ADR-0012: Pro NLE Keyframes, Multi-Pass WGSL Effects & `JFA+1` Masks

- **Status:** Proposed (Post-Core Waves A–C)
- **Date:** 2026-12-24
- **SRS Traceability:** `REQ-MED-04`, `REQ-MED-05`, `REQ-TIM-01`

## Context
To reach CapCut / Adobe-class parity modeled after `C:\FM\opencut-classic` (`docs/keyframes.md`, `docs/effects-renderer.md`, `src/masks/`), Muejam Studio needs typed animation channels, multi-pass GPU effects, interactive feathered masks, retime ramps, and audio FX beyond the core `P0`/`T-039` baseline.

## Decision
1. Store optional `animations.channels` (`Number` / `Color` / `Discrete` keyframes with linear/ease/bezier interpolation) evaluated at exact Flicks local time inside preview & export renderers.
2. Register GPU effects in a declarative `EffectDefinition` registry executing precompiled WGSL shaders (`u_step <= 4` + multi-iteration pass pairs for large Gaussian blur sigma).
3. Render rect/ellipse/star/bezier shape masks through `T-014`'s exact `rgba16uint` `JFA+1` feathering pipeline with canvas overlay handles (zero inline DOM styles).
4. Sequence delivery: **Wave A** (keyframes, speed ramps, audio fades/FX, nested clips) → **Wave B** (GPU FX, color wheels + `.cube` LUTs, masks, transitions) → **Wave C** (stickers/titles, voiceover mic capture, stock/SFX browser, beat sync).

## Alternatives Rejected
- **DOM/CSS filter overlays:** Diverges between preview and `T-018` WebCodecs hardware export and risks CSP violations.
- **Single-pass large-sigma blur (`step > 6`):** Produces visible banding artifacts (`opencut-classic/docs/effects-renderer.md`).

## Consequences & Verification
- **Benefit:** Bit-consistent preview/export quality without compromising `T-029` nonce CSP or `0` React re-renders/s.
- **Tradeoff / Mitigation:** Gated behind core completion (`T-039`/`T-040`/`T-031`/`T-032`) so MVP remains unblocked.
- **Verification Gate:** Unit/shader parity tests + real Chromium preview/export visual parity checks per wave.
