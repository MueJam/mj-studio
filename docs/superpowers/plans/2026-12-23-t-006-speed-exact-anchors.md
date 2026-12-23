# T-006 Speed-Exact Content-Locked Anchors (Eq. 3) & Orphan Policy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement speed-exact content-locked anchor evaluation (`Eq. 3`), rounding-safe split handoff, iterative multi-hop reconciliation, and `Detach` / `CascadeDelete` orphan policy handling in `crates/muejam-kernel`, composed atomically with `T-005` magnetic ripple and `T-003` reversible transactions for both `Main` and non-`Main` edits.

**Architecture:** Split `muejam_kernel::anchor` into a clean Rust 2018 module root (`src/anchor.rs`) backed by two focused submodules: `src/anchor/eval.rs` (pure Eq. 3 math, inverse `source_pts` calculation, and slow-speed/rounding-safe `SplitRecord` handoff) and `src/anchor/resolve.rs` (zero-recursion `MAX_ANCHOR_DEPTH`-bounded fixed-point reconciliation over flat `Vec<Option<TrackItem>>` slots with post-reconciliation anchor DAG validation). High-level `plan_*` / `compile_*_op` / `apply_*` entrypoints in `src/anchor.rs` compose `T-005::plan_ripple_edit` and non-`Main` parent updates/deletes onto `plan_anchor_reconciliation`, emitting a single `KernelOp::ReplaceTrackItems` / `ReplaceTracksBatch` for `O(1)` undo and canonical `BLAKE3` hash equality while preserving `Arc::ptr_eq` on untouched tracks.

**Tech Stack:** Rust 1.88 (`muejam-kernel`, `#![forbid(unsafe_code)]`, zero new production dependencies, `wasm32-unknown-unknown` compatible), `proptest` (`dev-dependency`), `cargo clippy --all-targets -- -D warnings`.

**Spec:**
- [docs/specs/SRS.md](../../specs/SRS.md) (`MJS-SRS-001 v1.2.2`, `§3.2 Eq. (3)`, `REQ-TIM-04`, `REQ-TIM-07`)
- [docs/adr/0003-immutable-snapshots-and-dirty-track-index.md](../../adr/0003-immutable-snapshots-and-dirty-track-index.md)
- `.agents/state/features.json` (`T-006`)

## Global Constraints

- **Exact Flicks & Units:** All Rust timestamps and durations are `i64` Flicks (`FLICKS_PER_SECOND = 705_600_000`); variable names carry unit suffixes (`start_flicks`, `source_pts_flicks`, `source_in_flicks`, `source_out_flicks`).
- **Eq. (3) Formula (`SRS §3.2`, `REQ-TIM-04`, `REQ-TIM-07`):** For constant clip speed $v_k \in [0.0625, 64.0]$ (`MIN_SPEED_MULTIPLIER..=MAX_SPEED_MULTIPLIER`), $\text{anchor}(o) = (c_k, s_{\text{pts}}) \implies t_o = t_k^{\text{start}} + (s_{\text{pts}} - t_k^{\text{in}}) / v_k$; when $s_{\text{pts}} \notin [t_k^{\text{in}}, t_k^{\text{out}}]$ or parent $c_k$ is deleted/replaced with a `Gap`, apply `OrphanAnchorPolicy::Detach` (default: remove anchor, preserve current timeline time) or `OrphanAnchorPolicy::CascadeDelete`.
- **Verified `T-002` Non-`Main` Overlap Invariant:** Confirmed in `crates/muejam-kernel/src/store/validate.rs` (`validate_track_items` / `canonicalize_track_items`) and `MEMORY.md` #17: non-`Main` tracks (`Overlay`, `Audio`, `Caption`) explicitly permit overlapping clips and canonicalize strictly by `(start_flicks, item_id)`; contiguity applies only to `TrackKind::Main`.
- **Float & Error Hygiene:** Never compare raw `f64` values with `==` (avoids `clippy::float_cmp`); detect exact `1.0x` speed via `speed.as_f64().to_bits() == SpeedMultiplier::ONE.as_f64().to_bits()`. Map `NonNegativeFlicks::try_new`'s `TimeError` explicitly to `AnchorError::Store(StoreError::TimeOverflow)` (since `AnchorError` implements `From<StoreError>` and `From<RippleError>`).
- **Zero New Dependencies & WASM Cap:** `crates/muejam-kernel` adds zero new production dependencies (`blake3` pure-Rust only) and must compile cleanly for `wasm32-unknown-unknown` (`cargo clippy -p muejam-kernel --target wasm32-unknown-unknown --lib -- -D warnings`; downstream `T-008` cap `<= 250 KB` gz).
- **Power of 10 (`crates/AGENTS.md`):** `#![forbid(unsafe_code)]`, `#![cfg_attr(not(test), deny(clippy::panic))]`, zero recursion, every iterative solver bounded explicitly (max `MAX_ANCHOR_DEPTH = 4` hops), `<= 60` executable lines per function, `<= 400` LOC soft cap (`450` block) per file, zero `unwrap`/`expect` in library code or non-`#[test]` test helpers, `#[must_use]` on pure/domain queries.
- **Test Placement (`AGENTS.md` §4):** Zero `*.test.*` inside `src/`; all `T-006` tests live in `crates/muejam-kernel/tests/anchor_{unit,guards,proptest}.rs` with shared fallible builders in `crates/muejam-kernel/tests/common/mod.rs` and must run under `cargo test -p muejam-kernel anchor`.
- **Structural Sharing & Atomicity (`T-002`/`T-003`/`T-004`):** Untouched tracks must keep `Arc::ptr_eq` and unchanged `track_rev`; every anchored edit must commit in one `snapshot_rev` increment and invert cleanly through `TimelineHistory` with identical canonical `BLAKE3` `DocHash`.
- **Owned Paths & Verification Gate:** Primary source lives at `crates/muejam-kernel/src/anchor.rs` (with cohesive helpers in `crates/muejam-kernel/src/anchor/{eval,resolve}.rs` to stay well under `400` LOC); `T-006` cannot flip `FAIL -> PASS` without isolated `fresh-context-verifier` evidence.

## Review Focus

