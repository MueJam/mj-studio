use std::sync::Arc;

use crate::model::{
    Clip, ContentAnchor, MAX_ANCHOR_DEPTH, OrphanAnchorPolicy, StoreError, TrackId, TrackItem,
    TrackKind,
};
use crate::ripple::SplitRecord;
use crate::store::TimelineSnapshot;

use super::eval::{evaluate_anchor_start, resolve_split_handoff};
use super::state::{ReanchorMeta, WorkingState, build_working_state, clip_at, validate_anchor_dag};
use super::{
    AnchorError, AnchorEval, AnchorReconciliationPlan, AnchorResolutionAction, OrphanReason,
};

fn handoff_slot_if_matching(
    state: &mut WorkingState,
    t_idx: usize,
    s_idx: usize,
    pre_split_parent: &Clip,
    left_clip: &Clip,
    right_clip: &Clip,
    sr: &SplitRecord,
) -> Result<(), AnchorError> {
    let Some(clip) = clip_at(state, t_idx, s_idx).cloned() else {
        return Ok(());
    };
    let Some(anchor) = clip.anchor() else {
        return Ok(());
    };
    if anchor.parent_clip_id() != &sr.original_clip_id {
        return Ok(());
    }
    let Some(handoff) = resolve_split_handoff(
        pre_split_parent,
        left_clip,
        right_clip,
        sr,
        anchor.source_pts_flicks(),
        clip.start_flicks(),
    )?
    else {
        return Ok(());
    };
    if state.tracks[t_idx].locked {
        return Err(AnchorError::Store(StoreError::TrackLocked));
    }
    let cid = clip.clip_id().clone();
    let updated = clip.with_anchor(Some(ContentAnchor::new(
        handoff.new_parent_clip_id.clone(),
        handoff.new_source_pts_flicks,
    )));
    state.tracks[t_idx].items[s_idx] = Some(TrackItem::Clip(updated));
    state.reanchored.insert(
        cid,
        ReanchorMeta {
            old_parent_clip_id: sr.original_clip_id.clone(),
            new_parent_clip_id: handoff.new_parent_clip_id,
            new_source_pts_flicks: handoff.new_source_pts_flicks,
        },
    );
    Ok(())
}

fn apply_split_handoff_pass(
    before: &TimelineSnapshot,
    state: &mut WorkingState,
    split_record: Option<&SplitRecord>,
) -> Result<(), AnchorError> {
    let Some(sr) = split_record else {
        return Ok(());
    };
    let Some((_, pre_item)) = before.find_item(&sr.original_clip_id) else {
        return Ok(());
    };
    let Some(pre_split_parent) = pre_item.as_clip() else {
        return Ok(());
    };
    let (Some((lt, ls)), Some((rt, rs))) = (
        state.clip_locations.get(&sr.original_clip_id).copied(),
        state.clip_locations.get(&sr.right_clip_id).copied(),
    ) else {
        return Ok(());
    };
    let (Some(left_clip), Some(right_clip)) = (
        clip_at(state, lt, ls).cloned(),
        clip_at(state, rt, rs).cloned(),
    ) else {
        return Ok(());
    };

    for t_idx in 0..state.tracks.len() {
        let slot_count = state.tracks[t_idx].items.len();
        for s_idx in 0..slot_count {
            handoff_slot_if_matching(
                state,
                t_idx,
                s_idx,
                pre_split_parent,
                &left_clip,
                &right_clip,
                sr,
            )?;
        }
    }
    Ok(())
}

fn apply_orphan_policy(
    state: &mut WorkingState,
    t_idx: usize,
    s_idx: usize,
    reason: OrphanReason,
    policy: OrphanAnchorPolicy,
) -> Result<(), AnchorError> {
    if state.tracks[t_idx].locked {
        return Err(AnchorError::Store(StoreError::TrackLocked));
    }
    let Some(clip) = clip_at(state, t_idx, s_idx).cloned() else {
        return Ok(());
    };
    let cid = clip.clip_id().clone();
    match policy {
        OrphanAnchorPolicy::Detach => {
            state.tracks[t_idx].items[s_idx] = Some(TrackItem::Clip(clip.with_anchor(None)));
            state.orphan_detached.insert(cid, reason);
        }
        OrphanAnchorPolicy::CascadeDelete => {
            state.tracks[t_idx].items[s_idx] = None;
            state.clip_locations.remove(&cid);
            state.orphan_deleted.insert(cid, reason);
        }
    }
    Ok(())
}

