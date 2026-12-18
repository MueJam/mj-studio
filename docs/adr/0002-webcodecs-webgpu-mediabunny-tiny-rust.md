# ADR-0002: WebCodecs + WebGPU + Mediabunny + Tiny Rust Compute Kernel

- **Status:** Accepted (Frozen Baseline `MJS-SRS-001 v1.2.2`)
- **Date:** 2026-12-17
- **SRS Traceability:** `REQ-INT-03`, `REQ-MED-01`, `REQ-MED-08`, `T-008`, `T-011..T-018`

## Context
`youssef1892004/studio` accumulated 7 conflicting renderers and 123.42 MB across 4 duplicate `ffmpeg-core.wasm` copies (single-threaded CPU software decode). `OpenCut v2` uses `gpui` (`blade-graphics`, zero `wgpu`), forcing a 3-UI maintenance tax and colliding with WebGPU HAL/cloud render parity while still compiling C LGPL FFmpeg across 6 OS targets.

## Decision
Build a **web-first Media Worker** pairing **Mediabunny** (zero-dependency TypeScript container demux/mux), browser-native **WebCodecs** hardware decode/encode, **WebGPU** (`WGSL`) compositing, and a tiny pure-compute Rust/WASM kernel (`crates/muejam-kernel <= 250 KB` gz), paired with an optional **Rust `wgpu` + NVENC/FFmpeg** cloud render service in `P1`.

## Alternatives Rejected
- **`ffmpeg.wasm`:** Measured at `1.83 ops/s` metadata parse vs. Mediabunny `862 ops/s` (471×) and `12.0 fps` 320×180 WebM downscale vs. `804 fps` (67×), while bloating bundles.
- **3-UI Rust/GPUI rewrite:** High desktop C/HAL tax without solving browser CapCut creator adoption.
- **Remotion / Headless Chromium React Cloud Render:** Slow startup and poor scrub/real-time parity.

## Consequences & Verification
- **Tradeoff / Mitigation:** Browser `VideoEncoder` H.264/AAC variance across Firefox/Safari edge configs → handled deterministically by the `§7.2` startup probe (`isConfigSupported()` → WebM VP9/Opus fallback or `P1` Cloud Render).
- **Verification Gate (`T-011..T-018`):** Mediabunny VFR/seek harness (`<= 45 ms` random seek on short-GOP proxy) and 30s 1080p30 export benchmark (`<= 5.0 s`).
