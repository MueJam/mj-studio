use std::sync::Arc;

use crate::model::{Clip, ClipId, Gap, StoreError, TrackId, TrackItem, TrackKind};
use crate::store::TimelineSnapshot;

use super::tx::{
    CommittedTransaction, HistoryError, KernelOp, MAX_OPS_PER_TRANSACTION, Transaction,
};

/// Atomically applies `ops` to `base` and synthesizes exact 1:1 reverse-order `inverse_ops` (`Δ^-1`).
pub fn apply_ops(
    base: &TimelineSnapshot,
    ops: &[KernelOp],
) -> Result<(TimelineSnapshot, Vec<KernelOp>), HistoryError> {
    if ops.is_empty() {
        return Err(HistoryError::EmptyTransaction);
    }
    if ops.len() > MAX_OPS_PER_TRANSACTION {
        return Err(HistoryError::MaxOpsExceeded {
            max: MAX_OPS_PER_TRANSACTION,
        });
    }
    let mut current = base.clone();
    let mut inverse_ops: Vec<KernelOp> = Vec::with_capacity(ops.len());
    for op in ops {
        let (next, inv) = apply_single_op(&current, op)?;
        current = next;
        inverse_ops.push(inv);
    }
    inverse_ops.reverse();
    Ok((current, inverse_ops))
}

/// Applies `tx` after enforcing optimistic CAS `base.snapshot_rev() == tx.base_rev()`.
pub fn apply_transaction(
    base: &TimelineSnapshot,
    tx: &Transaction,
) -> Result<(TimelineSnapshot, CommittedTransaction), HistoryError> {
    if base.snapshot_rev() != tx.base_rev {
        return Err(HistoryError::RevisionMismatch {
            expected: tx.base_rev,
            actual: base.snapshot_rev(),
        });
    }
    let (next, inverse_ops) = apply_ops(base, &tx.ops)?;
    let committed = CommittedTransaction {
        tx_id: tx.tx_id.clone(),
        base_rev: tx.base_rev,
        next_rev: next.snapshot_rev(),
        ops: tx.ops.clone(),
        inverse_ops,
        provenance: tx.provenance.clone(),
    };
    Ok((next, committed))
}

fn apply_single_op(
    snap: &TimelineSnapshot,
    op: &KernelOp,
) -> Result<(TimelineSnapshot, KernelOp), HistoryError> {
    match op {
        KernelOp::AddTrack {
            track_id,
            kind,
            name,
        } => apply_add_track(snap, track_id, *kind, name),
        KernelOp::RemoveTrack { track_id } => apply_remove_track(snap, track_id),
        KernelOp::RestoreTrack {
            track_id,
            kind,
            name,
            muted,
            locked,
            hidden,
            items,
        } => apply_restore_track(snap, track_id, *kind, name, *muted, *locked, *hidden, items),
        KernelOp::SetTrackState {
            track_id,
            muted,
            locked,
            hidden,
        } => apply_set_track_state(snap, track_id, *muted, *locked, *hidden),
        KernelOp::InsertClip { track_id, clip } => apply_insert_clip(snap, track_id, clip),
        KernelOp::InsertGap { track_id, gap } => apply_insert_gap(snap, track_id, gap),
        KernelOp::UpdateClip { track_id, clip } => apply_update_clip(snap, track_id, clip),
        KernelOp::ReplaceItemWithGap {
            track_id,
            clip_id,
            gap_id,
        } => apply_replace_with_gap(snap, track_id, clip_id, gap_id),
        KernelOp::RemoveItem { track_id, item_id } => apply_remove_item(snap, track_id, item_id),
        KernelOp::ReplaceTrackItems { track_id, items } => {
            apply_replace_track_items(snap, track_id, items)
        }
        KernelOp::ReplaceTracksBatch { updates } => apply_replace_batch(snap, updates),
    }
}

fn apply_add_track(
    snap: &TimelineSnapshot,
    track_id: &TrackId,
    kind: TrackKind,
    name: &str,
) -> Result<(TimelineSnapshot, KernelOp), HistoryError> {
    let next = snap.add_track(track_id.clone(), kind, name)?;
    Ok((
        next,
        KernelOp::RemoveTrack {
            track_id: track_id.clone(),
        },
    ))
}

fn apply_set_track_state(
    snap: &TimelineSnapshot,
    track_id: &TrackId,
    muted: Option<bool>,
    locked: Option<bool>,
    hidden: Option<bool>,
) -> Result<(TimelineSnapshot, KernelOp), HistoryError> {
    let old = snap.track(track_id).ok_or(StoreError::TrackNotFound)?;
    let inv = KernelOp::SetTrackState {
        track_id: track_id.clone(),
        muted: Some(old.muted()),
        locked: Some(old.locked()),
        hidden: Some(old.hidden()),
    };
    let next = snap.set_track_state(track_id, muted, locked, hidden)?;
    Ok((next, inv))
}

fn apply_insert_clip(
    snap: &TimelineSnapshot,
    track_id: &TrackId,
    clip: &Clip,
) -> Result<(TimelineSnapshot, KernelOp), HistoryError> {
    let next = snap.insert_clip(track_id, clip.clone())?;
    Ok((
        next,
        KernelOp::RemoveItem {
            track_id: track_id.clone(),
            item_id: clip.clip_id().clone(),
        },
    ))
}

