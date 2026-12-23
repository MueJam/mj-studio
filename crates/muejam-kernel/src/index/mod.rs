mod track_index;

use std::sync::Arc;

use crate::model::{Track, TrackItem, TrackKind};
use crate::store::TimelineSnapshot;
use crate::time::NonNegativeFlicks;

use track_index::TrackIntervalIndex;

/// Compact `Copy` handle identifying one active timeline item returned by zero-alloc `FramePlan` queries.
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub struct ActiveItemRef {
    pub(crate) track_index: u16,
    pub(crate) track_kind: TrackKind,
    pub(crate) item_index: u32,
    pub(crate) is_gap: bool,
    pub(crate) track_muted: bool,
}

impl ActiveItemRef {
    /// Zero-initialized placeholder for stack-allocated `[ActiveItemRef::EMPTY; N]` output buffers.
    pub const EMPTY: Self = Self {
        track_index: 0,
        track_kind: TrackKind::Main,
        item_index: 0,
        is_gap: false,
        track_muted: false,
    };

    #[must_use]
    pub const fn track_index(self) -> u16 {
        self.track_index
    }

    #[must_use]
    pub const fn track_kind(self) -> TrackKind {
        self.track_kind
    }

    #[must_use]
    pub const fn item_index(self) -> u32 {
        self.item_index
    }

    #[must_use]
    pub const fn is_gap(self) -> bool {
        self.is_gap
    }

    #[must_use]
    pub const fn track_muted(self) -> bool {
        self.track_muted
    }
}

/// Result summary for stack-slice zero-allocation `FramePlan` / range queries.
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub struct FramePlanSliceResult {
    written: usize,
    total_matches: usize,
    truncated: bool,
}

impl FramePlanSliceResult {
    #[must_use]
    pub const fn written(self) -> usize {
        self.written
    }

    #[must_use]
    pub const fn total_matches(self) -> usize {
        self.total_matches
    }

    #[must_use]
    pub const fn truncated(self) -> bool {
        self.truncated
    }
}

/// Caller-owned reusable output buffer enabling zero-allocation `FramePlan` queries across frames.
#[derive(Clone, Debug, Default)]
pub struct FramePlanBuffer {
    playhead_flicks: NonNegativeFlicks,
    hits: Vec<ActiveItemRef>,
}

impl FramePlanBuffer {
    #[must_use]
    pub fn with_capacity(capacity: usize) -> Self {
        Self {
            playhead_flicks: NonNegativeFlicks::ZERO,
            hits: Vec::with_capacity(capacity),
        }
    }

    #[must_use]
    pub const fn playhead_flicks(&self) -> NonNegativeFlicks {
        self.playhead_flicks
    }

    #[must_use]
    pub fn hits(&self) -> &[ActiveItemRef] {
        &self.hits
    }

    #[must_use]
    pub fn capacity(&self) -> usize {
        self.hits.capacity()
    }
}

/// Telemetry returned by `TimelineIntervalIndex::sync` proving dirty-track-only rebuild discipline.
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub struct IndexSyncStats {
    rebuilt_tracks: usize,
    reused_tracks: usize,
    total_tracks: usize,
}

impl IndexSyncStats {
    #[must_use]
    pub const fn rebuilt_tracks(self) -> usize {
        self.rebuilt_tracks
    }

    #[must_use]
    pub const fn reused_tracks(self) -> usize {
        self.reused_tracks
    }

    #[must_use]
    pub const fn total_tracks(self) -> usize {
        self.total_tracks
    }
}

/// Dirty-track flat sorted interval index synchronized incrementally against `TimelineSnapshot` (`ADR-0003`).
#[derive(Clone, Debug, Default)]
pub struct TimelineIntervalIndex {
    last_tracks_arc: Option<Arc<[Arc<Track>]>>,
    tracks: Vec<TrackIntervalIndex>,
    last_rebuilt_tracks: usize,
    total_rebuilds: u64,
}

impl TimelineIntervalIndex {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    #[must_use]
    pub fn indexed_track_count(&self) -> usize {
        self.tracks.len()
    }

    #[must_use]
    pub const fn last_rebuilt_tracks(&self) -> usize {
        self.last_rebuilt_tracks
    }

    #[must_use]
    pub const fn total_rebuilds(&self) -> u64 {
        self.total_rebuilds
    }