1. **Slow-speed `source_out` boundary overshoot (`v_k = 0.0625`, small `d_k`):** `round(d_k * v_k) / v_k` can exceed `d_k` by up to `0.5 / v_k` flicks when `s_pts == t_k^out`; clamping in-range offset to `[0, d_k]` guarantees `t_o ∈ [t_k^start, t_k^end]` without violating `i64` bounds. *(Pinned in Task 1: `anchor_eval_slow_speed_boundary_clamp_and_overflow_guards`.)*
2. **Slow-speed `SplitItem` left-edge teleportation & non-additive rounding drift (`v < 0.5`):** When `round(left_dur * v) == 0`, `right_source_in == left.source_in`, so naive `s_pts >= right_src_in` teleports an overlay anchored at `left.start` onto `right`; conversely, `round(d_total * v)` can exceed `round(d_left * v) + round(d_right * v)` by 1 flick (e.g., `dur = 2, v = 0.4`, split `1 + 1`), spuriously orphaning a valid `s_pts == orig_out` overlay. Passing `pre_split_parent` and `dependent_start_flicks` into `resolve_split_handoff` eliminates both bugs. *(Pinned in Task 2: `anchor_reconcile_split_handoff_slow_speed_no_teleport_or_false_orphan` and Task 3: `anchor_ripple_split_handoff_boundary_and_history_undo_hash`.)*
3. **Non-time-based parent clips (`Image` / `Vector` / `Caption` / `VisualGenerator`):** `T-002` allows anchoring overlays/captions to `Image` or Code Mode `Generator` placeholders where `source_in_flicks() == None` and `speed() == None`; treating them as `t_in = 0, v = 1.0, t_out = duration` prevents spurious failures on valid store states. *(Pinned in Task 1: `anchor_eval_non_time_based_parent_clips`.)*
4. **Multi-hop chains (`depth = 2..=4`) in reverse track order (`Overlay` before `Main`) + structural DAG violations (out-of-range `SelfAnchor`/cycles, `Main` clip anchors, zero-drift cycles, depth-5):** A single-pass solver misses transitive moves/deletes, and running fixpoint before structural validation would let orphan handling silently mask illegal `Main`-clip anchors or out-of-range `SelfAnchor`/cycles, while zero-drift cycles (`A -> B -> A` already `InSync` on pass 0) bypass fixpoint altogether. Running `validate_anchor_dag(&state, true)` before split handoff/fixpoint and `validate_anchor_dag(&state, false)` in `finalize_plan` closes every gap. *(Pinned in Task 2: `anchor_reconcile_multihop_reverse_track_order_detach_and_cascade` and Task 3: `anchor_update_cycle_depth_and_snap_back_guards`.)*
5. **Locked dependent overlay track atomicity & post-primary action baseline:** Moving, trimming, splitting, or deleting a parent when an anchored dependent resides on a locked track must fail atomically with `AnchorError::Store(StoreError::TrackLocked)` (leaving `Main` unmodified), while edits that leave locked-track clips unchanged preserve `Arc::ptr_eq`; and `initial_clips` must snapshot post-`primary_updates` state so intentional primary deletions/edits are never misreported as reconciliation side effects. *(Pinned in Task 2: `anchor_reconcile_locked_dependent_track_atomicity` and `anchor_reconcile_action_baseline_excludes_primary_edits`.)*

---

## File Structure

| File | Action | Responsibility | Target LOC |
| :--- | :--- | :--- | :---: |
| `crates/muejam-kernel/src/anchor.rs` | Create | Module root: `AnchorError`, `SourceTimeRange`, `OrphanReason`, `AnchorEval`, `AnchorResolutionAction`, `AnchorReconciliationPlan`, `AnchoredRipplePlan`, symmetric high-level `plan_*` / `compile_*_op` / `apply_*` entrypoints for `Main` ripple, non-`Main` clip delete/update, and full-snapshot reconciliation. | `~290` |
| `crates/muejam-kernel/src/anchor/eval.rs` | Create | Pure Eq. (3) math: `parent_source_range`, `evaluate_anchor_start`, `source_pts_from_timeline_start`, `build_content_anchor`, `SplitHandoff` & rounding-safe `resolve_split_handoff`. | `~185` |
| `crates/muejam-kernel/src/anchor/resolve.rs` | Create | Iterative `MAX_ANCHOR_DEPTH`-bounded topological reconciliation engine (`plan_anchor_reconciliation`), post-primary `initial_clips` baseline, duplicate-ID guard, immediate `clip_locations` removal on `CascadeDelete`, locked-track guard, post-reconciliation anchor DAG validation, canonical non-`Main` sorting, `Arc::ptr_eq` preservation. | `~280` |
| `crates/muejam-kernel/src/lib.rs` | Modify | Expose `pub mod anchor;` and re-export all public `anchor::*` types and functions. | `+16` |
| `crates/muejam-kernel/tests/common/mod.rs` | Create | Shared fallible fixture builders (`nz`, `sec`, `dur_sec`, `cid`, `tid`, `video_clip`, `image_clip`, `audio_clip`, `caption_clip`, `base_snapshot`) used across all three `anchor_*` integration suites (zero `.unwrap()`/`.expect()`). | `~140` |
| `crates/muejam-kernel/tests/anchor_unit.rs` | Create | Unit tests for Eq. (3) evaluation, slow-speed split handoff, non-time-based parents, moves/ripples/head-trims/tail-trims/slips/splits, `Detach` vs `CascadeDelete`, symmetric non-`Main` `plan`/`apply` delete/update, and snap-back semantics. | `~260` |
| `crates/muejam-kernel/tests/anchor_guards.rs` | Create | Guard & integration tests: multi-hop depth 1..4 in reverse track order, post-primary action baseline, locked dependent tracks, zero-drift cycle & depth-5 rejection, `ReplaceClipWithGap`, `Arc::ptr_eq` preservation, `i64` overflow, `T-003` `TimelineHistory` BLAKE3 undo equality, `T-004` `TimelineIntervalIndex` parity. | `~270` |
| `crates/muejam-kernel/tests/anchor_proptest.rs` | Create | `proptest` suites mixing dyadic + non-dyadic + repeating-fraction speeds for Eq. (3) round-trips (exact `0` flicks at `1.0` & `>= 1.001`, `<= 1` flick for `1.0 < speed < 1.001`, `<= ceil(0.5 / speed)` for `< 1.0`) and randomized multi-op anchored edit sequences preserving 0-flick anchor sync and canonical `BLAKE3` undo equality. | `~250` |

---

### Task 1: Pure Eq. (3) Anchor Evaluator, Inverse PTS & Rounding-Safe Split Handoff

**Files:**
- Create: `crates/muejam-kernel/src/anchor.rs`
- Create: `crates/muejam-kernel/src/anchor/eval.rs`
- Modify: `crates/muejam-kernel/src/lib.rs:1-50`
- Create: `crates/muejam-kernel/tests/common/mod.rs`
- Test: `crates/muejam-kernel/tests/anchor_unit.rs`

**Interfaces:**
- Consumes:
  - `crate::model::{Clip, ClipId, ContentAnchor, OrphanAnchorPolicy, SpeedMultiplier, StoreError, TrackId, TrackItem}`
  - `crate::ripple::{RippleError, SplitRecord}`
  - `crate::time::{DurationFlicks, NonNegativeFlicks}`
- Produces:
  - `pub enum AnchorError { TimelinePointOutsideParent, Ripple(RippleError), Store(StoreError) }` (with `Display`, `Error`, `From<StoreError>`, `From<RippleError>`)
  - `pub struct SourceTimeRange { pub source_in_flicks: NonNegativeFlicks, pub source_out_flicks: NonNegativeFlicks, pub speed: SpeedMultiplier }`
  - `pub enum OrphanReason { ParentDeleted, OutOfSourceRange { source_pts_flicks: NonNegativeFlicks, source_in_flicks: NonNegativeFlicks, source_out_flicks: NonNegativeFlicks } }`
  - `pub enum AnchorEval { InSync { start_flicks: NonNegativeFlicks }, Orphaned { reason: OrphanReason } }`
  - `pub fn parent_source_range(parent: &Clip) -> Result<SourceTimeRange, AnchorError>`
  - `pub fn evaluate_anchor_start(parent: &Clip, source_pts_flicks: NonNegativeFlicks) -> Result<AnchorEval, AnchorError>`
  - `pub fn source_pts_from_timeline_start(parent: &Clip, timeline_start_flicks: NonNegativeFlicks) -> Result<NonNegativeFlicks, AnchorError>`
  - `pub fn build_content_anchor(parent: &Clip, timeline_start_flicks: NonNegativeFlicks) -> Result<ContentAnchor, AnchorError>`
  - `pub(crate) struct SplitHandoff { pub new_parent_clip_id: ClipId, pub new_source_pts_flicks: NonNegativeFlicks }`
  - `pub(crate) fn resolve_split_handoff(pre_split_parent: &Clip, left: &Clip, right: &Clip, split_record: &SplitRecord, source_pts_flicks: NonNegativeFlicks, dependent_start_flicks: NonNegativeFlicks) -> Result<Option<SplitHandoff>, AnchorError>`

