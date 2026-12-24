use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use crate::model::ids::validate_bounded_name;
use crate::model::{
    Clip, ClipId, Gap, MAX_CLIPS_PER_TRACK, MAX_TOTAL_CLIPS, MAX_TRACKS, StoreError, Track,
    TrackId, TrackItem, TrackKind,
};

use super::TimelineSnapshot;
use super::validate::{
    canonicalize_track_items, validate_all_anchors, validate_global_caps_and_ids,
    validate_single_item_on_track, validate_track_items,
};

impl TimelineSnapshot {
    fn next_rev(&self) -> Result<u64, StoreError> {
        self.snapshot_rev
            .checked_add(1)
            .ok_or(StoreError::RevisionOverflow)
    }

    fn track_index(&self, track_id: &TrackId) -> Result<usize, StoreError> {
        self.tracks
            .iter()
            .position(|t| t.track_id() == track_id)
            .ok_or(StoreError::TrackNotFound)
    }

    fn require_unlocked_track(
        &self,
        track_id: &TrackId,
    ) -> Result<(usize, &Arc<Track>), StoreError> {
        let idx = self.track_index(track_id)?;
        let track = &self.tracks[idx];
        if track.locked() {
            return Err(StoreError::TrackLocked);
        }
        Ok((idx, track))
    }

    fn rebuild_single_track(
        &self,
        idx: usize,
        items: Vec<TrackItem>,
        next_rev: u64,
    ) -> Result<Self, StoreError> {
        let old = &self.tracks[idx];
        let mut next_items = items;
        canonicalize_track_items(old.kind(), &mut next_items);
        validate_track_items(old.kind(), &next_items)?;

        let new_track = Arc::new(Track::from_validated(
            old.track_id().clone(),
            old.kind(),
            old.name_arc(),
            old.muted(),
            old.locked(),
            old.hidden(),
            next_rev,
            Arc::from(next_items),
        ));
        let mut next_tracks: Vec<Arc<Track>> = self.tracks.iter().map(Arc::clone).collect();
        next_tracks[idx] = new_track;

        let total_items = validate_global_caps_and_ids(&next_tracks)?;
        validate_all_anchors(&next_tracks, total_items)?;
        Ok(Self::from_validated(
            next_rev,
            self.config,
            Arc::from(next_tracks),
            total_items,
        ))
    }

    /// Adds a new empty track, enforcing `MAX_TRACKS`, unique `TrackId`, and single `Main` track.
    pub fn add_track(
        &self,
        track_id: TrackId,
        kind: TrackKind,
        name: &str,
    ) -> Result<Self, StoreError> {
        if self.tracks.len() >= MAX_TRACKS {
            return Err(StoreError::MaxTracksExceeded { max: MAX_TRACKS });
        }
        if kind == TrackKind::Main && self.main_track().is_some() {
            return Err(StoreError::DuplicateMainTrack);
        }
        if self.track(&track_id).is_some() {
            return Err(StoreError::DuplicateTrackId);
        }
        let name = validate_bounded_name(name)?;
        let next_rev = self.next_rev()?;
        let new_track = Arc::new(Track::from_validated(
            track_id,
            kind,
            name,
            false,
            false,
            false,
            next_rev,
            Arc::from([]),
        ));
        let mut next_tracks: Vec<Arc<Track>> = Vec::with_capacity(self.tracks.len() + 1);
        next_tracks.extend(self.tracks.iter().map(Arc::clone));
        next_tracks.push(new_track);
        Ok(Self::from_validated(
            next_rev,
            self.config,
            Arc::from(next_tracks),
            self.total_items,
        ))
    }

    /// Updates track `muted`, `locked` and/or `hidden` flags (permits unlocking a locked track).
    pub fn set_track_state(
        &self,
        track_id: &TrackId,
        muted: Option<bool>,
        locked: Option<bool>,
        hidden: Option<bool>,
    ) -> Result<Self, StoreError> {
        let idx = self.track_index(track_id)?;
        let old = &self.tracks[idx];
        let next_muted = muted.unwrap_or(old.muted());
        let next_locked = locked.unwrap_or(old.locked());
        let next_hidden = hidden.unwrap_or(old.hidden());
        if next_muted == old.muted() && next_locked == old.locked() && next_hidden == old.hidden() {
            return Ok(self.clone());
        }
        let next_rev = self.next_rev()?;
        let updated = Arc::new(Track::from_validated(
            old.track_id().clone(),
            old.kind(),
            old.name_arc(),
            next_muted,
            next_locked,
            next_hidden,
            next_rev,
            old.items_arc(),
        ));
        let mut next_tracks: Vec<Arc<Track>> = self.tracks.iter().map(Arc::clone).collect();
        next_tracks[idx] = updated;
        Ok(Self::from_validated(
            next_rev,
            self.config,
            Arc::from(next_tracks),
            self.total_items,
        ))
    }

