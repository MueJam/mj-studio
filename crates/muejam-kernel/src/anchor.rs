mod eval;
mod resolve;
mod state;

use std::fmt;
use std::sync::Arc;

use crate::history::KernelOp;
use crate::model::{
    Clip, ClipId, OrphanAnchorPolicy, SpeedMultiplier, StoreError, TrackId, TrackItem, TrackKind,
};
use crate::ripple::{RippleEdit, RippleError, RipplePlan, plan_ripple_edit};
use crate::store::TimelineSnapshot;
use crate::time::NonNegativeFlicks;

pub use self::eval::{
    build_content_anchor, evaluate_anchor_start, parent_source_range,
    source_pts_from_timeline_start,
};
pub use self::resolve::plan_anchor_reconciliation;

/// Typed errors returned by Eq. (3) anchor evaluation and reconciliation (`REQ-TIM-04`, `REQ-TIM-07`).
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum AnchorError {
    TimelinePointOutsideParent,
    Ripple(RippleError),
    Store(StoreError),
}

impl fmt::Display for AnchorError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match *self {
            Self::TimelinePointOutsideParent => {
                write!(
                    f,
                    "timeline timestamp lies outside parent clip [start, end] range"
                )
            }
            Self::Ripple(ref err) => write!(f, "ripple error: {err}"),
            Self::Store(ref err) => write!(f, "store error: {err}"),
        }
    }
}

impl std::error::Error for AnchorError {}

impl From<StoreError> for AnchorError {
    fn from(value: StoreError) -> Self {
        Self::Store(value)
    }
}

impl From<RippleError> for AnchorError {
    fn from(value: RippleError) -> Self {
        Self::Ripple(value)
    }
}

/// Inclusive parent source-time window `[t_k^in, t_k^out]` and constant playback speed `v_k > 0`.
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct SourceTimeRange {
    pub source_in_flicks: NonNegativeFlicks,
    pub source_out_flicks: NonNegativeFlicks,
    pub speed: SpeedMultiplier,
}

/// Cause of an orphaned content-locked anchor (`Eq. 3`).
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub enum OrphanReason {
    ParentDeleted,
    OutOfSourceRange {
        source_pts_flicks: NonNegativeFlicks,
        source_in_flicks: NonNegativeFlicks,
        source_out_flicks: NonNegativeFlicks,
    },
}

/// Result of evaluating a single content-locked anchor against its parent clip (`Eq. 3`).
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub enum AnchorEval {
    InSync { start_flicks: NonNegativeFlicks },
    Orphaned { reason: OrphanReason },
}

/// Auditable side effect recorded during anchor reconciliation (`REQ-TIM-04`).
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum AnchorResolutionAction {
    Synced {
        track_id: TrackId,
        clip_id: ClipId,
        old_start_flicks: NonNegativeFlicks,
        new_start_flicks: NonNegativeFlicks,
    },
    ReanchoredOnSplit {
        track_id: TrackId,
        clip_id: ClipId,
        old_parent_clip_id: ClipId,
        new_parent_clip_id: ClipId,
        new_source_pts_flicks: NonNegativeFlicks,
        new_start_flicks: NonNegativeFlicks,
    },
    Detached {
        track_id: TrackId,
        clip_id: ClipId,
        preserved_start_flicks: NonNegativeFlicks,
        reason: OrphanReason,
    },
    CascadeDeleted {
        track_id: TrackId,
        clip_id: ClipId,
        reason: OrphanReason,
    },
}

/// Pure, atomic track-replacement plan produced by `plan_anchor_reconciliation`.
#[derive(Clone, Debug, PartialEq)]
pub struct AnchorReconciliationPlan {
    pub(crate) track_updates: Vec<(TrackId, Arc<[TrackItem]>)>,
    pub(crate) actions: Vec<AnchorResolutionAction>,
}

impl AnchorReconciliationPlan {
    pub(crate) fn empty() -> Self {
        Self {
            track_updates: Vec::new(),
            actions: Vec::new(),
        }
    }

    #[must_use]
    pub fn track_updates(&self) -> &[(TrackId, Arc<[TrackItem]>)] {
        &self.track_updates
    }

    #[must_use]
    pub fn actions(&self) -> &[AnchorResolutionAction] {
        &self.actions
    }

    #[must_use]
    pub fn is_changed(&self) -> bool {
        !self.track_updates.is_empty()
    }

    #[must_use]
    pub fn to_kernel_op(&self) -> Option<KernelOp> {
        match self.track_updates.as_slice() {
            [] => None,
            [(track_id, items)] => Some(KernelOp::ReplaceTrackItems {
                track_id: track_id.clone(),
                items: Arc::clone(items),
            }),
            many => Some(KernelOp::ReplaceTracksBatch {
                updates: many.to_vec(),
            }),
        }
    }

