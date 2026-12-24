use std::sync::Arc;

use crate::anchor::{
    compile_anchored_clip_delete_op, compile_anchored_clip_update_op, plan_anchor_reconciliation,
};
use crate::model::{
    Clip, ClipId, MediaPayload, SpeedMultiplier, StoreError, TrackId, TrackItem, TrackKind,
};
use crate::ripple::SplitRecord;
use crate::time::{MAX_JS_INT53, NonNegativeFlicks};

use super::codec::{
    KernelAbiError, code_to_orphan_policy, f64_to_dur_flicks, f64_to_non_neg_flicks,
};
use super::session::KernelSession;

impl KernelSession {
    pub fn move_clip_free(
        &mut self,
        clip_id: &str,
        target_track_id: &str,
        start_flicks: f64,
        policy_code: u32,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let cid = ClipId::try_new(clip_id)?;
        let tid = TrackId::try_new(target_track_id)?;
        let start = f64_to_non_neg_flicks(start_flicks)?;
        let policy = code_to_orphan_policy(policy_code)?;
        let snapshot = self.history.committed_snapshot();
        let (source_tid, clip) = Self::find_clip_parts(snapshot, &cid)?;
        let source_track = snapshot
            .track(source_tid)
            .ok_or(StoreError::TrackNotFound)?;
        if source_track.kind() == TrackKind::Main {
            return Err(KernelAbiError::invalid(
                "move_clip_free only supports non-Main source tracks",
            ));
        }
        let target_track = snapshot.track(&tid).ok_or(StoreError::TrackNotFound)?;
        if target_track.kind() == TrackKind::Main {
            return Err(KernelAbiError::invalid(
                "move_clip_free cannot target the Main track",
            ));
        }
        if source_tid == &tid && clip.start_flicks() == start && clip.anchor().is_none() {
            return Ok(Vec::new());
        }
        let moved = Clip::try_new(
            clip.clip_id().clone(),
            start,
            clip.duration_flicks(),
            clip.payload().clone(),
            None,
        )?
        .with_creative(clip.creative().clone());
        let mut updates: Vec<(TrackId, Arc<[TrackItem]>)> = Vec::with_capacity(2);
        if source_tid == &tid {
            let items: Vec<TrackItem> = source_track
                .items()
                .iter()
                .map(|item| {
                    if item.item_id() == &cid {
                        TrackItem::Clip(moved.clone())
                    } else {
                        item.clone()
                    }
                })
                .collect();
            updates.push((tid.clone(), Arc::from(items)));
        } else {
            let source_items: Vec<TrackItem> = source_track
                .items()
                .iter()
                .filter(|item| item.item_id() != &cid)
                .cloned()
                .collect();
            let mut target_items: Vec<TrackItem> = target_track.items().to_vec();
            target_items.push(TrackItem::Clip(moved));
            updates.push((source_tid.clone(), Arc::from(source_items)));
            updates.push((tid.clone(), Arc::from(target_items)));
        }
        let plan = plan_anchor_reconciliation(snapshot, &updates, None, policy)?;
        self.commit_anchor_plan("move_clip_free", plan)
    }

    pub fn trim_clip_free(
        &mut self,
        clip_id: &str,
        start_flicks: f64,
        duration_flicks: f64,
        source_in_flicks: f64,
        policy_code: u32,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let cid = ClipId::try_new(clip_id)?;
        let start = f64_to_non_neg_flicks(start_flicks)?;
        let duration = f64_to_dur_flicks(duration_flicks)?;
        let source_in = f64_to_non_neg_flicks(source_in_flicks)?;
        let policy = code_to_orphan_policy(policy_code)?;
        let snapshot = self.history.committed_snapshot();
        let (track_id, clip) = Self::find_clip_parts(snapshot, &cid)?;
        let track = snapshot.track(track_id).ok_or(StoreError::TrackNotFound)?;
        if track.kind() == TrackKind::Main {
            return Err(KernelAbiError::invalid(
                "trim_clip_free only supports non-Main tracks; use ripple_trim for Main",
            ));
        }
        let payload = clip
            .payload()
            .with_source_in_flicks(source_in)
            .unwrap_or_else(|| clip.payload().clone());
        let anchor = if start == clip.start_flicks() {
            clip.anchor().cloned()
        } else {
            None
        };
        let updated = Clip::try_new(clip.clip_id().clone(), start, duration, payload, anchor)?
            .with_creative(clip.creative().clone());
        let Some(op) = compile_anchored_clip_update_op(snapshot, track_id, updated, policy)? else {
            return Ok(Vec::new());
        };
        self.commit_ops("trim_clip_free", vec![op])
    }

