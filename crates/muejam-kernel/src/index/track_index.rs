use std::sync::Arc;

use crate::model::{Track, TrackId, TrackItem, TrackKind};

use super::ActiveItemRef;

const LINEAR_SCAN_THRESHOLD: usize = 64;
const MAX_TREE_STACK: usize = 32; // N <= 10,000 => height <= 14; 32 slots is mathematically exact

/// Contiguous Structure-of-Arrays (SoA) interval index for a single timeline track (`ADR-0003`).
///
/// Combines sorted `starts`/`ends` + monotonic `prefix_max_end` (fast narrow scan) with a flat
/// bottom-up implicit `tree_max_end` (true worst-case `O(log N + k)` even under a full-span
/// background clip ahead of 9,999 short clips), with zero pointer chasing and zero heap allocation on query.
#[derive(Clone, Debug)]
pub(crate) struct TrackIntervalIndex {
    track_id: TrackId,
    track_kind: TrackKind,
    track_muted: bool,
    items_arc: Arc<[TrackItem]>,
    starts: Vec<i64>,
    ends: Vec<i64>,
    prefix_max_end: Vec<i64>,
    tree_max_end: Vec<i64>,
    is_gap_flags: Vec<u8>,
    pow2: usize,
}

impl TrackIntervalIndex {
    pub(crate) fn build_from(track: &Track) -> Self {
        let mut index = Self {
            track_id: track.track_id().clone(),
            track_kind: track.kind(),
            track_muted: track.muted(),
            items_arc: track.items_arc(),
            starts: Vec::new(),
            ends: Vec::new(),
            prefix_max_end: Vec::new(),
            tree_max_end: Vec::new(),
            is_gap_flags: Vec::new(),
            pow2: 0,
        };
        index.rebuild_from_items(track.items());
        index
    }

    pub(crate) fn track_id(&self) -> &TrackId {
        &self.track_id
    }

    pub(crate) fn items_match(&self, track: &Track) -> bool {
        self.track_kind == track.kind() && Arc::ptr_eq(&self.items_arc, track.items_arc_ref())
    }

    pub(crate) fn update_metadata(&mut self, track: &Track) {
        self.track_kind = track.kind();
        self.track_muted = track.muted();
    }

    /// Rebuilds SoA buffers in `O(N)` reusing existing `Vec` capacity with zero stale tree leaves.
    pub(crate) fn rebuild_from(&mut self, track: &Track) {
        self.track_kind = track.kind();
        self.track_muted = track.muted();
        self.items_arc = track.items_arc();
        self.rebuild_from_items(track.items());
    }

    fn rebuild_from_items(&mut self, items: &[TrackItem]) {
        let n = items.len();
        self.starts.clear();
        self.ends.clear();
        self.prefix_max_end.clear();
        self.is_gap_flags.clear();
        self.tree_max_end.clear();

        if n == 0 {
            self.pow2 = 0;
            return;
        }

        self.starts.reserve(n);
        self.ends.reserve(n);
        self.prefix_max_end.reserve(n);
        self.is_gap_flags.reserve(n);

        let mut running_max = i64::MIN;
        let mut prev_start = i64::MIN;
        for item in items {
            let start = item.start_flicks().as_i64();
            let end = item.end_flicks().as_i64();
            debug_assert!(start >= prev_start);
            debug_assert!(end > start);
            prev_start = start;
            if end > running_max {
                running_max = end;
            }
            self.starts.push(start);
            self.ends.push(end);
            self.prefix_max_end.push(running_max);
            self.is_gap_flags.push(u8::from(item.is_gap()));
        }

        if self.track_kind == TrackKind::Main {
            self.pow2 = 0;
            return;
        }

        let pow2 = n.next_power_of_two();
        self.pow2 = pow2;
        self.tree_max_end.resize(2 * pow2, i64::MIN);
        self.tree_max_end[pow2..pow2 + n].copy_from_slice(&self.ends);
        for node in (1..pow2).rev() {
            let left = self.tree_max_end[node << 1];
            let right = self.tree_max_end[(node << 1) | 1];
            self.tree_max_end[node] = if left >= right { left } else { right };
        }
    }

    #[inline]
    fn max_end(&self) -> Option<i64> {
        self.prefix_max_end.last().copied()
    }

