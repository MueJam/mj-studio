use crate::model::{Clip, ClipId, ContentAnchor, SpeedMultiplier, StoreError};
use crate::ripple::SplitRecord;
use crate::time::NonNegativeFlicks;

use super::{AnchorError, AnchorEval, OrphanReason, SourceTimeRange};

/// Exact IEEE-754 representation of `2^63` (`i64::MAX + 1`), guarding against `f64 as i64` saturation.
const TWO_POW_63_F64: f64 = 9_223_372_036_854_775_808.0;

#[inline]
const fn is_unit_speed(speed: SpeedMultiplier) -> bool {
    speed.as_f64().to_bits() == SpeedMultiplier::ONE.as_f64().to_bits()
}

fn checked_non_negative(value: i64) -> Result<NonNegativeFlicks, AnchorError> {
    NonNegativeFlicks::try_new(value).map_err(|_| AnchorError::Store(StoreError::TimeOverflow))
}

fn scale_duration_by_speed(
    duration_flicks: i64,
    speed: SpeedMultiplier,
) -> Result<i64, AnchorError> {
    if is_unit_speed(speed) {
        return Ok(duration_flicks);
    }
    let rounded = ((duration_flicks as f64) * speed.as_f64()).round();
    if !(0.0..TWO_POW_63_F64).contains(&rounded) {
        return Err(AnchorError::Store(StoreError::TimeOverflow));
    }
    Ok(rounded as i64)
}

/// Evaluates the inclusive parent source-time window `[t_k^in, t_k^out]` and constant speed `v_k`.
///
/// Non-time-based clips (`Image`, `Vector`, `Caption`, `Generator`) map to clip-local
/// `[0, duration_flicks]` at `SpeedMultiplier::ONE`.
pub fn parent_source_range(parent: &Clip) -> Result<SourceTimeRange, AnchorError> {
    let source_in_flicks = parent.source_in_flicks().unwrap_or(NonNegativeFlicks::ZERO);
    let speed = parent.speed().unwrap_or(SpeedMultiplier::ONE);
    let source_span = scale_duration_by_speed(parent.duration_flicks().as_i64(), speed)?;
    let source_out_raw = source_in_flicks
        .as_i64()
        .checked_add(source_span)
        .ok_or(AnchorError::Store(StoreError::TimeOverflow))?;
    let source_out_flicks = checked_non_negative(source_out_raw)?;
    Ok(SourceTimeRange {
        source_in_flicks,
        source_out_flicks,
        speed,
    })
}

/// Evaluates Eq. (3) speed-exact anchor placement `t_o = t_k^start + (s_pts - t_k^in) / v_k`.
///
/// Returns `AnchorEval::Orphaned(OutOfSourceRange)` when `s_pts` falls outside `[t_k^in, t_k^out]`.
pub fn evaluate_anchor_start(
    parent: &Clip,
    source_pts_flicks: NonNegativeFlicks,
) -> Result<AnchorEval, AnchorError> {
    let range = parent_source_range(parent)?;
    if source_pts_flicks < range.source_in_flicks || source_pts_flicks > range.source_out_flicks {
        return Ok(AnchorEval::Orphaned {
            reason: OrphanReason::OutOfSourceRange {
                source_pts_flicks,
                source_in_flicks: range.source_in_flicks,
                source_out_flicks: range.source_out_flicks,
            },
        });
    }
    let delta_source = source_pts_flicks.as_i64() - range.source_in_flicks.as_i64();
    let dur_i64 = parent.duration_flicks().as_i64();
    let offset_flicks = if is_unit_speed(range.speed) {
        delta_source
    } else {
        let rounded = ((delta_source as f64) / range.speed.as_f64()).round();
        if !rounded.is_finite() || rounded < 0.0 {
            return Err(AnchorError::Store(StoreError::TimeOverflow));
        }
        if rounded >= TWO_POW_63_F64 || rounded >= (dur_i64 as f64) {
            dur_i64
        } else {
            (rounded as i64).clamp(0, dur_i64)
        }
    };
    let start_raw = parent
        .start_flicks()
        .as_i64()
        .checked_add(offset_flicks)
        .ok_or(AnchorError::Store(StoreError::TimeOverflow))?;
    let start_flicks = checked_non_negative(start_raw)?;
    Ok(AnchorEval::InSync { start_flicks })
}

