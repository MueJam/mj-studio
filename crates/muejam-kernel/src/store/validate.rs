use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use crate::model::{
    Clip, MAX_ANCHOR_DEPTH, MAX_CLIPS_PER_TRACK, MAX_TOTAL_CLIPS, MAX_TRACKS, StoreError, Track,
    TrackItem, TrackKind,
};
use crate::time::NonNegativeFlicks;

/// Validates per-track item bounds, media bindings, `Gap` rules, and magnetic `Main` contiguity.
pub(crate) fn validate_track_items(kind: TrackKind, items: &[TrackItem]) -> Result<(), StoreError> {
    if items.len() > MAX_CLIPS_PER_TRACK {
        return Err(StoreError::MaxClipsPerTrackExceeded {
            max: MAX_CLIPS_PER_TRACK,
        });
    }
    let mut expected_main_start = NonNegativeFlicks::ZERO;
    for item in items {
        validate_single_item_on_track(kind, item)?;
        if kind == TrackKind::Main {
            if item.start_flicks() != expected_main_start {
                return Err(StoreError::MagneticTrackNotContiguous);
            }
            expected_main_start = item.end_flicks();
        }
    }
    Ok(())
}

pub(crate) fn validate_single_item_on_track(
    kind: TrackKind,
    item: &TrackItem,
) -> Result<(), StoreError> {
    match item {
        TrackItem::Gap(_) => {
            if kind != TrackKind::Main {
                return Err(StoreError::GapNotAllowedOnTrack { track_kind: kind });
            }
        }
        TrackItem::Clip(clip) => {
            if !clip.payload().is_allowed_on_track(kind) {
                return Err(StoreError::InvalidMediaTrackBinding {
                    track_kind: kind,
                    media_kind: clip.media_kind(),
                });
            }
            if kind == TrackKind::Main && clip.anchor().is_some() {
                return Err(StoreError::AnchorNotAllowedOnMainTrack);
            }
        }
    }
    Ok(())
}

/// Canonicalizes non-`Main` tracks by `(start_flicks, item_id)` for `T-003`/`T-004` determinism.
pub(crate) fn canonicalize_track_items(kind: TrackKind, items: &mut [TrackItem]) {
    if kind != TrackKind::Main {
        items.sort_by(|a, b| {
            a.start_flicks()
                .cmp(&b.start_flicks())
                .then_with(|| a.item_id().as_str().cmp(b.item_id().as_str()))
        });
    }
}

/// Validates global track/item caps, single `Main` track, unique track IDs, and unique item IDs.
pub(crate) fn validate_global_caps_and_ids(tracks: &[Arc<Track>]) -> Result<usize, StoreError> {
    if tracks.len() > MAX_TRACKS {
        return Err(StoreError::MaxTracksExceeded { max: MAX_TRACKS });
    }
    let mut total_items = 0usize;
    let mut seen_main = false;
    let mut seen_tracks: HashSet<&str> = HashSet::with_capacity(tracks.len());
    for track in tracks {
        if track.kind() == TrackKind::Main {
            if seen_main {
                return Err(StoreError::DuplicateMainTrack);
            }
            seen_main = true;
        }
        if !seen_tracks.insert(track.track_id().as_str()) {
            return Err(StoreError::DuplicateTrackId);
        }
        total_items =
            total_items
                .checked_add(track.len())
                .ok_or(StoreError::MaxTotalClipsExceeded {
                    max: MAX_TOTAL_CLIPS,
                })?;
        if total_items > MAX_TOTAL_CLIPS {
            return Err(StoreError::MaxTotalClipsExceeded {
                max: MAX_TOTAL_CLIPS,
            });
        }
    }
    let mut seen_items: HashSet<&str> = HashSet::with_capacity(total_items);
    for track in tracks {
        for item in track.items() {
            if !seen_items.insert(item.item_id().as_str()) {
                return Err(StoreError::DuplicateItemId);
            }
        }
    }
    Ok(total_items)
}

/// Full-snapshot iterative anchor validator (`A -> B` is depth 1; `<= MAX_ANCHOR_DEPTH` hops; zero recursion).
pub(crate) fn validate_all_anchors(
    tracks: &[Arc<Track>],
    total_items: usize,
) -> Result<(), StoreError> {
    let mut clips_by_id: HashMap<&str, (TrackKind, &Clip)> = HashMap::with_capacity(total_items);
    for track in tracks {
        let kind = track.kind();
        for item in track.items() {
            if let TrackItem::Clip(clip) = item {
                clips_by_id.insert(clip.clip_id().as_str(), (kind, clip));
            }
        }
    }
    for track in tracks {
        let kind = track.kind();
        for item in track.items() {
            let TrackItem::Clip(clip) = item else {
                continue;
            };
            let Some(anchor) = clip.anchor() else {
                continue;
            };
            if kind == TrackKind::Main {
                return Err(StoreError::AnchorNotAllowedOnMainTrack);
            }
            validate_anchor_chain(
                clip.clip_id().as_str(),
                anchor.parent_clip_id().as_str(),
                &clips_by_id,
            )?;
        }
    }
    Ok(())
}

fn validate_anchor_chain<'a>(
    origin_id: &'a str,
    first_parent_id: &'a str,
    clips_by_id: &HashMap<&'a str, (TrackKind, &'a Clip)>,
) -> Result<(), StoreError> {
    if first_parent_id == origin_id {
        return Err(StoreError::SelfAnchor);
    }
    let mut visited: [&str; MAX_ANCHOR_DEPTH + 1] = [""; MAX_ANCHOR_DEPTH + 1];
    visited[0] = origin_id;
    let mut visited_len = 1usize;
    let mut cursor = first_parent_id;

    for hop in 1..=MAX_ANCHOR_DEPTH {
        if visited[..visited_len].contains(&cursor) {
            return Err(StoreError::AnchorCycleOrDepthExceeded {
                max_depth: MAX_ANCHOR_DEPTH,
            });
        }
        let &(_, parent_clip) = clips_by_id
            .get(cursor)
            .ok_or(StoreError::DanglingAnchorTarget)?;
        let Some(next_anchor) = parent_clip.anchor() else {
            return Ok(());
        };
        visited[hop] = cursor;
        visited_len = hop + 1;
        cursor = next_anchor.parent_clip_id().as_str();
    }

    // `cursor` still has a parent after `MAX_ANCHOR_DEPTH` hops: either dangling or depth > MAX_ANCHOR_DEPTH / cycle.
    if !clips_by_id.contains_key(cursor) {
        return Err(StoreError::DanglingAnchorTarget);
    }
    Err(StoreError::AnchorCycleOrDepthExceeded {
        max_depth: MAX_ANCHOR_DEPTH,
    })
}