- [ ] **Step 1: Create shared fallible test fixtures and write failing unit tests for Eq. (3) evaluation, speed rounding, slow-speed split handoff, non-time-based parents, and inverse PTS**

Create `crates/muejam-kernel/tests/common/mod.rs` starting with `#![allow(dead_code)]` (since Cargo compiles each `tests/*.rs` integration file as a separate crate, avoiding `-D warnings` `dead_code` errors on helpers used by a subset of suites) and fallible builders (`nz`, `sec`, `dur_sec`, `cid`, `tid`, `video_clip`, `image_clip`, `audio_clip`, `caption_clip`, `base_snapshot`; zero `.unwrap()`/`.expect()`).

Create `crates/muejam-kernel/tests/anchor_unit.rs` (`mod common;`) with the following tests:

```rust
#[test]
fn anchor_eval_eq3_exact_speeds_and_boundaries() {
    // Parent at start=10s, dur=10s, source_in=4s, speed=2.0 -> source_out=24s.
    // s_pts=4s  -> InSync(10s)
    // s_pts=10s -> InSync(13s)  // 10 + (10 - 4) / 2
    // s_pts=24s -> InSync(20s)  // 10 + (24 - 4) / 2
    // s_pts=3s  -> Orphaned(OutOfSourceRange { source_pts: 3s, in: 4s, out: 24s })
    // s_pts=25s -> Orphaned(OutOfSourceRange { source_pts: 25s, in: 4s, out: 24s })
    // Also assert exact 1.0x integer path, 0.5x half-speed (dur=6s, src_in=2s -> src_out=5s),
    // and 1.5x non-dyadic speed (dur=4s, src_in=1s -> src_out=7s, s_pts=4s -> start+2s).
}

#[test]
fn anchor_eval_slow_speed_boundary_clamp_and_overflow_guards() {
    // Review Focus #1: d_k=10 flicks, v_k=0.0625 -> source_span=round(0.625)=1, source_out=src_in+1.
    // Raw (1 / 0.0625) = 16 > d_k = 10; assert evaluate_anchor_start clamps offset to d_k so
    // start_flicks == parent.end_flicks() (never exceeds parent end).
    // Also test d_k=1 flick, v_k=0.0625 -> source_out == source_in, s_pts == source_in -> start_flicks == parent.start_flicks().
    // Overflow guard: parent dur = i64::MAX / 4, speed = 64.0 -> Err(AnchorError::Store(StoreError::TimeOverflow)).
}

#[test]
fn anchor_eval_non_time_based_parent_clips() {
    // Review Focus #3: Image clip (start=5s, dur=4s) and VisualGenerator clip (start=2s, dur=3s).
    // Assert parent_source_range yields source_in=0, source_out=dur, speed=1.0.
    // s_pts=0s -> InSync(5s), s_pts=2s -> InSync(7s), s_pts=4s -> InSync(9s), s_pts=5s -> Orphaned(OutOfSourceRange).
}

#[test]
fn anchor_source_pts_inverse_and_builder() {
    // Parent at start=10s, dur=6s, source_in=3s, speed=2.0 -> end=16s, source_out=15s.
    // timeline_start=12.5s -> source_pts=8s; build_content_anchor produces ContentAnchor(parent_id, 8s);
    // evaluate_anchor_start(parent, 8s) == InSync(12.5s).
    // timeline_start < 10s or > 16s -> Err(AnchorError::TimelinePointOutsideParent).
}
```