    /// Zero-allocation playhead point query (`s_i <= q < e_i`) invoking `emit` in canonical ascending order.
    pub(crate) fn query_point<F>(&self, track_index: u16, playhead: i64, mut emit: F)
    where
        F: FnMut(ActiveItemRef),
    {
        let Some(max_end) = self.max_end() else {
            return;
        };
        if max_end <= playhead {
            return;
        }
        let hi = self.starts.partition_point(|&s| s <= playhead);
        if hi == 0 {
            return;
        }
        if self.track_kind == TrackKind::Main {
            let idx = hi - 1;
            if self.ends[idx] > playhead {
                emit(self.make_ref(track_index, idx));
            }
            return;
        }
        self.collect_overlaps(track_index, hi, playhead, emit);
    }

    /// Zero-allocation half-open range query (`s_i < range_end && e_i > range_start`) in canonical order.
    pub(crate) fn query_range<F>(
        &self,
        track_index: u16,
        range_start: i64,
        range_end: i64,
        mut emit: F,
    ) where
        F: FnMut(ActiveItemRef),
    {
        if range_start >= range_end {
            return;
        }
        let Some(max_end) = self.max_end() else {
            return;
        };
        if max_end <= range_start {
            return;
        }
        let hi = self.starts.partition_point(|&s| s < range_end);
        if hi == 0 {
            return;
        }
        let lo = self.prefix_max_end[..hi].partition_point(|&m| m <= range_start);
        if lo >= hi {
            return;
        }
        if self.track_kind == TrackKind::Main {
            // Contiguous magnetic Main items cannot have non-overlapping interior holes in lo..hi.
            for idx in lo..hi {
                emit(self.make_ref(track_index, idx));
            }
            return;
        }
        self.collect_range_window(track_index, lo, hi, range_start, emit);
    }

    fn collect_overlaps<F>(&self, track_index: u16, hi: usize, min_end_excl: i64, emit: F)
    where
        F: FnMut(ActiveItemRef),
    {
        let lo = self.prefix_max_end[..hi].partition_point(|&m| m <= min_end_excl);
        if lo >= hi {
            return;
        }
        self.collect_range_window(track_index, lo, hi, min_end_excl, emit);
    }

    fn collect_range_window<F>(
        &self,
        track_index: u16,
        lo: usize,
        hi: usize,
        min_end_excl: i64,
        mut emit: F,
    ) where
        F: FnMut(ActiveItemRef),
    {
        if hi - lo <= LINEAR_SCAN_THRESHOLD {
            for idx in lo..hi {
                if self.ends[idx] > min_end_excl {
                    emit(self.make_ref(track_index, idx));
                }
            }
            return;
        }

        // Fixed stack iterative traversal over flat tree_max_end (zero recursion, zero heap allocs).
        // Push right child before left child so leaves are emitted in strict ascending index order.
        let mut stack: [(usize, usize, usize); MAX_TREE_STACK] = [(0, 0, 0); MAX_TREE_STACK];
        let mut sp = 1usize;
        stack[0] = (1, 0, self.pow2);

        let max_steps = self.tree_max_end.len();
        let mut steps = 0usize;
        while sp > 0 && steps < max_steps {
            steps += 1;
            sp -= 1;
            let (node, seg_l, seg_r) = stack[sp];
            if seg_r <= lo || seg_l >= hi || self.tree_max_end[node] <= min_end_excl {
                continue;
            }
            if seg_r - seg_l == 1 {
                if seg_l < self.ends.len() && self.ends[seg_l] > min_end_excl {
                    emit(self.make_ref(track_index, seg_l));
                }
                continue;
            }
            let mid = seg_l + ((seg_r - seg_l) >> 1);
            let left = node << 1;
            let right = left | 1;
            if mid < hi && self.tree_max_end[right] > min_end_excl && sp < MAX_TREE_STACK {
                stack[sp] = (right, mid, seg_r);
                sp += 1;
            }
            if lo < mid && self.tree_max_end[left] > min_end_excl && sp < MAX_TREE_STACK {
                stack[sp] = (left, seg_l, mid);
                sp += 1;
            }
        }
    }

    #[inline]
    fn make_ref(&self, track_index: u16, item_idx: usize) -> ActiveItemRef {
        ActiveItemRef {
            track_index,
            track_kind: self.track_kind,
            item_index: item_idx as u32,
            is_gap: self.is_gap_flags[item_idx] != 0,
            track_muted: self.track_muted,
        }
    }
}
