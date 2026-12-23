use std::sync::Arc;

use crate::model::{
    Clip, ClipId, Gap, MAX_CLIPS_PER_TRACK, MAX_TOTAL_CLIPS, MediaPayload, StoreError, Track,
    TrackItem, TrackKind,
};
use crate::store::TimelineSnapshot;
use crate::time::{DurationFlicks, NonNegativeFlicks};

use super::{RippleError, RipplePlan, SplitRecord};

/// Exact IEEE-754 representation of `2^63` (`i64::MAX + 1`), guarding against `f64 as i64` saturation.
const TWO_POW_63_F64: f64 = 9_223_372_036_854_775_808.0;

pub(crate) fn validate_main_item(item: &TrackItem) -> Result<(), RippleError> {
    if let TrackItem::Clip(clip) = item {
        if !clip.payload().is_allowed_on_track(TrackKind::Main) {
            return Err(RippleError::Store(StoreError::InvalidMediaTrackBinding {
                track_kind: TrackKind::Main,
                media_kind: clip.media_kind(),
            }));
        }
        if clip.anchor().is_some() {
            return Err(RippleError::Store(StoreError::AnchorNotAllowedOnMainTrack));
        }
    }
    Ok(())
}

pub(crate) fn pack_slice_from_index(
    items: &mut [TrackItem],
    start_index: usize,
) -> Result<NonNegativeFlicks, RippleError> {
    let mut cursor = if start_index == 0 {
        NonNegativeFlicks::ZERO
    } else {
        items[start_index - 1].end_flicks()
    };
    for slot in &mut items[start_index..] {
        let packed = slot.with_start_flicks(cursor)?;
        cursor = packed.end_flicks();
        *slot = packed;
    }
    Ok(cursor)
}

fn find_item_pos(track: &Track, item_id: &ClipId) -> Result<usize, RippleError> {
    track
        .items()
        .iter()
        .position(|item| item.item_id() == item_id)
        .ok_or(RippleError::Store(StoreError::ItemNotFound))
}

fn check_insert_caps(snapshot: &TimelineSnapshot, track: &Track) -> Result<(), RippleError> {
    if track.len() >= MAX_CLIPS_PER_TRACK {
        return Err(RippleError::Store(StoreError::MaxClipsPerTrackExceeded {
            max: MAX_CLIPS_PER_TRACK,
        }));
    }
    if snapshot.total_item_count() >= MAX_TOTAL_CLIPS {
        return Err(RippleError::Store(StoreError::MaxTotalClipsExceeded {
            max: MAX_TOTAL_CLIPS,
        }));
    }
    Ok(())
}

fn noop_plan(track: &Track) -> RipplePlan {
    RipplePlan {
        track_id: track.track_id().clone(),
        packed_items: track.items_arc(),
        first_changed_index: track.len(),
        deleted_clip_ids: Vec::new(),
        split_record: None,
        net_duration_delta_flicks: 0,
        changed: false,
    }
}

fn finish_plan(
    track: &Track,
    packed: Vec<TrackItem>,
    first_changed_index: usize,
    deleted_clip_ids: Vec<ClipId>,
    split_record: Option<SplitRecord>,
) -> RipplePlan {
    let post_end = packed
        .last()
        .map_or(NonNegativeFlicks::ZERO, TrackItem::end_flicks);
    let net_duration_delta_flicks = post_end.as_i64() - track.end_flicks().as_i64();
    RipplePlan {
        track_id: track.track_id().clone(),
        packed_items: Arc::from(packed),
        first_changed_index,
        deleted_clip_ids,
        split_record,
        net_duration_delta_flicks,
        changed: true,
    }
}

pub(crate) fn plan_delete(track: &Track, item_id: &ClipId) -> Result<RipplePlan, RippleError> {
    let pos = find_item_pos(track, item_id)?;
    let deleted_clip_ids = match &track.items()[pos] {
        TrackItem::Clip(c) => vec![c.clip_id().clone()],
        TrackItem::Gap(_) => Vec::new(),
    };
    let mut next = Vec::with_capacity(track.len().saturating_sub(1));
    next.extend_from_slice(&track.items()[..pos]);
    next.extend_from_slice(&track.items()[pos + 1..]);
    pack_slice_from_index(&mut next, pos)?;
    Ok(finish_plan(track, next, pos, deleted_clip_ids, None))
}