*(Keep zero inline `#[cfg(test)]` blocks inside `src/` to stay 100% consistent with `AGENTS.md §4` and `T-001..T-007`; `resolve_split_handoff` stays `pub(crate)` and both slow-speed split edge cases are pinned in Task 2 and Task 3 under `tests/anchor_guards.rs`.)*

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p muejam-kernel anchor`
Expected: FAIL to compile because `muejam_kernel::anchor` does not exist yet.

- [ ] **Step 3: Implement `crates/muejam-kernel/src/anchor.rs` (core types), `crates/muejam-kernel/src/anchor/eval.rs`, and wire `src/lib.rs`**

In `crates/muejam-kernel/src/anchor/eval.rs`:
- Define `const TWO_POW_63_F64: f64 = 9_223_372_036_854_775_808.0;` and helper `const fn is_unit_speed(speed: SpeedMultiplier) -> bool { speed.as_f64().to_bits() == SpeedMultiplier::ONE.as_f64().to_bits() }` (immune to `clippy::float_cmp`).
- Map every `NonNegativeFlicks::try_new(...)` error with `.map_err(|_| AnchorError::Store(StoreError::TimeOverflow))`.
- Implement `parent_source_range(parent: &Clip) -> Result<SourceTimeRange, AnchorError>`:
  - Extract `(source_in, speed)` from `(parent.source_in_flicks(), parent.speed())`, defaulting to `(NonNegativeFlicks::ZERO, SpeedMultiplier::ONE)` for non-time-based clips (`Image`/`Vector`/`Caption`/`Generator`).
  - Compute `source_span`: if `is_unit_speed(speed)`, use `parent.duration_flicks().as_i64()`; else `rounded = (d_k as f64 * speed.as_f64()).round()`, reject `!(0.0..TWO_POW_63_F64).contains(&rounded)` with `StoreError::TimeOverflow`, cast to `i64`.
  - Checked `source_in + source_span` into `NonNegativeFlicks`.
- Implement `evaluate_anchor_start(parent: &Clip, source_pts_flicks: NonNegativeFlicks) -> Result<AnchorEval, AnchorError>`:
  - If `source_pts_flicks < range.source_in_flicks || source_pts_flicks > range.source_out_flicks`, return `Ok(AnchorEval::Orphaned { reason: OrphanReason::OutOfSourceRange { .. } })`.
  - Compute `delta_src = source_pts_flicks.as_i64() - range.source_in_flicks.as_i64()`.
  - If `is_unit_speed(range.speed)`, `offset = delta_src`; else `rounded = (delta_src as f64 / range.speed.as_f64()).round()`, verify `(0.0..TWO_POW_63_F64).contains(&rounded)`, and clamp `rounded as i64` to `0..=parent.duration_flicks().as_i64()`.
  - Checked `parent.start_flicks() + offset` into `NonNegativeFlicks` and return `Ok(AnchorEval::InSync { start_flicks })`.
- Implement `source_pts_from_timeline_start(parent: &Clip, timeline_start_flicks: NonNegativeFlicks) -> Result<NonNegativeFlicks, AnchorError>` and `build_content_anchor(parent: &Clip, timeline_start_flicks: NonNegativeFlicks) -> Result<ContentAnchor, AnchorError>`:
  - Reject `timeline_start_flicks < parent.start_flicks() || timeline_start_flicks > parent.end_flicks()` with `AnchorError::TimelinePointOutsideParent`.
  - Compute `delta_tl = timeline_start_flicks.as_i64() - parent.start_flicks().as_i64()`, scale by `range.speed` (exact `delta_tl` when `is_unit_speed(range.speed)`, else checked `round(delta_tl * speed)`), add `range.source_in_flicks`, clamp to `[range.source_in_flicks, range.source_out_flicks]`.
- Implement `resolve_split_handoff(pre_split_parent: &Clip, left: &Clip, right: &Clip, split_record: &SplitRecord, source_pts_flicks: NonNegativeFlicks, dependent_start_flicks: NonNegativeFlicks) -> Result<Option<SplitHandoff>, AnchorError>`:
  - Time-based (`split_record.right_source_in_flicks == Some(right_src_in)`):
    - Compute `orig_range = parent_source_range(pre_split_parent)?`, `left_range = parent_source_range(left)?`, `right_range = parent_source_range(right)?`.
    - **Non-additive rounding drift guard:** If `source_pts_flicks > right_range.source_out_flicks && source_pts_flicks <= orig_range.source_out_flicks`, hand off to `right` clamping `new_source_pts_flicks = right_range.source_out_flicks`.
    - **Normal right-half handoff with slow-speed left-edge guard:** Else if `source_pts_flicks >= right_src_in && source_pts_flicks <= right_range.source_out_flicks`:
      - If `right_src_in == left_range.source_in_flicks`: hand off ONLY if `dependent_start_flicks >= right.start_flicks()` (prevents teleporting a `left.start` overlay forward when `round(left_dur * v) == 0`).
      - Else (`right_src_in > left_range.source_in_flicks`): hand off to `right` with `new_source_pts_flicks = source_pts_flicks`.
    - Else return `Ok(None)` (stays on `left` if in `left_range`, or falls through to orphan policy if already stale).
  - Non-time-based (`right_source_in_flicks == None`):
    - Let `left_dur = left.duration_flicks().as_i64()`, `right_dur = right.duration_flicks().as_i64()`, `total_dur = left_dur.checked_add(right_dur).ok_or(StoreError::TimeOverflow)?`.
    - If `source_pts_flicks.as_i64() >= left_dur && source_pts_flicks.as_i64() <= total_dur`, compute `shifted = NonNegativeFlicks::try_new(source_pts_flicks.as_i64() - left_dur).map_err(|_| AnchorError::Store(StoreError::TimeOverflow))?` and return `Ok(Some(SplitHandoff { new_parent_clip_id: split_record.right_clip_id.clone(), new_source_pts_flicks: shifted }))`; else `Ok(None)`.

In `crates/muejam-kernel/src/anchor.rs`:
- Declare `mod eval;`, define `AnchorError`, `SourceTimeRange`, `OrphanReason`, `AnchorEval`, and re-export the 4 public functions from `eval`.

In `crates/muejam-kernel/src/lib.rs`:
- Add `pub mod anchor;` and re-export the public symbols.

- [ ] **Step 4: Run tests and clippy to verify Task 1 passes**

Run: `cargo test -p muejam-kernel anchor && cargo clippy -p muejam-kernel --all-targets -- -D warnings`
Expected: PASS (4 tests passing in `anchor_unit`, 0 clippy warnings).

- [ ] **Step 5: Commit**

```bash
git add crates/muejam-kernel/src/anchor.rs crates/muejam-kernel/src/anchor/eval.rs crates/muejam-kernel/src/lib.rs crates/muejam-kernel/tests/common/mod.rs crates/muejam-kernel/tests/anchor_unit.rs
git commit -m "feat(kernel): implement Eq. 3 speed-exact anchor evaluator and rounding-safe split handoff"
```

---

### Task 2: Iterative Topological Anchor Reconciliation & Orphan Policy Engine

**Files:**
- Create: `crates/muejam-kernel/src/anchor/resolve.rs`
- Modify: `crates/muejam-kernel/src/anchor.rs`
- Modify: `crates/muejam-kernel/src/lib.rs`
- Test: `crates/muejam-kernel/tests/anchor_guards.rs`

**Interfaces:**
- Consumes:
  - Task 1 (`AnchorError`, `OrphanReason`, `AnchorEval`, `evaluate_anchor_start`, `resolve_split_handoff`)
  - `crate::history::KernelOp`
  - `crate::model::{Clip, ClipId, ContentAnchor, MAX_ANCHOR_DEPTH, OrphanAnchorPolicy, StoreError, TrackId, TrackItem, TrackKind}`
  - `crate::ripple::SplitRecord`
  - `crate::store::TimelineSnapshot`
- Produces:
  - `pub enum AnchorResolutionAction { Synced { track_id, clip_id, old_start_flicks, new_start_flicks }, ReanchoredOnSplit { track_id, clip_id, old_parent_clip_id, new_parent_clip_id, new_source_pts_flicks, new_start_flicks }, Detached { track_id, clip_id, preserved_start_flicks, reason }, CascadeDeleted { track_id, clip_id, reason } }`
  - `pub struct AnchorReconciliationPlan` with `#[must_use]` accessors (`track_updates() -> &[(TrackId, Arc<[TrackItem]>)]`, `actions() -> &[AnchorResolutionAction]`, `is_changed() -> bool`, `to_kernel_op() -> Option<KernelOp>`) and `pub fn apply(&self, snapshot: &TimelineSnapshot) -> Result<TimelineSnapshot, AnchorError>`
  - `pub fn plan_anchor_reconciliation(before: &TimelineSnapshot, primary_updates: &[(TrackId, Arc<[TrackItem]>)], split_record: Option<&SplitRecord>, policy: OrphanAnchorPolicy) -> Result<AnchorReconciliationPlan, AnchorError>`

- [ ] **Step 1: Write failing guard tests for multi-hop reconciliation, post-primary action baseline, reverse track order, locked dependent tracks, duplicate-ID guard, and `Arc::ptr_eq` preservation**

Create `crates/muejam-kernel/tests/anchor_guards.rs` (`mod common;`) with the following tests:

```rust
#[test]
fn anchor_reconcile_multihop_reverse_track_order_detach_and_cascade() {
    // Review Focus #4: Build tracks in REVERSE order:
    // Track 0: Caption (c3 -> c2), Track 1: Overlay (c2 -> c1), Track 2: Main (c1).
    // 1. Move c1 by +5s via primary_updates -> both c2 and c3 shift +5s atomically in one rev.
    // 2. Delete c1 with OrphanAnchorPolicy::Detach -> c2 detaches preserving its pre-edit start,
    //    c3 REMAINS anchored to c2 at c3's timeline start (NOT detached, NOT deleted).
    // 3. Delete c1 with OrphanAnchorPolicy::CascadeDelete -> BOTH c2 and c3 are deleted;
    //    plan.actions() reports CascadeDeleted for c2 and c3; committed snapshot passes validation.
    // 4. Repeat depth-4 chain (d4 -> d3 -> d2 -> d1 -> m0) in worst-case reverse track order
    //    verifying full 4-hop convergence under move and CascadeDelete.
}

#[test]
fn anchor_reconcile_action_baseline_excludes_primary_edits() {
    // Review Focus #5: Overlay has anchored clip o1 (anchored to c1 on Main).
    // 1. Primary update intentionally removes o1 from Overlay -> plan.actions() MUST BE EMPTY
    //    (o1 is NOT misreported as CascadeDeleted).
    // 2. Primary update moves Main c1 AND directly updates an unanchored sibling o2 ->
    //    plan.actions() reports ONLY o1's reconciliation shift (old_start == post-primary start).
}

#[test]
fn anchor_reconcile_locked_dependent_track_atomicity() {
    // Review Focus #5: Main (c1, c2), locked Overlay track with o1 anchored to c1.
    // 1. Move c1 -> plan_anchor_reconciliation fails with Err(AnchorError::Store(StoreError::TrackLocked)).
    // 2. Delete c1 with Detach OR CascadeDelete -> fails with Err(AnchorError::Store(StoreError::TrackLocked)).
    // 3. Delete c2 (no anchor on locked track affected; o1 still evaluates to same start) ->
    //    succeeds and locked Overlay track keeps Arc::ptr_eq and unchanged track_rev.
}

#[test]
fn anchor_reconcile_untouched_tracks_preserve_arc_and_canonical_sort() {
    // Main (c1, c2), Overlay1 (o_fixed at 5s, o_anchored at 1s -> c1), Overlay2 (unrelated u1 at 3s).
    // Move c1 from 0s to 8s -> o_anchored moves from 1s to 9s (crossing and overlapping/passing o_fixed at 5s).
    // Assert Overlay1 items are canonically sorted [o_fixed(5s), o_anchored(9s)],
    // and Overlay2 retains exact Arc::ptr_eq and unchanged track_rev.
}

#[test]
fn anchor_reconcile_split_handoff_slow_speed_no_teleport_or_false_orphan() {
    // Review Focus #2: Directly exercise plan_anchor_reconciliation with SplitRecord:
    // 1. Slow speed v=0.0625, left_dur=5 flicks (round(5 * 0.0625) == 0 -> right_src_in == left.source_in):
    //    overlay at left.start (s_pts == left.source_in) stays on left (zero teleportation).
    // 2. Non-additive split: dur=2 flicks, v=0.4 (orig_out=1), split 1+1 (left_out=0, right_in=0, right_out=0):
    //    overlay at s_pts=1 hands off to right with clamped s_pts=0 under BOTH Detach and CascadeDelete.
}

#[test]
fn anchor_reconcile_overflow_duplicate_id_and_primary_validation_guards() {
    // 1. Duplicate TrackId in primary_updates -> Err(AnchorError::Store(StoreError::DuplicateBatchTrackId)).
    // 2. Unknown TrackId -> Err(AnchorError::Store(StoreError::TrackNotFound)).
    // 3. Locked primary TrackId -> Err(AnchorError::Store(StoreError::TrackLocked)).
    // 4. Primary update introduces duplicate item ID across tracks -> Err(AnchorError::Store(StoreError::DuplicateItemId)).
    // 5. Primary update places an anchor on a Main clip (even with deleted/out-of-range parent) ->
    //    Err(AnchorError::Store(StoreError::AnchorNotAllowedOnMainTrack)) before fixpoint runs.
    // 6. Parent shifts so child_start + child_duration > i64::MAX -> Err(AnchorError::Store(StoreError::TimeOverflow)).
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p muejam-kernel anchor_reconcile`
Expected: FAIL to compile because `plan_anchor_reconciliation` and `AnchorReconciliationPlan` do not exist yet.

- [ ] **Step 3: Implement `crates/muejam-kernel/src/anchor/resolve.rs` and wire exports in `src/anchor.rs` & `src/lib.rs`**

Algorithm in `crates/muejam-kernel/src/anchor/resolve.rs` (every helper `<= 60` executable lines):
1. `build_working_state(before, primary_updates)`:
   - Validate no duplicate `TrackId` in `primary_updates` (`StoreError::DuplicateBatchTrackId`), and every `TrackId` exists (`StoreError::TrackNotFound`) and is unlocked (`StoreError::TrackLocked`) in `before`.
   - Build `Vec<WorkingTrack>` (`track_id`, `kind`, `locked`, `items: Vec<Option<TrackItem>>`) using `primary_updates` where present and `before` otherwise.
   - Populate `seen_item_ids: HashSet<ClipId>` and `clip_locations: HashMap<ClipId, (usize, usize)>` across ALL working tracks, immediately returning `Err(AnchorError::Store(StoreError::DuplicateItemId))` on any cross-track or intra-track duplicate ID (never silently overwriting).
   - Snapshot `initial_clips: HashMap<ClipId, InitialClipState>` from this **post-`primary_updates`** working state (strictly before split handoff and fixpoint) so `actions()` reports ONLY reconciliation side effects.
2. `validate_anchor_dag(&state, allow_dangling: bool)` (called twice: **pre-fixpoint** with `allow_dangling = true` immediately after `build_working_state`, and **post-fixpoint** with `allow_dangling = false` inside `finalize_plan`):
   - Iterate deterministically over every surviving anchored clip in `state.tracks` and walk `<= MAX_ANCHOR_DEPTH` parent hops in `state.clip_locations` (zero recursion, fixed `[&str; MAX_ANCHOR_DEPTH + 1]` stack array matching `store::validate::validate_anchor_chain`):
     - Always reject `TrackKind::Main` anchor (`AnchorNotAllowedOnMainTrack`), self-anchor (`SelfAnchor`), any cycle (including zero-drift cycles and out-of-range cycles), and chain depth `> MAX_ANCHOR_DEPTH` (`AnchorCycleOrDepthExceeded { max_depth: MAX_ANCHOR_DEPTH }`).
     - When a hop's parent is missing from `clip_locations`: if `allow_dangling` is `true`, stop walking that chain cleanly so `run_bounded_fixpoint` applies `OrphanAnchorPolicy`; if `allow_dangling` is `false`, return `Err(AnchorError::Store(StoreError::DanglingAnchorTarget))`.
3. `apply_split_handoff_pass(before, &mut state, split_record)`:
   - If `split_record` is `Some(sr)`, locate `pre_split_parent` in `before.find_item(&sr.original_clip_id)` (as `Clip`) and both `left` (`sr.original_clip_id`) and `right` (`sr.right_clip_id`) in `state.clip_locations`.
   - Scan deterministically over all `(track_idx, slot_idx)` with `anchor.parent_clip_id() == &sr.original_clip_id`:
     - Call `resolve_split_handoff(pre_split_parent, left, right, sr, anchor.source_pts_flicks(), clip.start_flicks())?`.
     - When `Some(handoff)` is returned, verify `!tracks[track_idx].locked`, replace the clip's anchor with `Some(ContentAnchor::new(handoff.new_parent_clip_id, handoff.new_source_pts_flicks))`, and record `reanchored: HashMap<ClipId, ReanchorMeta>`.
4. `run_bounded_fixpoint(&mut state, policy)`:
   - Run strictly bounded `for _pass in 0..=MAX_ANCHOR_DEPTH` (`5` iterations max, zero recursion):
     - Scan all live anchored clips in deterministic `(track_idx, slot_idx)` order.
     - If parent missing in `clip_locations` -> `apply_orphan_policy(..., OrphanReason::ParentDeleted, policy)`.
     - Else call `evaluate_anchor_start(parent, anchor.source_pts_flicks())?`:
       - `AnchorEval::Orphaned { reason }` -> `apply_orphan_policy(..., reason, policy)`.
       - `AnchorEval::InSync { start_flicks }` -> if `start_flicks != clip.start_flicks()`, verify `!locked`, replace clip with `clip.with_timing(start_flicks, clip.duration_flicks())?`, set `pass_changed = true`.
     - Inside `apply_orphan_policy`: verify `!locked`; for `Detach` replace clip with `clip.with_anchor(None)` (preserving current `start_flicks`) and record `orphan_detached`; for `CascadeDelete` set `tracks[track_idx].items[slot_idx] = None`, **immediately remove `clip_id` from `state.clip_locations`**, and record `orphan_deleted`.
     - If `!pass_changed`, `break`.
   - If all `MAX_ANCHOR_DEPTH + 1` passes still had `pass_changed == true`, return `Err(AnchorError::Store(StoreError::AnchorCycleOrDepthExceeded { max_depth: MAX_ANCHOR_DEPTH }))`.
