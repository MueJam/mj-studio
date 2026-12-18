# ADR-0003: Immutable Snapshots (`O(1)` Undo) + Dirty-Track Flat Sorted Interval Index

- **Status:** Accepted (Frozen Baseline `MJS-SRS-001 v1.2.2`)
- **Date:** 2026-12-17
- **SRS Traceability:** `REQ-TIM-02`, `REQ-TIM-03`, `REQ-TIM-04`, `REQ-PERF-03`, `T-003..T-006`

## Context
A persistent Red-Black Merkle Tree is **history-dependent** (tree rotations and node color bits depend on insertion/deletion order), breaking canonical undo hash equality $H(\text{apply}(\text{apply}(S, \Delta), \Delta^{-1})) = H(S)$. Rebuilding all tracks' indexes and hashing on every pointer-move during live drags also wastes frame budget.

## Decision
Separate undo, spatial/time indexing, and canonical hashing in `crates/muejam-kernel`:
1. **Undo/Redo:** Immutable structurally-shared track snapshots in a 200-step ring restoring prior snapshot pointers in **$O(1)$**.
2. **Indexing:** Contiguous prefix-max flat sorted arrays rebuilt **strictly on modified ("dirty") tracks** (`< 0.2 ms` @ `N = 10,000`, queried in $O(\log N + k)$ with zero allocations).
3. **Canonical Hashing & Ripple:** History-independent `BLAKE3(canonical_cbor(S))` sorted by `(track_id, t_start, clip_uuid)` deferred strictly to commit (`pointerup`); ordered magnetic-sequence ripple with speed-exact content anchors `Eq. (3)`.

## Alternatives Rejected
- **Persistent Red-Black Merkle Tree:** Non-deterministic rotations violate structural undo hash invariants and hurt cache locality.
- **Set-difference track ripple:** Fails on overlapping extends and move vs. trim ambiguity.

## Consequences & Verification
- **Tradeoff / Mitigation:** Dirty track rebuild on commit → `< 0.2 ms` @ `N = 10,000`; live pointer-drags mutate transient draft state without hashing.
- **Verification Gate (`T-003..T-008`):** 100k `proptest` edit sequences (deletes, head trims, speed anchors, `409` `clip_id` rebases) preserving identical canonical `BLAKE3` hashes + Criterion `<= 0.05 ms` query gate.