    /// Commits this plan onto `snapshot` in a single `snapshot_rev`, preserving untouched `Arc`s.
    pub fn apply(&self, snapshot: &TimelineSnapshot) -> Result<TimelineSnapshot, AnchorError> {
        match self.track_updates.as_slice() {
            [] => Ok(snapshot.clone()),
            [(track_id, items)] => {
                Ok(snapshot.replace_track_items_arc(track_id, Arc::clone(items))?)
            }
            many => {
                let owned = many
                    .iter()
                    .map(|(tid, items)| (tid.clone(), items.to_vec()))
                    .collect();
                Ok(snapshot.replace_tracks_batch(owned)?)
            }
        }
    }
}

/// Composed magnetic-sequence ripple + content-locked anchor reconciliation plan (`Eq. 3`).
#[derive(Clone, Debug, PartialEq)]
pub struct AnchoredRipplePlan {
    ripple: RipplePlan,
    reconciliation: AnchorReconciliationPlan,
}

impl AnchoredRipplePlan {
    #[must_use]
    pub const fn ripple(&self) -> &RipplePlan {
        &self.ripple
    }

    #[must_use]
    pub const fn reconciliation(&self) -> &AnchorReconciliationPlan {
        &self.reconciliation
    }

    #[must_use]
    pub fn is_changed(&self) -> bool {
        self.reconciliation.is_changed()
    }

    #[must_use]
    pub fn to_kernel_op(&self) -> Option<KernelOp> {
        self.reconciliation.to_kernel_op()
    }
}

/// Plans an atomic `Main`-track magnetic ripple edit together with Eq. (3) anchor reconciliation.
pub fn plan_anchored_ripple_edit(
    snapshot: &TimelineSnapshot,
    edit: &RippleEdit,
    policy: OrphanAnchorPolicy,
) -> Result<AnchoredRipplePlan, AnchorError> {
    let ripple = plan_ripple_edit(snapshot, edit)?;
    if !ripple.is_changed() {
        return Ok(AnchoredRipplePlan {
            ripple,
            reconciliation: AnchorReconciliationPlan::empty(),
        });
    }
    let primary = [(ripple.track_id().clone(), ripple.packed_items_arc())];
    let reconciliation =
        plan_anchor_reconciliation(snapshot, &primary, ripple.split_record(), policy)?;
    Ok(AnchoredRipplePlan {
        ripple,
        reconciliation,
    })
}

/// Compiles an anchored `Main`-track ripple edit into an optional atomic `T-003` `KernelOp`.
pub fn compile_anchored_ripple_op(
    snapshot: &TimelineSnapshot,
    edit: &RippleEdit,
    policy: OrphanAnchorPolicy,
) -> Result<Option<KernelOp>, AnchorError> {
    Ok(plan_anchored_ripple_edit(snapshot, edit, policy)?.to_kernel_op())
}

/// Plans and applies an anchored `Main`-track ripple edit atomically in one `snapshot_rev`.
pub fn apply_anchored_ripple_edit(
    snapshot: &TimelineSnapshot,
    edit: &RippleEdit,
    policy: OrphanAnchorPolicy,
) -> Result<(TimelineSnapshot, AnchoredRipplePlan), AnchorError> {
    let plan = plan_anchored_ripple_edit(snapshot, edit, policy)?;
    let next = plan.reconciliation.apply(snapshot)?;
    Ok((next, plan))
}

/// Plans deleting `clip_id` on `track_id` (`Main` or non-`Main`) with Eq. (3) orphan reconciliation.
pub fn plan_anchored_clip_delete(
    snapshot: &TimelineSnapshot,
    track_id: &TrackId,
    clip_id: &ClipId,
    policy: OrphanAnchorPolicy,
) -> Result<AnchorReconciliationPlan, AnchorError> {
    let track = snapshot
        .track(track_id)
        .ok_or(AnchorError::Store(StoreError::TrackNotFound))?;
    if track.locked() {
        return Err(AnchorError::Store(StoreError::TrackLocked));
    }
    let pos = track
        .items()
        .iter()
        .position(|i| i.item_id() == clip_id)
        .ok_or(AnchorError::Store(StoreError::ItemNotFound))?;
    if track.items()[pos].as_clip().is_none() {
        return Err(AnchorError::Store(StoreError::ExpectedClipFoundGap));
    }
    if track.kind() == TrackKind::Main {
        let edit = RippleEdit::DeleteItem {
            track_id: track_id.clone(),
            item_id: clip_id.clone(),
        };
        return Ok(plan_anchored_ripple_edit(snapshot, &edit, policy)?.reconciliation);
    }
    let mut next_items = Vec::with_capacity(track.len().saturating_sub(1));
    next_items.extend_from_slice(&track.items()[..pos]);
    next_items.extend_from_slice(&track.items()[pos + 1..]);
    let primary = [(track_id.clone(), Arc::from(next_items))];
    plan_anchor_reconciliation(snapshot, &primary, None, policy)
}

