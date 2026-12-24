use crate::history::KernelOp;
use crate::model::{Clip, ClipId, Gap, TrackId, TrackItem, TrackKind};

use super::cbor::CborWriter;
use super::error::HashError;
use super::snapshot_cbor::{write_clip, write_gap, write_track_item};

const fn track_kind_name(kind: TrackKind) -> &'static str {
    match kind {
        TrackKind::Main => "main",
        TrackKind::Overlay => "overlay",
        TrackKind::Audio => "audio",
        TrackKind::Caption => "caption",
    }
}

fn write_opt_bool(w: &mut CborWriter<Vec<u8>>, opt: Option<bool>) {
    match opt {
        Some(v) => w.write_bool(v),
        None => w.write_null(),
    }
}

/// Encodes a slice of `KernelOp`s into canonical RFC 8949 §4.2 CBOR bytes.
pub(crate) fn encode_ops_cbor(ops: &[KernelOp]) -> Result<Vec<u8>, HashError> {
    let mut w = CborWriter::new_vec();
    w.write_array_header(ops.len());
    for op in ops {
        write_kernel_op(&mut w, op)?;
    }
    Ok(w.into_inner())
}

fn write_kernel_op(w: &mut CborWriter<Vec<u8>>, op: &KernelOp) -> Result<(), HashError> {
    match op {
        KernelOp::AddTrack {
            track_id,
            kind,
            name,
        } => write_add_track_op(w, track_id, *kind, name),
        KernelOp::RemoveTrack { track_id } => write_simple_track_op(w, "remove_track", track_id),
        KernelOp::RestoreTrack {
            track_id,
            kind,
            name,
            muted,
            locked,
            hidden,
            items,
        } => write_restore_track_op(w, track_id, *kind, name, *muted, *locked, *hidden, items)?,
        KernelOp::SetTrackState {
            track_id,
            muted,
            locked,
            hidden,
        } => write_track_state_op(w, track_id, *muted, *locked, *hidden),
        KernelOp::InsertClip { track_id, clip } => write_clip_op(w, "insert_clip", track_id, clip)?,
        KernelOp::UpdateClip { track_id, clip } => write_clip_op(w, "update_clip", track_id, clip)?,
        KernelOp::InsertGap { track_id, gap } => write_gap_op(w, track_id, gap),
        KernelOp::ReplaceItemWithGap {
            track_id,
            clip_id,
            gap_id,
        } => write_replace_gap_op(w, track_id, clip_id, gap_id),
        KernelOp::RemoveItem { track_id, item_id } => write_remove_item_op(w, track_id, item_id),
        KernelOp::ReplaceTrackItems { track_id, items } => {
            write_replace_track_op(w, track_id, items)?;
        }
        KernelOp::ReplaceTracksBatch { updates } => write_batch_op(w, updates)?,
    }
    Ok(())
}

fn write_add_track_op(
    w: &mut CborWriter<Vec<u8>>,
    track_id: &TrackId,
    kind: TrackKind,
    name: &str,
) {
    w.write_map_header(4);
    w.write_text("op");
    w.write_text("add_track");
    w.write_text("kind");
    w.write_text(track_kind_name(kind));
    w.write_text("name");
    w.write_text(name);
    w.write_text("track_id");
    w.write_text(track_id.as_str());
}

#[allow(clippy::too_many_arguments)]
fn write_restore_track_op(
    w: &mut CborWriter<Vec<u8>>,
    track_id: &TrackId,
    kind: TrackKind,
    name: &str,
    muted: bool,
    locked: bool,
    hidden: bool,
    items: &[TrackItem],
) -> Result<(), HashError> {
    // Keys sorted: "op"(2) < "kind"/"name"(4) < "items"/"muted"(5) < "hidden"/"locked"(6) < "track_id"(8).
    w.write_map_header(8);
    w.write_text("op");
    w.write_text("restore_track");
    w.write_text("kind");
    w.write_text(track_kind_name(kind));
    w.write_text("name");
    w.write_text(name);
    w.write_text("items");
    w.write_array_header(items.len());
    for item in items {
        write_track_item(w, item)?;
    }
    w.write_text("muted");
    w.write_bool(muted);
    w.write_text("hidden");
    w.write_bool(hidden);
    w.write_text("locked");
    w.write_bool(locked);
    w.write_text("track_id");
    w.write_text(track_id.as_str());
    Ok(())
}