    /// Removes an unlocked track if no external clips hold `ContentAnchor` references into it.
    pub fn remove_track(&self, track_id: &TrackId) -> Result<Self, StoreError> {
        let (idx, _) = self.require_unlocked_track(track_id)?;
        let next_rev = self.next_rev()?;
        let mut next_tracks: Vec<Arc<Track>> = Vec::with_capacity(self.tracks.len() - 1);
        for (i, track) in self.tracks.iter().enumerate() {
            if i != idx {
                next_tracks.push(Arc::clone(track));
            }
        }
        let total_items = validate_global_caps_and_ids(&next_tracks)?;
        validate_all_anchors(&next_tracks, total_items)?;
        Ok(Self::from_validated(
            next_rev,
            self.config,
            Arc::from(next_tracks),
            total_items,
        ))
    }

    /// Inserts a validated `Clip` onto `track_id`, enforcing bindings, caps, contiguity, and anchors.
    pub fn insert_clip(&self, track_id: &TrackId, clip: Clip) -> Result<Self, StoreError> {
        let (idx, track) = self.require_unlocked_track(track_id)?;
        if track.len() >= MAX_CLIPS_PER_TRACK {
            return Err(StoreError::MaxClipsPerTrackExceeded {
                max: MAX_CLIPS_PER_TRACK,
            });
        }
        if self.total_items >= MAX_TOTAL_CLIPS {
            return Err(StoreError::MaxTotalClipsExceeded {
                max: MAX_TOTAL_CLIPS,
            });
        }
        let item = TrackItem::Clip(clip);
        validate_single_item_on_track(track.kind(), &item)?;
        if track.kind() == TrackKind::Main && item.start_flicks() != track.end_flicks() {
            return Err(StoreError::MagneticTrackNotContiguous);
        }
        if self.find_item(item.item_id()).is_some() {
            return Err(StoreError::DuplicateItemId);
        }
        let next_rev = self.next_rev()?;
        let mut next_items: Vec<TrackItem> = Vec::with_capacity(track.len() + 1);
        next_items.extend_from_slice(track.items());
        next_items.push(item);
        self.rebuild_single_track(idx, next_items, next_rev)
    }

    /// Appends an explicit `Gap` item strictly onto the magnetic `Main` track.
    pub fn insert_gap(&self, track_id: &TrackId, gap: Gap) -> Result<Self, StoreError> {
        let (idx, track) = self.require_unlocked_track(track_id)?;
        if track.kind() != TrackKind::Main {
            return Err(StoreError::GapNotAllowedOnTrack {
                track_kind: track.kind(),
            });
        }
        if track.len() >= MAX_CLIPS_PER_TRACK {
            return Err(StoreError::MaxClipsPerTrackExceeded {
                max: MAX_CLIPS_PER_TRACK,
            });
        }
        if self.total_items >= MAX_TOTAL_CLIPS {
            return Err(StoreError::MaxTotalClipsExceeded {
                max: MAX_TOTAL_CLIPS,
            });
        }
        if gap.start_flicks() != track.end_flicks() {
            return Err(StoreError::MagneticTrackNotContiguous);
        }
        if self.find_item(gap.gap_id()).is_some() {
            return Err(StoreError::DuplicateItemId);
        }
        let next_rev = self.next_rev()?;
        let mut next_items: Vec<TrackItem> = Vec::with_capacity(track.len() + 1);
        next_items.extend_from_slice(track.items());
        next_items.push(TrackItem::Gap(gap));
        self.rebuild_single_track(idx, next_items, next_rev)
    }

    /// Updates an existing `Clip` in place (runs full-snapshot anchor cycle/depth verification).
    pub fn update_clip(&self, track_id: &TrackId, updated: Clip) -> Result<Self, StoreError> {
        let (idx, track) = self.require_unlocked_track(track_id)?;
        let pos = track
            .items()
            .iter()
            .position(|item| item.item_id() == updated.clip_id())
            .ok_or(StoreError::ItemNotFound)?;
        let existing = match &track.items()[pos] {
            TrackItem::Clip(c) => c,
            TrackItem::Gap(_) => return Err(StoreError::ExpectedClipFoundGap),
        };
        let item = TrackItem::Clip(updated);
        validate_single_item_on_track(track.kind(), &item)?;
        if track.kind() == TrackKind::Main
            && (item.start_flicks() != existing.start_flicks()
                || item.duration_flicks() != existing.duration_flicks())
        {
            return Err(StoreError::MagneticTrackNotContiguous);
        }
        let next_rev = self.next_rev()?;
        let mut next_items = track.items().to_vec();
        next_items[pos] = item;
        self.rebuild_single_track(idx, next_items, next_rev)
    }