    pub fn split_clip_free(
        &mut self,
        clip_id: &str,
        split_at_flicks: f64,
        right_clip_id: &str,
        policy_code: u32,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let cid = ClipId::try_new(clip_id)?;
        let right_id = ClipId::try_new(right_clip_id)?;
        let split = f64_to_non_neg_flicks(split_at_flicks)?;
        let policy = code_to_orphan_policy(policy_code)?;
        let snapshot = self.history.committed_snapshot();
        let (track_id, clip) = Self::find_clip_parts(snapshot, &cid)?;
        let track = snapshot.track(track_id).ok_or(StoreError::TrackNotFound)?;
        if track.kind() == TrackKind::Main {
            return Err(KernelAbiError::invalid(
                "split_clip_free only supports non-Main tracks; use ripple_split for Main",
            ));
        }
        let start_i = clip.start_flicks().as_i64();
        let end_i = clip.end_flicks().as_i64();
        let split_i = split.as_i64();
        if split_i <= start_i || split_i >= end_i {
            return Err(KernelAbiError::invalid(
                "split_at_flicks must lie strictly inside the clip",
            ));
        }
        let left_dur = (split_i - start_i)
            .checked_abs()
            .ok_or(StoreError::TimeOverflow)?;
        let right_dur = (end_i - split_i)
            .checked_abs()
            .ok_or(StoreError::TimeOverflow)?;
        let left_duration = f64_to_dur_flicks(left_dur as f64)?;
        let right_duration = f64_to_dur_flicks(right_dur as f64)?;
        let right_source_in = right_split_source_in(clip, left_dur)?;
        let right_payload = right_split_payload(clip, right_source_in);
        let left = Clip::try_new(
            clip.clip_id().clone(),
            clip.start_flicks(),
            left_duration,
            clip.payload().clone(),
            clip.anchor().cloned(),
        )?;
        let right = Clip::try_new(right_id.clone(), split, right_duration, right_payload, None)?;
        let next_items = splice_split_items(track.items(), &cid, &left, &right);
        let primary = [(track_id.clone(), Arc::from(next_items))];
        let split_record = SplitRecord {
            original_clip_id: clip.clip_id().clone(),
            right_clip_id: right_id,
            split_at_flicks: split,
            right_source_in_flicks: right_source_in,
        };
        let plan = plan_anchor_reconciliation(snapshot, &primary, Some(&split_record), policy)?;
        self.commit_anchor_plan("split_clip_free", plan)
    }

    pub fn remove_clip_free(
        &mut self,
        clip_id: &str,
        policy_code: u32,
    ) -> Result<Vec<u8>, KernelAbiError> {
        let cid = ClipId::try_new(clip_id)?;
        let policy = code_to_orphan_policy(policy_code)?;
        let snapshot = self.history.committed_snapshot();
        let (track_id, _) = Self::find_clip_parts(snapshot, &cid)?;
        let track = snapshot.track(track_id).ok_or(StoreError::TrackNotFound)?;
        if track.kind() == TrackKind::Main {
            return Err(KernelAbiError::invalid(
                "remove_clip_free only supports non-Main tracks; use replace_clip_with_gap for Main lift",
            ));
        }
        let Some(op) = compile_anchored_clip_delete_op(snapshot, track_id, &cid, policy)? else {
            return Ok(Vec::new());
        };
        self.commit_ops("remove_clip_free", vec![op])
    }
}

fn right_split_source_in(
    clip: &Clip,
    left_dur_flicks: i64,
) -> Result<Option<NonNegativeFlicks>, KernelAbiError> {
    let Some(src_in) = clip.payload().source_in_flicks() else {
        return Ok(None);
    };
    let speed = clip.speed().map_or(1.0, SpeedMultiplier::as_f64);
    let delta = if (speed - 1.0).abs() == 0.0 {
        left_dur_flicks
    } else {
        let scaled = ((left_dur_flicks as f64) * speed).round();
        if !scaled.is_finite() || scaled < 0.0 || scaled > MAX_JS_INT53 as f64 {
            return Err(StoreError::TimeOverflow.into());
        }
        scaled as i64
    };
    let total = src_in
        .as_i64()
        .checked_add(delta)
        .ok_or(StoreError::TimeOverflow)?;
    if total > MAX_JS_INT53 {
        return Err(StoreError::TimeOverflow.into());
    }
    Ok(Some(
        NonNegativeFlicks::try_new(total).map_err(|_| StoreError::TimeOverflow)?,
    ))
}

fn right_split_payload(clip: &Clip, right_source_in: Option<NonNegativeFlicks>) -> MediaPayload {
    match right_source_in {
        Some(src) => clip
            .payload()
            .with_source_in_flicks(src)
            .unwrap_or_else(|| clip.payload().clone()),
        None => clip.payload().clone(),
    }
}

fn splice_split_items(
    items: &[TrackItem],
    cid: &ClipId,
    left: &Clip,
    right: &Clip,
) -> Vec<TrackItem> {
    let mut next_items: Vec<TrackItem> = Vec::with_capacity(items.len() + 1);
    for item in items {
        if item.item_id() == cid {
            next_items.push(TrackItem::Clip(left.clone()));
            next_items.push(TrackItem::Clip(right.clone()));
        } else {
            next_items.push(item.clone());
        }
    }
    next_items
}
