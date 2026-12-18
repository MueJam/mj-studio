# ADR-0006: Separate Lazy `crates/muejam-text` (`<= 500 KB`) + Pre-Encode RGBA Parity

- **Status:** Accepted (Frozen Baseline `MJS-SRS-001 v1.2.2`)
- **Date:** 2026-12-17
- **SRS Traceability:** `REQ-MED-05`, `REQ-MED-08`, `T-009`

## Context
Using OS Canvas 2D text (`CoreText` vs. `DirectWrite` vs. `FreeType`) causes cross-OS hinting, kerning, and emoji drift, breaking deterministic browser-vs-cloud visual parity. Meanwhile, bundling HarfRust + Swash + MSDF + color emoji inside `crates/muejam-kernel` would blow past its `<= 250 KB` gz cold-open budget, and measuring `SSIM >= 0.995` on post-lossy-codec MP4s fails due to legitimate H.264/HEVC encoder variance (VideoToolbox vs. NVENC vs. x264).

## Decision
Isolate caption shaping and rasterization into a **separate lazy-loaded WASM module (`crates/muejam-text <= 500 KB` gz)** bundling **HarfRust + Swash/MSDF + bundled fonts + a static RGBA bitmap emoji atlas in `P0`** (`COLRv1` vector emoji in `P1`; `unicode-bidi` ahead of HarfRust for Phase 2 mixed English/Arabic RTL), and define the `P1` cloud parity gate (`SSIM >= 0.995`) strictly on **pre-encode RGBA composite frames** (matched GPU backend).

## Alternatives Rejected
- **OS Canvas 2D `fillText()`:** Non-deterministic across macOS/Windows/Linux.
- **Monolithic `muejam-kernel` + Post-MP4 SSIM:** Bloats initial editor load and creates false CI parity failures.

## Consequences & Verification
- **Tradeoff / Mitigation:** Lazy text WASM and font binaries fetched on first caption use → cached per-family in OPFS and hosted cleanly on versioned R2 (zero committed `> 500 KiB` blobs).
- **Verification Gate (`T-009`):** Cross-OS deterministic glyph/MSDF checksum tests + `wasm-pack` gzip size gate (`<= 500 KB`).