5. `finalize_plan(before, state)`:
   - Run `validate_anchor_dag(&state, false)?`.
   - For each track `t`, compact surviving `Some(item)` into `Vec<TrackItem>`, sort non-`Main` tracks by `(start_flicks, item_id)`, and include `(track_id, Arc::from(compacted))` in `track_updates` ONLY if `compacted.as_slice() != before.tracks()[t].items()`.
   - Emit at most one deterministic `AnchorResolutionAction` per affected clip in `(track_idx, slot_idx)` order comparing against post-`primary_updates` `initial_clips` (`CascadeDeleted`, `Detached`, `ReanchoredOnSplit`, or `Synced`).
6. Implement `AnchorReconciliationPlan::to_kernel_op(&self) -> Option<KernelOp>` (`0` -> `None`, `1` -> `ReplaceTrackItems`, `>= 2` -> `ReplaceTracksBatch`) and `AnchorReconciliationPlan::apply(&self, snapshot)` (delegating to `replace_track_items_arc` for 1 update and `replace_tracks_batch` for `>= 2`).

- [ ] **Step 4: Run tests and clippy to verify Task 2 passes**

Run: `cargo test -p muejam-kernel anchor && cargo clippy -p muejam-kernel --all-targets -- -D warnings`
Expected: PASS (all `anchor_unit` + `anchor_guards` tests pass, 0 clippy warnings).

- [ ] **Step 5: Commit**

```bash
git add crates/muejam-kernel/src/anchor.rs crates/muejam-kernel/src/anchor/resolve.rs crates/muejam-kernel/src/lib.rs crates/muejam-kernel/tests/anchor_guards.rs
git commit -m "feat(kernel): add bounded topological anchor reconciliation and orphan policies"
```

---

### Task 3: Symmetric High-Level Anchored Edit Entrypoints & `T-005`/`T-003`/`T-004` Composition

**Files:**
- Modify: `crates/muejam-kernel/src/anchor.rs`
- Modify: `crates/muejam-kernel/src/lib.rs`
- Test: `crates/muejam-kernel/tests/anchor_unit.rs`
- Test: `crates/muejam-kernel/tests/anchor_guards.rs`

**Interfaces:**
- Consumes:
  - Task 1 & Task 2 (`AnchorError`, `AnchorReconciliationPlan`, `plan_anchor_reconciliation`)
  - `crate::ripple::{RippleEdit, RipplePlan, plan_ripple_edit}`
  - `crate::history::KernelOp`
  - `crate::model::{Clip, ClipId, OrphanAnchorPolicy, StoreError, TrackId, TrackItem, TrackKind}`
  - `crate::store::TimelineSnapshot`
- Produces:
  - `pub struct AnchoredRipplePlan` with `#[must_use]` accessors (`ripple(&self) -> &RipplePlan`, `reconciliation(&self) -> &AnchorReconciliationPlan`, `is_changed(&self) -> bool`, `to_kernel_op(&self) -> Option<KernelOp>`)
  - `Main` ripple trio:
    - `pub fn plan_anchored_ripple_edit(snapshot: &TimelineSnapshot, edit: &RippleEdit, policy: OrphanAnchorPolicy) -> Result<AnchoredRipplePlan, AnchorError>`
    - `pub fn compile_anchored_ripple_op(snapshot: &TimelineSnapshot, edit: &RippleEdit, policy: OrphanAnchorPolicy) -> Result<Option<KernelOp>, AnchorError>`
    - `pub fn apply_anchored_ripple_edit(snapshot: &TimelineSnapshot, edit: &RippleEdit, policy: OrphanAnchorPolicy) -> Result<(TimelineSnapshot, AnchoredRipplePlan), AnchorError>`
  - Clip delete trio (symmetric `plan`/`compile`/`apply`, works on `Main` & non-`Main`):
    - `pub fn plan_anchored_clip_delete(snapshot: &TimelineSnapshot, track_id: &TrackId, clip_id: &ClipId, policy: OrphanAnchorPolicy) -> Result<AnchorReconciliationPlan, AnchorError>`
    - `pub fn compile_anchored_clip_delete_op(snapshot: &TimelineSnapshot, track_id: &TrackId, clip_id: &ClipId, policy: OrphanAnchorPolicy) -> Result<Option<KernelOp>, AnchorError>`
    - `pub fn apply_anchored_clip_delete(snapshot: &TimelineSnapshot, track_id: &TrackId, clip_id: &ClipId, policy: OrphanAnchorPolicy) -> Result<(TimelineSnapshot, AnchorReconciliationPlan), AnchorError>`
  - Clip update trio (symmetric `plan`/`compile`/`apply`, documents & enforces Eq. (3) snap-back):
    - `pub fn plan_anchored_clip_update(snapshot: &TimelineSnapshot, track_id: &TrackId, updated_clip: Clip, policy: OrphanAnchorPolicy) -> Result<AnchorReconciliationPlan, AnchorError>`
    - `pub fn compile_anchored_clip_update_op(snapshot: &TimelineSnapshot, track_id: &TrackId, updated_clip: Clip, policy: OrphanAnchorPolicy) -> Result<Option<KernelOp>, AnchorError>`
    - `pub fn apply_anchored_clip_update(snapshot: &TimelineSnapshot, track_id: &TrackId, updated_clip: Clip, policy: OrphanAnchorPolicy) -> Result<(TimelineSnapshot, AnchorReconciliationPlan), AnchorError>`
  - Full-snapshot reconciliation pair:
    - `pub fn plan_reconcile_anchors(snapshot: &TimelineSnapshot, policy: OrphanAnchorPolicy) -> Result<AnchorReconciliationPlan, AnchorError>`
    - `pub fn reconcile_anchors(snapshot: &TimelineSnapshot, policy: OrphanAnchorPolicy) -> Result<(TimelineSnapshot, AnchorReconciliationPlan), AnchorError>`

- [ ] **Step 1: Write failing unit & integration tests covering all high-level entrypoints, slow-speed splits, snap-back semantics, zero-drift cycles/depth-5, and `T-003`/`T-004` seams**

