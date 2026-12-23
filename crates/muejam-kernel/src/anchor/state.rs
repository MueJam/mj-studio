use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use crate::model::{Clip, ClipId, MAX_ANCHOR_DEPTH, StoreError, TrackId, TrackItem, TrackKind};
use crate::store::TimelineSnapshot;
use crate::time::NonNegativeFlicks;

use super::{AnchorError, OrphanReason};

pub(crate) struct WorkingTrack {
    pub(crate) track_id: TrackId,
    pub(crate) kind: TrackKind,
    pub(crate) locked: bool,
    pub(crate) items: Vec<Option<TrackItem>>,
    pub(crate) initial_slots: Vec<Option<InitialSlot>>,
}

pub(crate) struct InitialSlot {
    pub(crate) clip_id: ClipId,
    pub(crate) start_flicks: NonNegativeFlicks,
}

pub(crate) struct ReanchorMeta {
    pub(crate) old_parent_clip_id: ClipId,
    pub(crate) new_parent_clip_id: ClipId,
    pub(crate) new_source_pts_flicks: NonNegativeFlicks,
}

pub(crate) struct WorkingState {
    pub(crate) tracks: Vec<WorkingTrack>,
    pub(crate) clip_locations: HashMap<ClipId, (usize, usize)>,
    pub(crate) reanchored: HashMap<ClipId, ReanchorMeta>,
    pub(crate) orphan_detached: HashMap<ClipId, OrphanReason>,
    pub(crate) orphan_deleted: HashMap<ClipId, OrphanReason>,
}

pub(crate) fn clip_at(state: &WorkingState, t_idx: usize, s_idx: usize) -> Option<&Clip> {
    state.tracks[t_idx].items[s_idx]
        .as_ref()
        .and_then(TrackItem::as_clip)
}

pub(crate) fn build_working_state(
    before: &TimelineSnapshot,
    primary_updates: &[(TrackId, Arc<[TrackItem]>)],
) -> Result<WorkingState, AnchorError> {
    let mut primary_by_idx: HashMap<usize, &Arc<[TrackItem]>> =
        HashMap::with_capacity(primary_updates.len());
    for (tid, items) in primary_updates {
        let idx = before
            .tracks()
            .iter()
            .position(|t| t.track_id() == tid)
            .ok_or(AnchorError::Store(StoreError::TrackNotFound))?;
        if before.tracks()[idx].locked() {
            return Err(AnchorError::Store(StoreError::TrackLocked));
        }
        if primary_by_idx.insert(idx, items).is_some() {
            return Err(AnchorError::Store(StoreError::DuplicateBatchTrackId));
        }
    }

    let mut tracks = Vec::with_capacity(before.track_count());
    let mut seen_item_ids: HashSet<ClipId> = HashSet::with_capacity(before.total_item_count());
    let mut clip_locations: HashMap<ClipId, (usize, usize)> =
        HashMap::with_capacity(before.total_item_count());

    for (t_idx, track) in before.tracks().iter().enumerate() {
        let src: &[TrackItem] = primary_by_idx
            .get(&t_idx)
            .map_or_else(|| track.items(), |u| u.as_ref());
        let mut items = Vec::with_capacity(src.len());
        let mut initial_slots = Vec::with_capacity(src.len());
        for (s_idx, item) in src.iter().enumerate() {
            if !seen_item_ids.insert(item.item_id().clone()) {
                return Err(AnchorError::Store(StoreError::DuplicateItemId));
            }
            if let TrackItem::Clip(clip) = item {
                clip_locations.insert(clip.clip_id().clone(), (t_idx, s_idx));
                initial_slots.push(Some(InitialSlot {
                    clip_id: clip.clip_id().clone(),
                    start_flicks: clip.start_flicks(),
                }));
            } else {
                initial_slots.push(None);
            }
            items.push(Some(item.clone()));
        }
        tracks.push(WorkingTrack {
            track_id: track.track_id().clone(),
            kind: track.kind(),
            locked: track.locked(),
            items,
            initial_slots,
        });
    }

    Ok(WorkingState {
        tracks,
        clip_locations,
        reanchored: HashMap::new(),
        orphan_detached: HashMap::new(),
        orphan_deleted: HashMap::new(),
    })
}

fn validate_chain(
    state: &WorkingState,
    origin_id: &ClipId,
    first_parent_id: &ClipId,
    allow_dangling: bool,
) -> Result<(), AnchorError> {
    if first_parent_id == origin_id {
        return Err(AnchorError::Store(StoreError::SelfAnchor));
    }
    let mut visited: [&str; MAX_ANCHOR_DEPTH + 1] = [""; MAX_ANCHOR_DEPTH + 1];
    visited[0] = origin_id.as_str();
    let mut visited_len = 1usize;
    let mut cursor = first_parent_id;

    for hop in 1..=MAX_ANCHOR_DEPTH {
        if visited[..visited_len].contains(&cursor.as_str()) {
            return Err(AnchorError::Store(StoreError::AnchorCycleOrDepthExceeded {
                max_depth: MAX_ANCHOR_DEPTH,
            }));
        }
        let Some(&(pt, ps)) = state.clip_locations.get(cursor) else {
            return if allow_dangling {
                Ok(())
            } else {
                Err(AnchorError::Store(StoreError::DanglingAnchorTarget))
            };
        };
        let Some(parent_clip) = clip_at(state, pt, ps) else {
            return Err(AnchorError::Store(StoreError::DanglingAnchorTarget));
        };
        let Some(next_anchor) = parent_clip.anchor() else {
            return Ok(());
        };
        visited[hop] = cursor.as_str();
        visited_len = hop + 1;
        cursor = next_anchor.parent_clip_id();
    }

    if state.clip_locations.contains_key(cursor) {
        return Err(AnchorError::Store(StoreError::AnchorCycleOrDepthExceeded {
            max_depth: MAX_ANCHOR_DEPTH,
        }));
    }
    if allow_dangling {
        Ok(())
    } else {
        Err(AnchorError::Store(StoreError::DanglingAnchorTarget))
    }
}

pub(crate) fn validate_anchor_dag(
    state: &WorkingState,
    allow_dangling: bool,
) -> Result<(), AnchorError> {
    for track in &state.tracks {
        for slot in &track.items {
            let Some(TrackItem::Clip(clip)) = slot else {
                continue;
            };
            let Some(anchor) = clip.anchor() else {
                continue;
            };
            if track.kind == TrackKind::Main {
                return Err(AnchorError::Store(StoreError::AnchorNotAllowedOnMainTrack));
            }
            validate_chain(
                state,
                clip.clip_id(),
                anchor.parent_clip_id(),
                allow_dangling,
            )?;
        }
    }
    Ok(())
}