/// Compiles deleting `clip_id` on `track_id` (plus orphan reconciliation) into a `T-003` `KernelOp`.
pub fn compile_anchored_clip_delete_op(
    snapshot: &TimelineSnapshot,
    track_id: &TrackId,
    clip_id: &ClipId,
    policy: OrphanAnchorPolicy,
) -> Result<Option<KernelOp>, AnchorError> {
    Ok(plan_anchored_clip_delete(snapshot, track_id, clip_id, policy)?.to_kernel_op())
}

/// Deletes `clip_id` on `track_id` and reconciles all anchored dependents in one `snapshot_rev`.
pub fn apply_anchored_clip_delete(
    snapshot: &TimelineSnapshot,
    track_id: &TrackId,
    clip_id: &ClipId,
    policy: OrphanAnchorPolicy,
) -> Result<(TimelineSnapshot, AnchorReconciliationPlan), AnchorError> {
    let plan = plan_anchored_clip_delete(snapshot, track_id, clip_id, policy)?;
    let next = plan.apply(snapshot)?;
    Ok((next, plan))
}

/// Plans updating `updated_clip` in place on `track_id` and reconciling anchored dependents.
///
/// **Eq. (3) snap-back semantics:** If `updated_clip` retains `anchor == Some(...)` while changing
/// its `start_flicks`, reconciliation snaps `start_flicks` back to Eq. (3) (yielding a no-op if
/// nothing else changed). Callers repositioning an anchored clip must update its anchor via
/// `build_content_anchor` or detach (`anchor = None`).
pub fn plan_anchored_clip_update(
    snapshot: &TimelineSnapshot,
    track_id: &TrackId,
    updated_clip: Clip,
    policy: OrphanAnchorPolicy,
) -> Result<AnchorReconciliationPlan, AnchorError> {
    let track = snapshot
        .track(track_id)
        .ok_or(AnchorError::Store(StoreError::TrackNotFound))?;
    if track.locked() {
        return Err(AnchorError::Store(StoreError::TrackLocked));
    }
    let pos = track
        .items()
        .iter()
        .position(|i| i.item_id() == updated_clip.clip_id())
        .ok_or(AnchorError::Store(StoreError::ItemNotFound))?;
    let existing = track.items()[pos]
        .as_clip()
        .ok_or(AnchorError::Store(StoreError::ExpectedClipFoundGap))?;
    if !updated_clip.payload().is_allowed_on_track(track.kind()) {
        return Err(AnchorError::Store(StoreError::InvalidMediaTrackBinding {
            track_kind: track.kind(),
            media_kind: updated_clip.media_kind(),
        }));
    }
    if track.kind() == TrackKind::Main {
        if updated_clip.anchor().is_some() {
            return Err(AnchorError::Store(StoreError::AnchorNotAllowedOnMainTrack));
        }
        if updated_clip.start_flicks() != existing.start_flicks()
            || updated_clip.duration_flicks() != existing.duration_flicks()
        {
            return Err(AnchorError::Store(StoreError::MagneticTrackNotContiguous));
        }
    }
    let mut next_items = track.items().to_vec();
    next_items[pos] = TrackItem::Clip(updated_clip);
    let primary = [(track_id.clone(), Arc::from(next_items))];
    plan_anchor_reconciliation(snapshot, &primary, None, policy)
}

/// Compiles an in-place anchored clip update (plus dependent reconciliation) into a `KernelOp`.
pub fn compile_anchored_clip_update_op(
    snapshot: &TimelineSnapshot,
    track_id: &TrackId,
    updated_clip: Clip,
    policy: OrphanAnchorPolicy,
) -> Result<Option<KernelOp>, AnchorError> {
    Ok(plan_anchored_clip_update(snapshot, track_id, updated_clip, policy)?.to_kernel_op())
}

/// Updates `updated_clip` in place and reconciles all anchored dependents in one `snapshot_rev`.
pub fn apply_anchored_clip_update(
    snapshot: &TimelineSnapshot,
    track_id: &TrackId,
    updated_clip: Clip,
    policy: OrphanAnchorPolicy,
) -> Result<(TimelineSnapshot, AnchorReconciliationPlan), AnchorError> {
    let plan = plan_anchored_clip_update(snapshot, track_id, updated_clip, policy)?;
    let next = plan.apply(snapshot)?;
    Ok((next, plan))
}

/// Plans full-snapshot Eq. (3) anchor reconciliation without primary track mutations.
pub fn plan_reconcile_anchors(
    snapshot: &TimelineSnapshot,
    policy: OrphanAnchorPolicy,
) -> Result<AnchorReconciliationPlan, AnchorError> {
    plan_anchor_reconciliation(snapshot, &[], None, policy)
}

/// Reconciles all content-locked anchors in `snapshot` to exact Eq. (3) timestamps.
pub fn reconcile_anchors(
    snapshot: &TimelineSnapshot,
    policy: OrphanAnchorPolicy,
) -> Result<(TimelineSnapshot, AnchorReconciliationPlan), AnchorError> {
    let plan = plan_reconcile_anchors(snapshot, policy)?;
    let next = plan.apply(snapshot)?;
    Ok((next, plan))
}