fn apply_insert_gap(
    snap: &TimelineSnapshot,
    track_id: &TrackId,
    gap: &Gap,
) -> Result<(TimelineSnapshot, KernelOp), HistoryError> {
    let next = snap.insert_gap(track_id, gap.clone())?;
    Ok((
        next,
        KernelOp::RemoveItem {
            track_id: track_id.clone(),
            item_id: gap.gap_id().clone(),
        },
    ))
}

fn apply_replace_with_gap(
    snap: &TimelineSnapshot,
    track_id: &TrackId,
    clip_id: &ClipId,
    gap_id: &ClipId,
) -> Result<(TimelineSnapshot, KernelOp), HistoryError> {
    let old_items = snap
        .track(track_id)
        .ok_or(StoreError::TrackNotFound)?
        .items_arc();
    let next = snap.replace_item_with_gap(track_id, clip_id, gap_id.clone())?;
    Ok((
        next,
        KernelOp::ReplaceTrackItems {
            track_id: track_id.clone(),
            items: old_items,
        },
    ))
}

fn apply_replace_track_items(
    snap: &TimelineSnapshot,
    track_id: &TrackId,
    items: &[TrackItem],
) -> Result<(TimelineSnapshot, KernelOp), HistoryError> {
    let old_items = snap
        .track(track_id)
        .ok_or(StoreError::TrackNotFound)?
        .items_arc();
    let next = snap.replace_track_items(track_id, items.to_vec())?;
    Ok((
        next,
        KernelOp::ReplaceTrackItems {
            track_id: track_id.clone(),
            items: old_items,
        },
    ))
}

fn apply_remove_track(
    snap: &TimelineSnapshot,
    track_id: &TrackId,
) -> Result<(TimelineSnapshot, KernelOp), HistoryError> {
    let old = snap.track(track_id).ok_or(StoreError::TrackNotFound)?;
    let inv = KernelOp::RestoreTrack {
        track_id: track_id.clone(),
        kind: old.kind(),
        name: old.name_arc(),
        muted: old.muted(),
        locked: old.locked(),
        hidden: old.hidden(),
        items: old.items_arc(),
    };
    let next = snap.remove_track(track_id)?;
    Ok((next, inv))
}

#[allow(clippy::too_many_arguments)]
fn apply_restore_track(
    snap: &TimelineSnapshot,
    track_id: &TrackId,
    kind: TrackKind,
    name: &str,
    muted: bool,
    locked: bool,
    hidden: bool,
    items: &[TrackItem],
) -> Result<(TimelineSnapshot, KernelOp), HistoryError> {
    let mut next = snap.add_track(track_id.clone(), kind, name)?;
    if !items.is_empty() {
        next = next.replace_track_items(track_id, items.to_vec())?;
    }
    if muted || locked || hidden {
        next = next.set_track_state(track_id, Some(muted), Some(locked), Some(hidden))?;
    }
    Ok((
        next,
        KernelOp::RemoveTrack {
            track_id: track_id.clone(),
        },
    ))
}

fn apply_update_clip(
    snap: &TimelineSnapshot,
    track_id: &TrackId,
    clip: &Clip,
) -> Result<(TimelineSnapshot, KernelOp), HistoryError> {
    let old_track = snap.track(track_id).ok_or(StoreError::TrackNotFound)?;
    let old_clip = old_track
        .items()
        .iter()
        .find(|i| i.item_id() == clip.clip_id())
        .ok_or(StoreError::ItemNotFound)?
        .as_clip()
        .ok_or(StoreError::ExpectedClipFoundGap)?
        .clone();
    let next = snap.update_clip(track_id, clip.clone())?;
    Ok((
        next,
        KernelOp::UpdateClip {
            track_id: track_id.clone(),
            clip: old_clip,
        },
    ))
}

fn apply_remove_item(
    snap: &TimelineSnapshot,
    track_id: &TrackId,
    item_id: &ClipId,
) -> Result<(TimelineSnapshot, KernelOp), HistoryError> {
    let old_track = snap.track(track_id).ok_or(StoreError::TrackNotFound)?;
    let old_item = old_track
        .items()
        .iter()
        .find(|i| i.item_id() == item_id)
        .ok_or(StoreError::ItemNotFound)?
        .clone();
    let next = snap.remove_item(track_id, item_id)?;
    let inv = match old_item {
        TrackItem::Clip(clip) => KernelOp::InsertClip {
            track_id: track_id.clone(),
            clip,
        },
        TrackItem::Gap(gap) => KernelOp::InsertGap {
            track_id: track_id.clone(),
            gap,
        },
    };
    Ok((next, inv))
}

fn apply_replace_batch(
    snap: &TimelineSnapshot,
    updates: &[(TrackId, Arc<[TrackItem]>)],
) -> Result<(TimelineSnapshot, KernelOp), HistoryError> {
    let mut old_updates = Vec::with_capacity(updates.len());
    let mut forward_updates = Vec::with_capacity(updates.len());
    for (tid, items) in updates {
        let old = snap.track(tid).ok_or(StoreError::TrackNotFound)?;
        old_updates.push((tid.clone(), old.items_arc()));
        forward_updates.push((tid.clone(), items.to_vec()));
    }
    let next = snap.replace_tracks_batch(forward_updates)?;
    Ok((
        next,
        KernelOp::ReplaceTracksBatch {
            updates: old_updates,
        },
    ))
}