    /// Incrementally synchronizes only dirty tracks whose `Arc<[TrackItem]>` changed.
    ///
    /// Short-circuits in `O(1)` when the outer `Arc<[Arc<Track>]>` pointer is unchanged,
    /// and skips interval rebuilds when only `muted`/`locked` flags changed.
    pub fn sync(&mut self, snapshot: &TimelineSnapshot) -> IndexSyncStats {
        let snapshot_tracks_arc = snapshot.tracks_arc();
        if let Some(prev_arc) = &self.last_tracks_arc
            && Arc::ptr_eq(prev_arc, snapshot_tracks_arc)
        {
            self.last_rebuilt_tracks = 0;
            return IndexSyncStats {
                rebuilt_tracks: 0,
                reused_tracks: self.tracks.len(),
                total_tracks: self.tracks.len(),
            };
        }

        let incoming = snapshot.tracks();
        let mut old_pool: Vec<Option<TrackIntervalIndex>> =
            self.tracks.drain(..).map(Some).collect();
        let mut next_tracks = Vec::with_capacity(incoming.len());
        let mut rebuilt = 0usize;
        let mut reused = 0usize;

        for track in incoming {
            let cached = old_pool
                .iter_mut()
                .find(|slot| {
                    slot.as_ref()
                        .is_some_and(|e| e.track_id() == track.track_id())
                })
                .and_then(Option::take);

            match cached {
                Some(mut entry) if entry.items_match(track) => {
                    entry.update_metadata(track);
                    reused += 1;
                    next_tracks.push(entry);
                }
                Some(mut entry) => {
                    entry.rebuild_from(track);
                    rebuilt += 1;
                    next_tracks.push(entry);
                }
                None => {
                    rebuilt += 1;
                    next_tracks.push(TrackIntervalIndex::build_from(track));
                }
            }
        }

        self.tracks = next_tracks;
        self.last_tracks_arc = Some(Arc::clone(snapshot_tracks_arc));
        self.last_rebuilt_tracks = rebuilt;
        self.total_rebuilds = self.total_rebuilds.saturating_add(rebuilt as u64);

        IndexSyncStats {
            rebuilt_tracks: rebuilt,
            reused_tracks: reused,
            total_tracks: self.tracks.len(),
        }
    }

    /// 100% stack-only zero-allocation playhead query writing hits into `out`.
    #[must_use]
    pub fn query_frame_plan_into_slice(
        &self,
        playhead: NonNegativeFlicks,
        out: &mut [ActiveItemRef],
    ) -> FramePlanSliceResult {
        let q = playhead.as_i64();
        let mut written = 0usize;
        let mut total_matches = 0usize;
        for (ti, track) in self.tracks.iter().enumerate() {
            let track_index = ti as u16;
            track.query_point(track_index, q, |hit| {
                total_matches += 1;
                if written < out.len() {
                    out[written] = hit;
                    written += 1;
                }
            });
        }
        FramePlanSliceResult {
            written,
            total_matches,
            truncated: total_matches > written,
        }
    }

    /// Playhead query reusing `buf`'s pre-allocated capacity (0 heap allocations when `capacity >= hits`).
    pub fn query_frame_plan(&self, playhead: NonNegativeFlicks, buf: &mut FramePlanBuffer) {
        buf.playhead_flicks = playhead;
        buf.hits.clear();
        let q = playhead.as_i64();
        for (ti, track) in self.tracks.iter().enumerate() {
            track.query_point(ti as u16, q, |hit| buf.hits.push(hit));
        }
    }

    /// 100% stack-only zero-allocation half-open range query `[start, end)` writing hits into `out`.
    #[must_use]
    pub fn query_range_into_slice(
        &self,
        start: NonNegativeFlicks,
        end: NonNegativeFlicks,
        out: &mut [ActiveItemRef],
    ) -> FramePlanSliceResult {
        let rs = start.as_i64();
        let re = end.as_i64();
        let mut written = 0usize;
        let mut total_matches = 0usize;
        if rs >= re {
            return FramePlanSliceResult {
                written: 0,
                total_matches: 0,
                truncated: false,
            };
        }
        for (ti, track) in self.tracks.iter().enumerate() {
            track.query_range(ti as u16, rs, re, |hit| {
                total_matches += 1;
                if written < out.len() {
                    out[written] = hit;
                    written += 1;
                }
            });
        }
        FramePlanSliceResult {
            written,
            total_matches,
            truncated: total_matches > written,
        }
    }

    /// Half-open range query `[start, end)` reusing `buf`'s pre-allocated capacity.
    pub fn query_range(
        &self,
        start: NonNegativeFlicks,
        end: NonNegativeFlicks,
        buf: &mut FramePlanBuffer,
    ) {
        buf.playhead_flicks = start;
        buf.hits.clear();
        let rs = start.as_i64();
        let re = end.as_i64();
        if rs >= re {
            return;
        }
        for (ti, track) in self.tracks.iter().enumerate() {
            track.query_range(ti as u16, rs, re, |hit| buf.hits.push(hit));
        }
    }
}

/// Resolves an `ActiveItemRef` against the synced `TimelineSnapshot` in `O(1)`.
#[must_use]
pub fn resolve_item(
    snapshot: &TimelineSnapshot,
    hit: ActiveItemRef,
) -> Option<(&Track, &TrackItem)> {
    let track = snapshot.tracks().get(usize::from(hit.track_index))?;
    let item = track.items().get(hit.item_index as usize)?;
    Some((track.as_ref(), item))
}
