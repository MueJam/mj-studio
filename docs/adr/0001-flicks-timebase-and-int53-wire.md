# ADR-0001: Universal Flicks Timebase (`705.6 MHz` `i64` / `int53` JS Wire)

- **Status:** Accepted (Frozen Baseline `MJS-SRS-001 v1.2.2`)
- **Date:** 2026-12-17
- **SRS Traceability:** `REQ-TIM-01`, `Eq. (1)`, `T-001`

## Context
Both audited baselines failed on timeline arithmetic: `youssef1892004/studio` used IEEE-754 floating-point seconds (`>100 s` voiceover `/1000` bug, drift across trims), while `OpenCut-classic v0.3` used `120 kHz` ticks (`2.7211` ticks per 44.1 kHz audio sample, `2.5` per 48 kHz sample, `1.3333` per 90 kHz MPEG-TS PTS). Meanwhile, Rust `i64` maps to `BigInt` across `wasm-bindgen`, breaking `JSON.stringify` and JS `number` math inside QuickJS.

## Decision
Adopt **Meta Flicks** ($\Phi = 705{,}600{,}000 = 2^9 \cdot 3^2 \cdot 5^5 \cdot 7^2\text{ ticks/s}$) as signed `i64` inside Rust (`crates/muejam-kernel`) and CBOR WAL, and enforce **branded JS `number` (`int53`, $\pm (2^{53}-1) = 147.75\text{ days}$)** across the `@muejam/sdk` / QuickJS boundary with Rust overflow guards.

## Alternatives Rejected
- **Float64 seconds:** Accumulates rounding drift across cuts, speed ramps, and NTSC rates.
- **`120 kHz` integer ticks (OpenCut):** Non-integer for 44.1/48/96/192 kHz audio and 90 kHz container PTS.
- **BigInt everywhere on JS boundary:** Breaks JSON serialization and TypeScript ergonomic arithmetic in Code Mode recipes.

## Consequences & Verification
- **Benefit:** Bit-exact integer frame/sample alignment across 24/25/30/60/120 fps, NTSC `24000/1001` rates, all audio rates, and 90 kHz PTS; `i64` spans 414.22 years.
- **Tradeoff / Mitigation:** UI timecode formatting (`HH:MM:SS:FF`) must be formatted explicitly → encapsulated inside `crates/muejam-kernel/src/time.rs`.
- **Verification Gate (`T-001`):** `cargo test -p muejam-kernel time` unit + `proptest` exact integer divisibility & `int53` bounds checks.
