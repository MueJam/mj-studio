mod ops;

use std::collections::HashSet;
use std::fmt;
use std::sync::Arc;

use crate::history::KernelOp;
use crate::model::{ClipId, MAX_CLIPS_PER_TRACK, StoreError, TrackId, TrackItem, TrackKind};
use crate::store::TimelineSnapshot;
use crate::time::{DurationFlicks, NonNegativeFlicks};

use self::ops::{
    pack_slice_from_index, plan_delete, plan_insert, plan_move, plan_replace_with_gap, plan_split,
    plan_trim_or_extend, validate_main_item,
};

/// Typed errors returned by magnetic-sequence ripple planning and execution (`REQ-TIM-04`).
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum RippleError {
    NotMagneticTrack { track_kind: TrackKind },
    IndexOutOfBounds { index: usize, len: usize },
    SplitPointOutOfBounds,
    SourceInNotApplicable,
    Store(StoreError),
}

impl fmt::Display for RippleError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match *self {
            Self::NotMagneticTrack { track_kind } => {
                write!(
                    f,
                    "magnetic ripple is only valid on Main track, got {track_kind:?}"
                )
            }
            Self::IndexOutOfBounds { index, len } => {
                write!(
                    f,
                    "magnetic sequence index {index} out of bounds for length {len}"
                )
            }
            Self::SplitPointOutOfBounds => {
                write!(f, "split_at_flicks must lie strictly inside (start, end)")
            }
            Self::SourceInNotApplicable => {
                write!(
                    f,
                    "source_in_flicks is only valid on time-based Video/Audio clips"
                )
            }
            Self::Store(ref err) => write!(f, "store error: {err}"),
        }
    }
}

impl std::error::Error for RippleError {}

impl From<StoreError> for RippleError {
    fn from(value: StoreError) -> Self {
        Self::Store(value)
    }
}

/// Ordered magnetic-sequence edit commands (`REQ-TIM-04`, Eq. 3 Part 1).
#[derive(Clone, Debug, PartialEq)]
pub enum RippleEdit {
    DeleteItem {
        track_id: TrackId,
        item_id: ClipId,
    },
    InsertAt {
        track_id: TrackId,
        index: usize,
        item: TrackItem,
    },
    TrimOrExtendItem {
        track_id: TrackId,
        item_id: ClipId,
        new_duration_flicks: DurationFlicks,
        new_source_in_flicks: Option<NonNegativeFlicks>,
    },
    MoveItem {
        track_id: TrackId,
        item_id: ClipId,
        target_index: usize,
    },
    SplitItem {
        track_id: TrackId,
        item_id: ClipId,
        split_at_flicks: NonNegativeFlicks,
        right_item_id: ClipId,
    },
    ReplaceClipWithGap {
        track_id: TrackId,
        clip_id: ClipId,
        gap_id: ClipId,
    },
}

impl RippleEdit {
    #[must_use]
    pub fn track_id(&self) -> &TrackId {
        match self {
            Self::DeleteItem { track_id, .. }
            | Self::InsertAt { track_id, .. }
            | Self::TrimOrExtendItem { track_id, .. }
            | Self::MoveItem { track_id, .. }
            | Self::SplitItem { track_id, .. }
            | Self::ReplaceClipWithGap { track_id, .. } => track_id,
        }
    }
}

/// Metadata emitted when splitting a `Clip` on `Main` (`T-006` anchor handoff seam).
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SplitRecord {
    pub original_clip_id: ClipId,
    pub right_clip_id: ClipId,
    pub split_at_flicks: NonNegativeFlicks,
    pub right_source_in_flicks: Option<NonNegativeFlicks>,
}

/// Pure magnetic-sequence mutation plan consumed by `apply_ripple_edit`, `T-003`, and `T-006`.
#[derive(Clone, Debug, PartialEq)]
pub struct RipplePlan {
    pub(crate) track_id: TrackId,
    pub(crate) packed_items: Arc<[TrackItem]>,
    pub(crate) first_changed_index: usize,
    pub(crate) deleted_clip_ids: Vec<ClipId>,
    pub(crate) split_record: Option<SplitRecord>,
    pub(crate) net_duration_delta_flicks: i64,
    pub(crate) changed: bool,
}

impl RipplePlan {
    #[must_use]
    pub fn track_id(&self) -> &TrackId {
        &self.track_id
    }

    #[must_use]
    pub fn packed_items(&self) -> &[TrackItem] {
        &self.packed_items
    }

    #[must_use]
    pub fn packed_items_arc(&self) -> Arc<[TrackItem]> {
        Arc::clone(&self.packed_items)
    }