pub(crate) fn plan_insert(
    snapshot: &TimelineSnapshot,
    track: &Track,
    index: usize,
    item: &TrackItem,
) -> Result<RipplePlan, RippleError> {
    if index > track.len() {
        return Err(RippleError::IndexOutOfBounds {
            index,
            len: track.len(),
        });
    }
    check_insert_caps(snapshot, track)?;
    validate_main_item(item)?;
    if snapshot.find_item(item.item_id()).is_some() {
        return Err(RippleError::Store(StoreError::DuplicateItemId));
    }
    let mut next = Vec::with_capacity(track.len() + 1);
    next.extend_from_slice(&track.items()[..index]);
    next.push(item.clone());
    next.extend_from_slice(&track.items()[index..]);
    pack_slice_from_index(&mut next, index)?;
    Ok(finish_plan(track, next, index, Vec::new(), None))
}

pub(crate) fn plan_trim_or_extend(
    track: &Track,
    item_id: &ClipId,
    new_duration_flicks: DurationFlicks,
    new_source_in_flicks: Option<NonNegativeFlicks>,
) -> Result<RipplePlan, RippleError> {
    let pos = find_item_pos(track, item_id)?;
    let existing = &track.items()[pos];
    let updated = build_trimmed_item(existing, new_duration_flicks, new_source_in_flicks)?;
    if updated == *existing {
        return Ok(noop_plan(track));
    }
    let duration_changed = updated.duration_flicks() != existing.duration_flicks();
    let mut next = track.items().to_vec();
    next[pos] = updated;
    if duration_changed {
        pack_slice_from_index(&mut next, pos + 1)?;
    }
    Ok(finish_plan(track, next, pos, Vec::new(), None))
}

fn build_trimmed_item(
    existing: &TrackItem,
    new_duration_flicks: DurationFlicks,
    new_source_in_flicks: Option<NonNegativeFlicks>,
) -> Result<TrackItem, RippleError> {
    match existing {
        TrackItem::Gap(gap) => {
            if new_source_in_flicks.is_some() {
                return Err(RippleError::SourceInNotApplicable);
            }
            Ok(TrackItem::Gap(
                gap.with_timing(gap.start_flicks(), new_duration_flicks)?,
            ))
        }
        TrackItem::Clip(clip) => {
            let next_payload = match new_source_in_flicks {
                Some(src_in) => clip
                    .payload()
                    .with_source_in_flicks(src_in)
                    .ok_or(RippleError::SourceInNotApplicable)?,
                None => clip.payload().clone(),
            };
            Ok(TrackItem::Clip(clip.with_payload_and_timing(
                next_payload,
                clip.start_flicks(),
                new_duration_flicks,
            )?))
        }
    }
}

pub(crate) fn plan_move(
    track: &Track,
    item_id: &ClipId,
    target_index: usize,
) -> Result<RipplePlan, RippleError> {
    if target_index >= track.len() {
        return Err(RippleError::IndexOutOfBounds {
            index: target_index,
            len: track.len(),
        });
    }
    let from_index = find_item_pos(track, item_id)?;
    if from_index == target_index {
        return Ok(noop_plan(track));
    }
    let mut next = track.items().to_vec();
    let moved = next.remove(from_index);
    next.insert(target_index, moved);
    let first_changed = from_index.min(target_index);
    pack_slice_from_index(&mut next, first_changed)?;
    Ok(finish_plan(track, next, first_changed, Vec::new(), None))
}

fn compute_split_right_source_in(
    clip: &Clip,
    left_duration: DurationFlicks,
) -> Result<Option<NonNegativeFlicks>, RippleError> {
    let MediaPayload::Video(video) = clip.payload() else {
        return Ok(None);
    };
    let speed = video.speed().as_f64();
    let left_i64 = left_duration.as_i64();
    let delta = if (speed - 1.0).abs() == 0.0 {
        left_i64
    } else {
        let scaled = (left_i64 as f64) * speed;
        let rounded = scaled.round();
        if !(0.0..TWO_POW_63_F64).contains(&rounded) {
            return Err(RippleError::Store(StoreError::TimeOverflow));
        }
        rounded as i64
    };
    let next_raw = video
        .source_in_flicks()
        .as_i64()
        .checked_add(delta)
        .ok_or(RippleError::Store(StoreError::TimeOverflow))?;
    let next_src = NonNegativeFlicks::try_new(next_raw)
        .map_err(|_| RippleError::Store(StoreError::TimeOverflow))?;
    Ok(Some(next_src))
}