/// Inverse of Eq. (3): maps a timeline point `t_o ∈ [t_k^start, t_k^end]` to parent `source_pts_flicks`.
pub fn source_pts_from_timeline_start(
    parent: &Clip,
    timeline_start_flicks: NonNegativeFlicks,
) -> Result<NonNegativeFlicks, AnchorError> {
    if timeline_start_flicks < parent.start_flicks() || timeline_start_flicks > parent.end_flicks()
    {
        return Err(AnchorError::TimelinePointOutsideParent);
    }
    let range = parent_source_range(parent)?;
    let delta_timeline = timeline_start_flicks.as_i64() - parent.start_flicks().as_i64();
    let delta_source = scale_duration_by_speed(delta_timeline, range.speed)?;
    let raw_pts = range
        .source_in_flicks
        .as_i64()
        .checked_add(delta_source)
        .ok_or(AnchorError::Store(StoreError::TimeOverflow))?;
    let clamped = raw_pts.clamp(
        range.source_in_flicks.as_i64(),
        range.source_out_flicks.as_i64(),
    );
    checked_non_negative(clamped)
}

/// Constructs a content-locked `ContentAnchor` binding `timeline_start_flicks` to `parent`.
pub fn build_content_anchor(
    parent: &Clip,
    timeline_start_flicks: NonNegativeFlicks,
) -> Result<ContentAnchor, AnchorError> {
    let source_pts_flicks = source_pts_from_timeline_start(parent, timeline_start_flicks)?;
    Ok(ContentAnchor::new(
        parent.clip_id().clone(),
        source_pts_flicks,
    ))
}

/// Re-anchoring decision emitted when a parent clip splits into `(left, right)` (`T-005` seam).
#[derive(Clone, Debug, Eq, PartialEq)]
pub(crate) struct SplitHandoff {
    pub(crate) new_parent_clip_id: ClipId,
    pub(crate) new_source_pts_flicks: NonNegativeFlicks,
}

/// Determines whether a dependent anchored to `pre_split_parent` should transfer to `right`.
///
/// Guards against both slow-speed (`v < 0.5`) left-edge teleportation when
/// `right_source_in == left.source_in` and non-additive rounding drift where
/// `round(d_total * v) > round(d_left * v) + round(d_right * v)`.
pub(crate) fn resolve_split_handoff(
    pre_split_parent: &Clip,
    left: &Clip,
    right: &Clip,
    split_record: &SplitRecord,
    source_pts_flicks: NonNegativeFlicks,
    dependent_start_flicks: NonNegativeFlicks,
) -> Result<Option<SplitHandoff>, AnchorError> {
    if let Some(right_src_in) = split_record.right_source_in_flicks {
        let orig_range = parent_source_range(pre_split_parent)?;
        let left_range = parent_source_range(left)?;
        let right_range = parent_source_range(right)?;

        if source_pts_flicks > right_range.source_out_flicks
            && source_pts_flicks <= orig_range.source_out_flicks
        {
            return Ok(Some(SplitHandoff {
                new_parent_clip_id: split_record.right_clip_id.clone(),
                new_source_pts_flicks: right_range.source_out_flicks,
            }));
        }
        if source_pts_flicks >= right_src_in && source_pts_flicks <= right_range.source_out_flicks {
            let ambiguous_left_edge =
                source_pts_flicks == right_src_in && right_src_in == left_range.source_in_flicks;
            let should_handoff =
                !ambiguous_left_edge || dependent_start_flicks >= right.start_flicks();
            if should_handoff {
                return Ok(Some(SplitHandoff {
                    new_parent_clip_id: split_record.right_clip_id.clone(),
                    new_source_pts_flicks: source_pts_flicks,
                }));
            }
        }
        return Ok(None);
    }

    // Non-time-based parent (e.g., Image/Vector/Generator): local PTS spans [0, duration].
    let left_dur = left.duration_flicks().as_i64();
    let right_dur = right.duration_flicks().as_i64();
    let total_dur = left_dur
        .checked_add(right_dur)
        .ok_or(AnchorError::Store(StoreError::TimeOverflow))?;
    let pts_i64 = source_pts_flicks.as_i64();
    if pts_i64 >= left_dur && pts_i64 <= total_dur {
        let shifted = checked_non_negative(pts_i64 - left_dur)?;
        return Ok(Some(SplitHandoff {
            new_parent_clip_id: split_record.right_clip_id.clone(),
            new_source_pts_flicks: shifted,
        }));
    }
    Ok(None)
}