fn run_single_fixpoint_pass(
    state: &mut WorkingState,
    policy: OrphanAnchorPolicy,
) -> Result<bool, AnchorError> {
    let mut pass_changed = false;
    for t_idx in 0..state.tracks.len() {
        let slot_count = state.tracks[t_idx].items.len();
        for s_idx in 0..slot_count {
            let Some(clip) = clip_at(state, t_idx, s_idx).cloned() else {
                continue;
            };
            let Some(anchor) = clip.anchor() else {
                continue;
            };
            let Some((pt, ps)) = state.clip_locations.get(anchor.parent_clip_id()).copied() else {
                apply_orphan_policy(state, t_idx, s_idx, OrphanReason::ParentDeleted, policy)?;
                pass_changed = true;
                continue;
            };
            let Some(parent) = clip_at(state, pt, ps) else {
                apply_orphan_policy(state, t_idx, s_idx, OrphanReason::ParentDeleted, policy)?;
                pass_changed = true;
                continue;
            };
            match evaluate_anchor_start(parent, anchor.source_pts_flicks())? {
                AnchorEval::Orphaned { reason } => {
                    apply_orphan_policy(state, t_idx, s_idx, reason, policy)?;
                    pass_changed = true;
                }
                AnchorEval::InSync { start_flicks } => {
                    if start_flicks != clip.start_flicks() {
                        if state.tracks[t_idx].locked {
                            return Err(AnchorError::Store(StoreError::TrackLocked));
                        }
                        let moved = clip.with_timing(start_flicks, clip.duration_flicks())?;
                        state.tracks[t_idx].items[s_idx] = Some(TrackItem::Clip(moved));
                        pass_changed = true;
                    }
                }
            }
        }
    }
    Ok(pass_changed)
}

fn run_bounded_fixpoint(
    state: &mut WorkingState,
    policy: OrphanAnchorPolicy,
) -> Result<(), AnchorError> {
    for _pass in 0..=MAX_ANCHOR_DEPTH {
        if !run_single_fixpoint_pass(state, policy)? {
            return Ok(());
        }
    }
    Err(AnchorError::Store(StoreError::AnchorCycleOrDepthExceeded {
        max_depth: MAX_ANCHOR_DEPTH,
    }))
}

fn collect_actions(state: &WorkingState, changed_tracks: &[bool]) -> Vec<AnchorResolutionAction> {
    let mut actions = Vec::new();
    for (t_idx, track) in state.tracks.iter().enumerate() {
        if !changed_tracks[t_idx] {
            continue;
        }
        for (s_idx, initial_opt) in track.initial_slots.iter().enumerate() {
            let Some(initial) = initial_opt else {
                continue;
            };
            if let Some(&reason) = state.orphan_deleted.get(&initial.clip_id) {
                actions.push(AnchorResolutionAction::CascadeDeleted {
                    track_id: track.track_id.clone(),
                    clip_id: initial.clip_id.clone(),
                    reason,
                });
                continue;
            }
            let Some(TrackItem::Clip(final_clip)) = track.items[s_idx].as_ref() else {
                continue;
            };
            if let Some(&reason) = state.orphan_detached.get(&initial.clip_id) {
                actions.push(AnchorResolutionAction::Detached {
                    track_id: track.track_id.clone(),
                    clip_id: initial.clip_id.clone(),
                    preserved_start_flicks: final_clip.start_flicks(),
                    reason,
                });
            } else if let Some(meta) = state.reanchored.get(&initial.clip_id) {
                actions.push(AnchorResolutionAction::ReanchoredOnSplit {
                    track_id: track.track_id.clone(),
                    clip_id: initial.clip_id.clone(),
                    old_parent_clip_id: meta.old_parent_clip_id.clone(),
                    new_parent_clip_id: meta.new_parent_clip_id.clone(),
                    new_source_pts_flicks: meta.new_source_pts_flicks,
                    new_start_flicks: final_clip.start_flicks(),
                });
            } else if final_clip.start_flicks() != initial.start_flicks {
                actions.push(AnchorResolutionAction::Synced {
                    track_id: track.track_id.clone(),
                    clip_id: initial.clip_id.clone(),
                    old_start_flicks: initial.start_flicks,
                    new_start_flicks: final_clip.start_flicks(),
                });
            }
        }
    }
    actions
}

fn finalize_plan(
    before: &TimelineSnapshot,
    state: WorkingState,
) -> Result<AnchorReconciliationPlan, AnchorError> {
    validate_anchor_dag(&state, false)?;
    let mut changed_tracks = vec![false; state.tracks.len()];
    let mut track_updates = Vec::new();
    for (t_idx, track) in state.tracks.iter().enumerate() {
        let mut compacted: Vec<TrackItem> = track.items.iter().flatten().cloned().collect();
        if track.kind != TrackKind::Main {
            compacted.sort_by(|a, b| {
                a.start_flicks()
                    .cmp(&b.start_flicks())
                    .then_with(|| a.item_id().as_str().cmp(b.item_id().as_str()))
            });
        }
        if compacted.as_slice() != before.tracks()[t_idx].items() {
            changed_tracks[t_idx] = true;
            track_updates.push((track.track_id.clone(), Arc::from(compacted)));
        }
    }
    let actions = collect_actions(&state, &changed_tracks);
    Ok(AnchorReconciliationPlan {
        track_updates,
        actions,
    })
}

/// Plans bounded iterative Eq. (3) anchor reconciliation over `before` + `primary_updates`.
pub fn plan_anchor_reconciliation(
    before: &TimelineSnapshot,
    primary_updates: &[(TrackId, Arc<[TrackItem]>)],
    split_record: Option<&SplitRecord>,
    policy: OrphanAnchorPolicy,
) -> Result<AnchorReconciliationPlan, AnchorError> {
    let mut state = build_working_state(before, primary_updates)?;
    validate_anchor_dag(&state, true)?;
    apply_split_handoff_pass(before, &mut state, split_record)?;
    run_bounded_fixpoint(&mut state, policy)?;
    finalize_plan(before, state)
}