fn write_simple_track_op(w: &mut CborWriter<Vec<u8>>, op_name: &str, track_id: &TrackId) {
    w.write_map_header(2);
    w.write_text("op");
    w.write_text(op_name);
    w.write_text("track_id");
    w.write_text(track_id.as_str());
}

fn write_track_state_op(
    w: &mut CborWriter<Vec<u8>>,
    track_id: &TrackId,
    muted: Option<bool>,
    locked: Option<bool>,
    hidden: Option<bool>,
) {
    w.write_map_header(5);
    w.write_text("op");
    w.write_text("set_track_state");
    w.write_text("muted");
    write_opt_bool(w, muted);
    w.write_text("hidden");
    write_opt_bool(w, hidden);
    w.write_text("locked");
    write_opt_bool(w, locked);
    w.write_text("track_id");
    w.write_text(track_id.as_str());
}

fn write_clip_op(
    w: &mut CborWriter<Vec<u8>>,
    op_name: &str,
    track_id: &TrackId,
    clip: &Clip,
) -> Result<(), HashError> {
    w.write_map_header(3);
    w.write_text("op");
    w.write_text(op_name);
    w.write_text("clip");
    write_clip(w, clip)?;
    w.write_text("track_id");
    w.write_text(track_id.as_str());
    Ok(())
}

fn write_gap_op(w: &mut CborWriter<Vec<u8>>, track_id: &TrackId, gap: &Gap) {
    w.write_map_header(3);
    w.write_text("op");
    w.write_text("insert_gap");
    w.write_text("gap");
    write_gap(w, gap);
    w.write_text("track_id");
    w.write_text(track_id.as_str());
}

fn write_replace_gap_op(
    w: &mut CborWriter<Vec<u8>>,
    track_id: &TrackId,
    clip_id: &ClipId,
    gap_id: &ClipId,
) {
    w.write_map_header(4);
    w.write_text("op");
    w.write_text("replace_item_with_gap");
    w.write_text("gap_id");
    w.write_text(gap_id.as_str());
    w.write_text("clip_id");
    w.write_text(clip_id.as_str());
    w.write_text("track_id");
    w.write_text(track_id.as_str());
}

fn write_remove_item_op(w: &mut CborWriter<Vec<u8>>, track_id: &TrackId, item_id: &ClipId) {
    w.write_map_header(3);
    w.write_text("op");
    w.write_text("remove_item");
    w.write_text("item_id");
    w.write_text(item_id.as_str());
    w.write_text("track_id");
    w.write_text(track_id.as_str());
}

fn write_replace_track_op(
    w: &mut CborWriter<Vec<u8>>,
    track_id: &TrackId,
    items: &[TrackItem],
) -> Result<(), HashError> {
    w.write_map_header(3);
    w.write_text("op");
    w.write_text("replace_track_items");
    w.write_text("items");
    w.write_array_header(items.len());
    for item in items {
        write_track_item(w, item)?;
    }
    w.write_text("track_id");
    w.write_text(track_id.as_str());
    Ok(())
}

fn write_batch_op(
    w: &mut CborWriter<Vec<u8>>,
    updates: &[(TrackId, std::sync::Arc<[TrackItem]>)],
) -> Result<(), HashError> {
    w.write_map_header(2);
    w.write_text("op");
    w.write_text("replace_tracks_batch");
    w.write_text("updates");
    w.write_array_header(updates.len());
    for (tid, items) in updates {
        w.write_map_header(2);
        w.write_text("items");
        w.write_array_header(items.len());
        for item in items.iter() {
            write_track_item(w, item)?;
        }
        w.write_text("track_id");
        w.write_text(tid.as_str());
    }
    Ok(())
}