fn build_split_pair(
    existing: &TrackItem,
    split_at_flicks: NonNegativeFlicks,
    left_dur: DurationFlicks,
    right_dur: DurationFlicks,
    right_item_id: &ClipId,
) -> Result<(TrackItem, TrackItem, Option<SplitRecord>), RippleError> {
    let start = existing.start_flicks();
    match existing {
        TrackItem::Gap(gap) => Ok((
            TrackItem::Gap(gap.with_timing(start, left_dur)?),
            TrackItem::Gap(Gap::try_new(
                right_item_id.clone(),
                split_at_flicks,
                right_dur,
            )?),
            None,
        )),
        TrackItem::Clip(clip) => {
            let right_src_in = compute_split_right_source_in(clip, left_dur)?;
            let right_payload = match right_src_in {
                Some(src_in) => clip
                    .payload()
                    .with_source_in_flicks(src_in)
                    .ok_or(RippleError::SourceInNotApplicable)?,
                None => clip.payload().clone(),
            };
            let left_clip = clip.with_timing(start, left_dur)?;
            let right_clip = Clip::try_new(
                right_item_id.clone(),
                split_at_flicks,
                right_dur,
                right_payload,
                None,
            )?;
            let record = SplitRecord {
                original_clip_id: clip.clip_id().clone(),
                right_clip_id: right_item_id.clone(),
                split_at_flicks,
                right_source_in_flicks: right_src_in,
            };
            Ok((
                TrackItem::Clip(left_clip),
                TrackItem::Clip(right_clip),
                Some(record),
            ))
        }
    }
}

pub(crate) fn plan_split(
    snapshot: &TimelineSnapshot,
    track: &Track,
    item_id: &ClipId,
    split_at_flicks: NonNegativeFlicks,
    right_item_id: &ClipId,
) -> Result<RipplePlan, RippleError> {
    let pos = find_item_pos(track, item_id)?;
    check_insert_caps(snapshot, track)?;
    if snapshot.find_item(right_item_id).is_some() {
        return Err(RippleError::Store(StoreError::DuplicateItemId));
    }
    let existing = &track.items()[pos];
    let start = existing.start_flicks();
    let end = existing.end_flicks();
    if split_at_flicks <= start || split_at_flicks >= end {
        return Err(RippleError::SplitPointOutOfBounds);
    }
    let left_dur = DurationFlicks::try_new(split_at_flicks.as_i64() - start.as_i64())
        .map_err(|_| RippleError::SplitPointOutOfBounds)?;
    let right_dur = DurationFlicks::try_new(end.as_i64() - split_at_flicks.as_i64())
        .map_err(|_| RippleError::SplitPointOutOfBounds)?;
    let (left_item, right_item, split_record) = build_split_pair(
        existing,
        split_at_flicks,
        left_dur,
        right_dur,
        right_item_id,
    )?;

    let mut next = Vec::with_capacity(track.len() + 1);
    next.extend_from_slice(&track.items()[..pos]);
    next.push(left_item);
    next.push(right_item);
    next.extend_from_slice(&track.items()[pos + 1..]);
    Ok(finish_plan(track, next, pos, Vec::new(), split_record))
}

pub(crate) fn plan_replace_with_gap(
    snapshot: &TimelineSnapshot,
    track: &Track,
    clip_id: &ClipId,
    gap_id: &ClipId,
) -> Result<RipplePlan, RippleError> {
    let pos = find_item_pos(track, clip_id)?;
    let existing_clip = match &track.items()[pos] {
        TrackItem::Clip(c) => c,
        TrackItem::Gap(_) => return Err(RippleError::Store(StoreError::ExpectedClipFoundGap)),
    };
    if snapshot.find_item(gap_id).is_some() {
        return Err(RippleError::Store(StoreError::DuplicateItemId));
    }
    let gap = Gap::try_new(
        gap_id.clone(),
        existing_clip.start_flicks(),
        existing_clip.duration_flicks(),
    )?;
    let mut next = track.items().to_vec();
    next[pos] = TrackItem::Gap(gap);
    Ok(finish_plan(
        track,
        next,
        pos,
        vec![existing_clip.clip_id().clone()],
        None,
    ))
}
