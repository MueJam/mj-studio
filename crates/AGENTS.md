# Rust DOD Core Rules (`crates/`)

Applies strictly to `crates/muejam-kernel` (`<= 250 KB` gz) and `crates/muejam-text` (`<= 500 KB` gz).

## Tier 1 Power of 10 + Data-Oriented Design
1. **Safety & Control Flow:** Keep `#![forbid(unsafe_code)]` and `#![cfg_attr(not(test), deny(clippy::panic))]`. Zero direct or indirect recursion; use flat iteration and exhaustive `match`. Any future SIMD exception requires a standalone `docs/adr/0009-*.md` ADR.
2. **DOD Layout:** Store clips, intervals, and glyphs in contiguous `Vec` slices / Structure of Arrays (SoA) addressed by typed index handles or `Uuid`s. Ban `Rc<RefCell<...>>` and pointer-chasing trees (no Red-Black Merkle trees).
3. **Bounded Loops & Hot Allocation:** Enforce `MAX_CLIPS` / `MAX_TRACKS` at mutation/ingest boundaries. Every `while`, `loop`, or iterative solver must have an explicit max-iteration cap. `FramePlan` queries must perform zero heap allocations.
4. **Short Functions & Types-First Invariants:** Hard cap `<= 60` executable lines per function (`clippy.toml`); split cohesive helpers into dedicated submodules (`<= 400` LOC soft cap, `450` block) instead of truncating important logic. Encode invariants in types (`Flicks(i64)`, `NonZeroU32`, discriminated enums) first; use `debug_assert!` strictly for numeric, range, or ordering invariants the compiler cannot prove (never `debug_assert!(true)` theater).
5. **Zero Unchecked Errors:** `unwrap_used` and `expect_used` are denied in library code (permitted inside `#[cfg(test)]` via `clippy.toml`). Mark domain functions `#[must_use]`.
6. **Mandatory Tests:** Every mathematical invariant (Flicks `i64`/`int53`, affine matrix `Eq. 2`, magnetic-sequence ripple + speed-exact anchors `Eq. 3`, canonical BLAKE3 undo) requires `#[cfg(test)]` invariants plus dedicated `crates/<crate>/tests/*.rs` (`proptest`) suites before PR.
7. **Zero Warnings:** `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, and `cargo test --workspace` must pass clean.