    /// Replaces a `Clip` on `Main` with an explicit `Gap` of identical `[start, duration)`.
    pub fn replace_item_with_gap(
        &self,
        track_id: &TrackId,
        clip_id: &ClipId,
        gap_id: ClipId,
    ) -> Result<Self, StoreError> {
        let (idx, track) = self.require_unlocked_track(track_id)?;
        if track.kind() != TrackKind::Main {
            return Err(StoreError::GapNotAllowedOnTrack {
                track_kind: track.kind(),
            });
        }
        let pos = track
            .items()
            .iter()
            .position(|item| item.item_id() == clip_id)
            .ok_or(StoreError::ItemNotFound)?;
        let existing = match &track.items()[pos] {
            TrackItem::Clip(c) => c,
            TrackItem::Gap(_) => return Err(StoreError::ExpectedClipFoundGap),
        };
        // Reject gap_id == clip_id and any global collision before swapping.
        if self.find_item(&gap_id).is_some() {
            return Err(StoreError::DuplicateItemId);
        }
        let gap = Gap::try_new(gap_id, existing.start_flicks(), existing.duration_flicks())?;
        let next_rev = self.next_rev()?;
        let mut next_items = track.items().to_vec();
        next_items[pos] = TrackItem::Gap(gap);
        self.rebuild_single_track(idx, next_items, next_rev)
    }

    /// Removes an item (any item on non-`Main`; tail item only on magnetic `Main`).
    pub fn remove_item(&self, track_id: &TrackId, item_id: &ClipId) -> Result<Self, StoreError> {
        let (idx, track) = self.require_unlocked_track(track_id)?;
        let pos = track
            .items()
            .iter()
            .position(|item| item.item_id() == item_id)
            .ok_or(StoreError::ItemNotFound)?;
        if track.kind() == TrackKind::Main && pos + 1 != track.len() {
            return Err(StoreError::MagneticTrackNotContiguous);
        }
        let next_rev = self.next_rev()?;
        let mut next_items = Vec::with_capacity(track.len() - 1);
        next_items.extend_from_slice(&track.items()[..pos]);
        next_items.extend_from_slice(&track.items()[pos + 1..]);
        self.rebuild_single_track(idx, next_items, next_rev)
    }

    /// Atomically replaces all items on a single track (downstream seam for `T-005`).
    pub fn replace_track_items(
        &self,
        track_id: &TrackId,
        new_items: Vec<TrackItem>,
    ) -> Result<Self, StoreError> {
        let (idx, _) = self.require_unlocked_track(track_id)?;
        let next_rev = self.next_rev()?;
        self.rebuild_single_track(idx, new_items, next_rev)
    }

    /// Zero-clone `Arc<[TrackItem]>` single-track replacement for pre-packed magnetic tracks (`T-005`).
    pub(crate) fn replace_track_items_arc(
        &self,
        track_id: &TrackId,
        new_items: Arc<[TrackItem]>,
    ) -> Result<Self, StoreError> {
        let (idx, old) = self.require_unlocked_track(track_id)?;
        if old.kind() != TrackKind::Main {
            return self.replace_track_items(track_id, new_items.to_vec());
        }
        validate_track_items(old.kind(), &new_items)?;
        let next_rev = self.next_rev()?;
        let new_track = Arc::new(Track::from_validated(
            old.track_id().clone(),
            old.kind(),
            old.name_arc(),
            old.muted(),
            old.locked(),
            old.hidden(),
            next_rev,
            new_items,
        ));
        let mut next_tracks: Vec<Arc<Track>> = self.tracks.iter().map(Arc::clone).collect();
        next_tracks[idx] = new_track;
        let total_items = validate_global_caps_and_ids(&next_tracks)?;
        validate_all_anchors(&next_tracks, total_items)?;
        Ok(Self::from_validated(
            next_rev,
            self.config,
            Arc::from(next_tracks),
            total_items,
        ))
    }

    /// Atomically replaces items on 1+ tracks in one `snapshot_rev` (downstream seam for `T-005`/`T-006`).
    pub fn replace_tracks_batch(
        &self,
        updates: Vec<(TrackId, Vec<TrackItem>)>,
    ) -> Result<Self, StoreError> {
        if updates.is_empty() {
            return Ok(self.clone());
        }
        let next_rev = self.next_rev()?;
        let mut seen_batch: HashSet<&str> = HashSet::with_capacity(updates.len());
        let mut by_idx: HashMap<usize, Vec<TrackItem>> = HashMap::with_capacity(updates.len());
        for (tid, mut items) in updates {
            let (idx, track) = self.require_unlocked_track(&tid)?;
            if !seen_batch.insert(track.track_id().as_str()) {
                return Err(StoreError::DuplicateBatchTrackId);
            }
            canonicalize_track_items(track.kind(), &mut items);
            validate_track_items(track.kind(), &items)?;
            by_idx.insert(idx, items);
        }

        let mut next_tracks: Vec<Arc<Track>> = self.tracks.iter().map(Arc::clone).collect();
        for (idx, items) in by_idx {
            let old = &self.tracks[idx];
            next_tracks[idx] = Arc::new(Track::from_validated(
                old.track_id().clone(),
                old.kind(),
                old.name_arc(),
                old.muted(),
                old.locked(),
                old.hidden(),
                next_rev,
                Arc::from(items),
            ));
        }

        let total_items = validate_global_caps_and_ids(&next_tracks)?;
        validate_all_anchors(&next_tracks, total_items)?;
        Ok(Self::from_validated(
            next_rev,
            self.config,
            Arc::from(next_tracks),
            total_items,
        ))
    }
}
