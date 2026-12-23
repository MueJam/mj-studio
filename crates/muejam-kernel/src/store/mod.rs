mod ops;
mod validate;

use std::sync::Arc;

use crate::model::{ClipId, TimelineConfig, Track, TrackId, TrackItem, TrackKind};
use crate::time::NonNegativeFlicks;

/// Immutable structurally-shared timeline snapshot (`ADR-0003`, `REQ-TIM-02`).
///
/// Cloning is `O(1)` (single `Arc` refcount bump) for `T-003`'s 200-step undo ring;
/// mutating one track preserves `Arc::ptr_eq` and `track_rev` on every untouched track.
#[derive(Clone, Debug, PartialEq)]
pub struct TimelineSnapshot {
    pub(crate) snapshot_rev: u64,
    pub(crate) config: TimelineConfig,
    pub(crate) tracks: Arc<[Arc<Track>]>,
    pub(crate) total_items: usize,
}

impl TimelineSnapshot {
    #[must_use]
    pub fn new(config: TimelineConfig) -> Self {
        Self {
            snapshot_rev: 0,
            config,
            tracks: Arc::from([]),
            total_items: 0,
        }
    }

    pub(crate) fn from_validated(
        snapshot_rev: u64,
        config: TimelineConfig,
        tracks: Arc<[Arc<Track>]>,
        total_items: usize,
    ) -> Self {
        Self {
            snapshot_rev,
            config,
            tracks,
            total_items,
        }
    }

    #[must_use]
    pub const fn snapshot_rev(&self) -> u64 {
        self.snapshot_rev
    }

    #[must_use]
    pub const fn config(&self) -> &TimelineConfig {
        &self.config
    }

    #[must_use]
    pub fn tracks(&self) -> &[Arc<Track>] {
        &self.tracks
    }

    pub(crate) fn tracks_arc(&self) -> &Arc<[Arc<Track>]> {
        &self.tracks
    }

    #[must_use]
    pub fn track_count(&self) -> usize {
        self.tracks.len()
    }

    #[must_use]
    pub const fn total_item_count(&self) -> usize {
        self.total_items
    }

    /// Exact timeline duration in `O(tracks) <= 64` using cached `Track::end_flicks()`.
    #[must_use]
    pub fn duration_flicks(&self) -> NonNegativeFlicks {
        self.tracks
            .iter()
            .map(|t| t.end_flicks())
            .max()
            .unwrap_or(NonNegativeFlicks::ZERO)
    }

    #[must_use]
    pub fn track(&self, track_id: &TrackId) -> Option<&Arc<Track>> {
        self.tracks.iter().find(|t| t.track_id() == track_id)
    }

    #[must_use]
    pub fn main_track(&self) -> Option<&Arc<Track>> {
        self.tracks.iter().find(|t| t.kind() == TrackKind::Main)
    }

    pub fn tracks_by_kind(&self, kind: TrackKind) -> impl Iterator<Item = &Arc<Track>> {
        self.tracks.iter().filter(move |t| t.kind() == kind)
    }

    #[must_use]
    pub fn find_item(&self, item_id: &ClipId) -> Option<(&Arc<Track>, &TrackItem)> {
        for track in self.tracks.iter() {
            if let Some(item) = track.items().iter().find(|i| i.item_id() == item_id) {
                return Some((track, item));
            }
        }
        None
    }
}