    #[must_use]
    pub const fn first_changed_index(&self) -> usize {
        self.first_changed_index
    }

    #[must_use]
    pub fn deleted_clip_ids(&self) -> &[ClipId] {
        &self.deleted_clip_ids
    }

    #[must_use]
    pub const fn split_record(&self) -> Option<&SplitRecord> {
        self.split_record.as_ref()
    }

    #[must_use]
    pub const fn net_duration_delta_flicks(&self) -> i64 {
        self.net_duration_delta_flicks
    }

    #[must_use]
    pub const fn is_changed(&self) -> bool {
        self.changed
    }

    #[must_use]
    pub fn to_kernel_op(&self) -> Option<KernelOp> {
        if !self.changed {
            return None;
        }
        Some(KernelOp::ReplaceTrackItems {
            track_id: self.track_id.clone(),
            items: Arc::clone(&self.packed_items),
        })
    }
}

/// Packs an ordered sequence of `Main` track items contiguously from `0`, preserving durations.
///
/// Enforces `MAX_CLIPS_PER_TRACK`, `Main`-track media/no-anchor rules, intra-sequence ID uniqueness,
/// and checked `i64` Flicks overflow.
pub fn pack_magnetic_sequence(mut items: Vec<TrackItem>) -> Result<Vec<TrackItem>, RippleError> {
    if items.len() > MAX_CLIPS_PER_TRACK {
        return Err(RippleError::Store(StoreError::MaxClipsPerTrackExceeded {
            max: MAX_CLIPS_PER_TRACK,
        }));
    }
    let mut seen_ids: HashSet<&str> = HashSet::with_capacity(items.len());
    for item in &items {
        validate_main_item(item)?;
        if !seen_ids.insert(item.item_id().as_str()) {
            return Err(RippleError::Store(StoreError::DuplicateItemId));
        }
    }
    pack_slice_from_index(&mut items, 0)?;
    Ok(items)
}

/// Plans a magnetic-sequence edit without failing on anchored dependents (`T-006` seam).
pub fn plan_ripple_edit(
    snapshot: &TimelineSnapshot,
    edit: &RippleEdit,
) -> Result<RipplePlan, RippleError> {
    let track = snapshot
        .track(edit.track_id())
        .ok_or(RippleError::Store(StoreError::TrackNotFound))?;
    if track.locked() {
        return Err(RippleError::Store(StoreError::TrackLocked));
    }
    if track.kind() != TrackKind::Main {
        return Err(RippleError::NotMagneticTrack {
            track_kind: track.kind(),
        });
    }
    match edit {
        RippleEdit::DeleteItem { item_id, .. } => plan_delete(track, item_id),
        RippleEdit::InsertAt { index, item, .. } => plan_insert(snapshot, track, *index, item),
        RippleEdit::TrimOrExtendItem {
            item_id,
            new_duration_flicks,
            new_source_in_flicks,
            ..
        } => plan_trim_or_extend(track, item_id, *new_duration_flicks, *new_source_in_flicks),
        RippleEdit::MoveItem {
            item_id,
            target_index,
            ..
        } => plan_move(track, item_id, *target_index),
        RippleEdit::SplitItem {
            item_id,
            split_at_flicks,
            right_item_id,
            ..
        } => plan_split(snapshot, track, item_id, *split_at_flicks, right_item_id),
        RippleEdit::ReplaceClipWithGap {
            clip_id, gap_id, ..
        } => plan_replace_with_gap(snapshot, track, clip_id, gap_id),
    }
}

/// Plans and applies a magnetic-sequence edit onto `snapshot`, keeping non-`Main` tracks untouched.
pub fn apply_ripple_edit(
    snapshot: &TimelineSnapshot,
    edit: &RippleEdit,
) -> Result<(TimelineSnapshot, RipplePlan), RippleError> {
    let plan = plan_ripple_edit(snapshot, edit)?;
    if !plan.is_changed() {
        return Ok((snapshot.clone(), plan));
    }
    let next = snapshot.replace_track_items_arc(plan.track_id(), plan.packed_items_arc())?;
    Ok((next, plan))
}

/// Compiles a magnetic-sequence edit into an optional `T-003` `KernelOp::ReplaceTrackItems`.
pub fn compile_ripple_op(
    snapshot: &TimelineSnapshot,
    edit: &RippleEdit,
) -> Result<Option<KernelOp>, RippleError> {
    Ok(plan_ripple_edit(snapshot, edit)?.to_kernel_op())
}