Extend `crates/muejam-kernel/tests/anchor_unit.rs` with:
```rust
#[test]
fn anchor_ripple_move_insert_and_delete_preserve_exact_sync() {
    // Main [c1(0..4s, src_in=0, 1x), c2(4..10s, src_in=2s, 2x)], Overlay o2 anchored to (c2, s_pts=8s) -> t_o = 7s.
    // 1. Insert 3s clip at index 0 -> c2 shifts to 7..13s, o2 shifts to exact 10s.
    // 2. Move c2 to index 0 -> c2 at 0..6s, o2 shifts to exact 3s.
    // 3. Delete c1 (upstream) -> c2 shifts left by c1's duration, o2 tracks 0-flick exact.
}

#[test]
fn anchor_ripple_head_trim_tail_trim_and_slip_under_speed() {
    // Main [c1(0..10s, src_in=4s, speed=2x, src_out=24s)], o1 anchored to (c1, s_pts=10s) -> t_o = 3s.
    // 1. Left-edge head trim (+2s timeline, new_source_in=8s, new_duration=8s) -> t_o = 1s.
    // 2. Pure slip (new_source_in=6s, new_duration=8s) -> t_o = 2s.
    // 3. Head trim past s_pts (new_source_in=12s, new_duration=4s):
    //    - Detach: o1 anchor becomes None, start_flicks stays at pre-edit 2s.
    //    - CascadeDelete: o1 removed from Overlay track.
    // 4. Tail trim past s_pts (source_in=6s, new_duration=1s -> src_out=8s < 10s):
    //    - Detach preserves pre-edit start_flicks; CascadeDelete removes o1.
}

#[test]
fn anchor_non_main_parent_plan_compile_apply_and_reconcile() {
    // Audio track voiceover v1 (2..10s, src_in=0, 1.5x -> src_out=12s), Caption cap1 anchored to (v1, s_pts=6s) -> t_o = 6s.
    // 1. compile_anchored_clip_update_op + TimelineHistory::commit moving v1 to 5s & speed 2.0x -> cap1 at 8s;
    //    inverse_ops restores exact BLAKE3 DocHash.
    // 2. compile_anchored_clip_delete_op on v1 (Detach vs CascadeDelete) + TimelineHistory::commit -> exact undo hash.
    // 3. apply_anchored_clip_delete on Main clip delegates cleanly to ripple delete + orphan policy.
    // 4. reconcile_anchors fixes a manually placed stale-start anchored clip to exact Eq. (3) start.
}

#[test]
fn anchor_update_anchored_clip_start_snaps_back_to_eq3() {
    // Updating an anchored clip's start_flicks from 3s to 9s while keeping anchor == Some(...)
    // snaps start_flicks back to Eq. (3) (3s) -> plan.is_changed() == false (documented snap-back behavior).
    // Updating the same clip with anchor == None moves it to 9s as expected.
}
```

Extend `crates/muejam-kernel/tests/anchor_guards.rs` with:
```rust
#[test]
fn anchor_ripple_split_handoff_boundary_and_history_undo_hash() {
    // Review Focus #2 & #5:
    // 1. Main c1(0..10s, src_in=2s, speed=2x -> src_out=22s) with o_left(s_pts=6s -> t=2s),
    //    o_exact(s_pts=12s -> t=5s), o_right(s_pts=18s -> t=8s). Split at 5s into c1 + c1_r:
    //    - o_left stays on c1 at 2s; o_exact and o_right re-anchor to c1_r at exact 5s and 8s.
    //    - Delete c1_r with CascadeDelete -> deletes o_exact and o_right ONLY; o_left survives on c1.
    // 2. Slow-speed split (v=0.0625, left_dur=5 flicks): overlay at left.start (s_pts=left.source_in)
    //    stays on left (zero teleportation).
    // 3. Non-additive split (dur=2 flicks, v=0.4, split 1+1): overlay at s_pts=1 (orig_out)
    //    hands off to right with clamped s_pts=0 (zero false orphaning under both Detach and CascadeDelete).
    // 4. Non-time-based Image clip split shifts right-half local s_pts by -left_dur preserving exact t_o.
    // 5. Commit compile_anchored_ripple_op through TimelineHistory::commit for SplitItem, HeadTrim(Detach),
    //    DeleteItem(CascadeDelete), and ReplaceClipWithGap -> assert O(1) undo + apply_ops(&after, inverse_ops)
    //    produces bit-identical compute_doc_hash(&before).
}

#[test]
fn anchor_update_cycle_depth_and_snap_back_guards() {
    // Review Focus #4:
    // 1. Self-anchor (o1 -> o1, both in-range AND out-of-range s_pts) via plan_anchored_clip_update &
    //    apply_anchored_clip_update -> Err(AnchorError::Store(StoreError::SelfAnchor)) (never masked by orphan detach).
    // 2. Zero-drift 2-cycle (o1 at 5s -> o2 at 5s -> o1, both s_pts=0) AND out-of-range 2-cycle ->
    //    BOTH plan_anchored_clip_update and apply_anchored_clip_update fail with
    //    Err(AnchorError::Store(StoreError::AnchorCycleOrDepthExceeded { max_depth: 4 })), snapshot unchanged.
    // 3. Depth-5 chain (d5 -> d4 -> d3 -> d2 -> d1 -> m0) via plan/apply_anchored_clip_update ->
    //    Err(AnchorError::Store(StoreError::AnchorCycleOrDepthExceeded { max_depth: 4 })), snapshot unchanged.
    // 4. Main clip updated with anchor == Some(...) (even with out-of-range s_pts) ->
    //    Err(AnchorError::Store(StoreError::AnchorNotAllowedOnMainTrack)), snapshot unchanged.
}

#[test]
fn anchor_replace_with_gap_and_interval_index_sync_parity() {
    // Main [c1(0..4s), c2(4..8s)], Overlay o1 -> c1, o2 -> c2, untouched Audio track a1.
    // 1. ReplaceClipWithGap on c1 with Detach -> o1 detaches at its current start, c2 & o2 untouched.
    // 2. ReplaceClipWithGap on c1 with CascadeDelete -> o1 removed, c2 & o2 untouched.
    // 3. Sync TimelineIntervalIndex before & after move/trim/cascade-delete -> assert query_at_playhead
    //    matches post-edit overlay timestamps and untouched tracks record 0 dirty rebuilds.
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p muejam-kernel anchor`
Expected: FAIL to compile because the high-level `plan_*`/`compile_*`/`apply_*` functions and `AnchoredRipplePlan` do not exist yet.

- [ ] **Step 3: Implement symmetric high-level entrypoints in `crates/muejam-kernel/src/anchor.rs` and export in `src/lib.rs`**

In `crates/muejam-kernel/src/anchor.rs`:
- `plan_anchored_ripple_edit` / `compile_anchored_ripple_op` / `apply_anchored_ripple_edit`:
  - `plan_anchored_ripple_edit` calls `plan_ripple_edit(snapshot, edit)?`, returning a no-op `AnchoredRipplePlan` if `!ripple.is_changed()`, else `plan_anchor_reconciliation(snapshot, &[(track_id, packed_items_arc)], ripple.split_record(), policy)?`.
  - `compile_anchored_ripple_op` returns `Ok(plan_anchored_ripple_edit(...)?.to_kernel_op())`.
  - `apply_anchored_ripple_edit` delegates to `plan_anchored_ripple_edit` + `plan.reconciliation.apply(snapshot)?`.
- `plan_anchored_clip_delete` / `compile_anchored_clip_delete_op` / `apply_anchored_clip_delete`:
  - `plan_anchored_clip_delete` looks up track (`TrackNotFound` / `TrackLocked`). On `TrackKind::Main`, delegates to `plan_anchored_ripple_edit(..., DeleteItem, policy)?.reconciliation`. On non-`Main`, finds `Clip` (`ItemNotFound` / `ExpectedClipFoundGap`), removes it, and calls `plan_anchor_reconciliation`.
  - `compile_anchored_clip_delete_op` returns `Ok(plan_anchored_clip_delete(...)?.to_kernel_op())`.
  - `apply_anchored_clip_delete` delegates to `plan_anchored_clip_delete` + `plan.apply(snapshot)?`.
- `plan_anchored_clip_update` / `compile_anchored_clip_update_op` / `apply_anchored_clip_update`:
  - Doc-comment explicitly documents Eq. (3) snap-back semantics: updating an anchored clip's `start_flicks` while keeping `anchor == Some(...)` snaps `start_flicks` back to Eq. (3) during reconciliation; callers repositioning an anchored clip must update `anchor` via `build_content_anchor` or detach (`anchor = None`).
  - `plan_anchored_clip_update` looks up track (`TrackNotFound` / `TrackLocked`), finds existing `Clip` (`ItemNotFound` / `ExpectedClipFoundGap`), enforces unchanged `[start_flicks, duration_flicks)` if `track.kind() == TrackKind::Main` (`MagneticTrackNotContiguous`), validates media/track binding (`InvalidMediaTrackBinding`), replaces the slot, canonical-sorts if non-`Main`, and calls `plan_anchor_reconciliation`.
  - `compile_anchored_clip_update_op` returns `Ok(plan_anchored_clip_update(...)?.to_kernel_op())`.
  - `apply_anchored_clip_update` delegates to `plan_anchored_clip_update` + `plan.apply(snapshot)?`.
- `plan_reconcile_anchors` / `reconcile_anchors`:
  - `plan_reconcile_anchors` calls `plan_anchor_reconciliation(snapshot, &[], None, policy)`.
  - `reconcile_anchors` delegates to `plan_reconcile_anchors` + `plan.apply(snapshot)?`.

Update `crates/muejam-kernel/src/lib.rs` to re-export `AnchoredRipplePlan` and all public `plan_*` / `compile_*_op` / `apply_*` / `reconcile_anchors` functions.

- [ ] **Step 4: Run tests and clippy to verify Task 3 passes**

Run: `cargo test -p muejam-kernel anchor && cargo clippy -p muejam-kernel --all-targets -- -D warnings`
Expected: PASS (all `anchor_unit` and `anchor_guards` tests pass, 0 clippy warnings, every file `<= 400` LOC).

- [ ] **Step 5: Commit**

```bash
git add crates/muejam-kernel/src/anchor.rs crates/muejam-kernel/src/lib.rs crates/muejam-kernel/tests/anchor_unit.rs crates/muejam-kernel/tests/anchor_guards.rs
git commit -m "feat(kernel): wire symmetric anchored ripple/clip plan-compile-apply APIs and T-003/T-004 seams"
```

---

### Task 4: Property Tests (`proptest`), Cross-Target Verification & Shift-Change Handoff

**Files:**
- Create: `crates/muejam-kernel/tests/anchor_proptest.rs`
- Modify (only after `fresh-context-verifier` returns `PASS`): `.agents/state/features.json`, `TASKS.md` (via `bun run tasks:sync`), `CHANGELOG.md`, `MEMORY.md`, `docs/PROGRESS.md`

**Interfaces:**
- Consumes: All public exports of `muejam_kernel::{anchor, history, hash, ripple, model, store, time}` and `tests/common/mod.rs`
- Produces: Randomized `proptest` mathematical proofs + verified `T-006` gate evidence.

- [ ] **Step 1: Write `crates/muejam-kernel/tests/anchor_proptest.rs`**

Add 3 property tests (`mod common;`, `ProptestConfig::with_cases(128)`, zero `.unwrap()`/`.expect()` inside helpers):

```rust
fn arb_speed() -> impl Strategy<Value = f64> {
    prop_oneof![
        (1u32..=1024).prop_map(|k| f64::from(k) / 16.0),              // dyadic [0.0625, 64.0]
        (625u32..=640_000).prop_map(|k| f64::from(k) / 10_000.0),     // non-dyadic decimals
        prop::sample::select(vec![1.0 / 3.0, 2.0 / 3.0, 0.3, 0.4, 1.2, 1.0 / 7.0, 3.0 / 7.0]),
    ]
}

proptest! {
    #[test]
    fn anchor_proptest_eq3_roundtrip_across_all_speeds(
        start_s in 0i64..1_000,
        dur_s in 1i64..600,
        src_in_s in 0i64..1_000,
        speed in arb_speed(),
        offset_permille in 0i64..=1000,
    ) {
        // Derive anchor via build_content_anchor for timeline_start in [start, end],
        // evaluate via evaluate_anchor_start, assert InSync and:
        // - if speed.to_bits() == 1.0_f64.to_bits() || speed >= 1.001: eval_start == timeline_start (exact 0 flicks)
        // - if 1.0 < speed && speed < 1.001: (eval_start - timeline_start).abs() <= 1 (2 * 0.5 ulp(2^38) float margin)
        // - if speed < 1.0:  (eval_start - timeline_start).abs() <= (0.5 / speed).ceil() as i64
    }

    #[test]
    fn anchor_proptest_random_edit_sequences_preserve_sync_and_blake3_undo(
        // Randomized multi-step sequences of MoveItem, InsertAt, TrimOrExtendItem (head/tail/slip),
        // SplitItem (including slow speeds < 0.5), DeleteItem, ReplaceClipWithGap across
        // Main + Overlay (depth 1, overlapping clips allowed per T-002) + Caption (depth 2)
        // under both OrphanAnchorPolicy::Detach and OrphanAnchorPolicy::CascadeDelete:
    ) {
        // After every step:
        // 1. Every surviving clip with anchor == Some(a) satisfies evaluate_anchor_start(parent, a.source_pts) == InSync(clip.start_flicks()).
        // 2. Committing compile_anchored_ripple_op into TimelineHistory and applying inverse_ops yields
        //    compute_doc_hash(&restored) == compute_doc_hash(&before).
        // 3. history.undo() restores exact snapshot hash in O(1).
    }

    #[test]
    fn anchor_proptest_out_of_range_trim_always_obeys_orphan_policy(
        // Random parent clip (arb_speed()) + in-range anchored overlay, trimmed past s_pts on head or tail:
        // - Detach removes anchor and preserves exact pre-edit start_flicks.
        // - CascadeDelete removes the overlay clip completely.
    ) { ... }
}
```

- [ ] **Step 2: Run full verification suite (native + `wasm32-unknown-unknown --lib` + JS workspace + hooks)**

Run in sequence:
1. `cargo fmt --all -- --check`
2. `cargo test -p muejam-kernel anchor`
3. `cargo clippy --workspace --all-targets -- -D warnings`
4. `cargo clippy -p muejam-kernel --target wasm32-unknown-unknown --lib -- -D warnings`
5. `cargo test --workspace`
6. `bun run check`
7. `bun run test`
8. `bun run guard:test`
9. `bun run tasks --validate`

Expected: ALL commands exit `0` with zero warnings and every created/modified file `<= 400` LOC.

- [ ] **Step 3: Run `power-of-10-audit` and `fresh-context-verifier`**

- Audit every changed Rust file against `crates/AGENTS.md` (no `unsafe`, no recursion, bounded loops, `<= 60` exec lines/fn, `<= 400` LOC/file, zero `unwrap`/`expect` in library or non-`#[test]` helpers, zero `dead_code` warnings in `tests/common/mod.rs`).
- Spawn an isolated read-only `fresh-context-verifier` subagent to adversarially verify all 3 acceptance criteria of `T-006`, TDD evidence, and Power of 10 compliance. Fix any major/minor findings and re-run Step 2 before flipping status.

- [ ] **Step 4: Shift-change handoff (`session-handoff`)**

- Flip `T-006` from `FAIL` to `PASS` in `.agents/state/features.json` with `verified_by` and concrete verification evidence.
- Run `bun run tasks:sync` (never hand-edit `TASKS.md`).
- Update `CHANGELOG.md`, add 1 concise durable bullet to `MEMORY.md` (`< 200` lines), append `<= 8` lines to `docs/PROGRESS.md`.
- Commit cleanly (Conventional Commit, never `--no-verify`).

```bash
git add .agents/state/features.json TASKS.md CHANGELOG.md MEMORY.md docs/PROGRESS.md crates/muejam-kernel/tests/anchor_proptest.rs
git commit -m "feat(kernel): complete T-006 speed-exact content-locked anchors and orphan policy"
```
