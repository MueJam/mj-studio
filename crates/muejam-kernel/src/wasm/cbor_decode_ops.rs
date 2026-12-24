use std::sync::Arc;

use crate::hash::cbor::CborReader;
use crate::hash::{HashError, MAX_CBOR_ITEMS};
use crate::history::{KernelOp, MAX_OPS_PER_TRANSACTION};
use crate::model::{ClipId, TrackId, TrackItem, TrackKind};

use super::cbor_decode::{
    TrackBatchUpdates, decode_batch_updates, decode_items_array, parse_track_kind, read_clip_id,
    read_track_id, req,
};
use super::cbor_decode_payload::{decode_clip, decode_gap};
use super::codec::KernelAbiError;

#[derive(Default)]
struct OpAcc {
    op: Option<String>,
    track_id: Option<TrackId>,
    kind: Option<TrackKind>,
    name: Option<String>,
    muted_bool: Option<bool>,
    muted_opt: Option<Option<bool>>,
    locked_bool: Option<bool>,
    locked_opt: Option<Option<bool>>,
    hidden_bool: Option<bool>,
    hidden_opt: Option<Option<bool>>,
    clip: Option<crate::model::Clip>,
    gap: Option<crate::model::Gap>,
    clip_id: Option<ClipId>,
    gap_id: Option<ClipId>,
    item_id: Option<ClipId>,
    items: Option<Vec<TrackItem>>,
    updates: Option<TrackBatchUpdates>,
}

impl OpAcc {
    fn read_field(&mut self, k: &str, r: &mut CborReader<'_>) -> Result<(), KernelAbiError> {
        match k {
            "op" => self.op = Some(r.read_text("op")?.to_owned()),
            "track_id" => self.track_id = Some(read_track_id(r, "track_id")?),
            "kind" => self.kind = Some(parse_track_kind(r.read_text("kind")?)?),
            "name" => self.name = Some(r.read_text("name")?.to_owned()),
            "muted" => {
                if self.op.as_deref() == Some("restore_track") {
                    self.muted_bool = Some(r.read_bool("muted")?);
                } else {
                    self.muted_opt = Some(if r.peek_is_null()? {
                        r.consume_null("muted")?;
                        None
                    } else {
                        Some(r.read_bool("muted")?)
                    });
                }
            }
            "locked" => {
                if self.op.as_deref() == Some("restore_track") {
                    self.locked_bool = Some(r.read_bool("locked")?);
                } else {
                    self.locked_opt = Some(if r.peek_is_null()? {
                        r.consume_null("locked")?;
                        None
                    } else {
                        Some(r.read_bool("locked")?)
                    });
                }
            }
            "hidden" => {
                if self.op.as_deref() == Some("restore_track") {
                    self.hidden_bool = Some(r.read_bool("hidden")?);
                } else {
                    self.hidden_opt = Some(if r.peek_is_null()? {
                        r.consume_null("hidden")?;
                        None
                    } else {
                        Some(r.read_bool("hidden")?)
                    });
                }
            }
            "clip" => self.clip = Some(decode_clip(r, 2)?),
            "gap" => self.gap = Some(decode_gap(r, 2)?),
            "clip_id" => self.clip_id = Some(read_clip_id(r, "clip_id")?),
            "gap_id" => self.gap_id = Some(read_clip_id(r, "gap_id")?),
            "item_id" => self.item_id = Some(read_clip_id(r, "item_id")?),
            "items" => self.items = Some(decode_items_array(r, 2)?),
            "updates" => self.updates = Some(decode_batch_updates(r)?),
            _ => {
                let _ = r.skip_canonical_item_at_depth(2)?;
            }
        }
        Ok(())
    }

    fn finish(self) -> Result<KernelOp, KernelAbiError> {
        let op = req(self.op, "op")?;
        match op.as_str() {
            "add_track" => Ok(KernelOp::AddTrack {
                track_id: req(self.track_id, "track_id")?,
                kind: req(self.kind, "kind")?,
                name: Arc::from(req(self.name, "name")?),
            }),
            "remove_track" => Ok(KernelOp::RemoveTrack {
                track_id: req(self.track_id, "track_id")?,
            }),
            "restore_track" => Ok(KernelOp::RestoreTrack {
                track_id: req(self.track_id, "track_id")?,
                kind: req(self.kind, "kind")?,
                name: Arc::from(req(self.name, "name")?),
                muted: req(self.muted_bool, "muted")?,
                locked: self.locked_bool.unwrap_or(false),
                hidden: self.hidden_bool.unwrap_or(false),
                items: Arc::from(req(self.items, "items")?),
            }),
            "set_track_state" => Ok(KernelOp::SetTrackState {
                track_id: req(self.track_id, "track_id")?,
                muted: req(self.muted_opt, "muted")?,
                locked: req(self.locked_opt, "locked")?,
                hidden: self.hidden_opt.unwrap_or(None),
            }),
            "insert_clip" => Ok(KernelOp::InsertClip {
                track_id: req(self.track_id, "track_id")?,
                clip: req(self.clip, "clip")?,
            }),
            "update_clip" => Ok(KernelOp::UpdateClip {
                track_id: req(self.track_id, "track_id")?,
                clip: req(self.clip, "clip")?,
            }),
            "insert_gap" => Ok(KernelOp::InsertGap {
                track_id: req(self.track_id, "track_id")?,
                gap: req(self.gap, "gap")?,
            }),
            "replace_item_with_gap" => Ok(KernelOp::ReplaceItemWithGap {
                track_id: req(self.track_id, "track_id")?,
                clip_id: req(self.clip_id, "clip_id")?,
                gap_id: req(self.gap_id, "gap_id")?,
            }),
            "remove_item" => Ok(KernelOp::RemoveItem {
                track_id: req(self.track_id, "track_id")?,
                item_id: req(self.item_id, "item_id")?,
            }),
            "replace_track_items" => Ok(KernelOp::ReplaceTrackItems {
                track_id: req(self.track_id, "track_id")?,
                items: Arc::from(req(self.items, "items")?),
            }),
            "replace_tracks_batch" => Ok(KernelOp::ReplaceTracksBatch {
                updates: req(self.updates, "updates")?,
            }),
            _ => Err(HashError::InvalidFieldValue { field: "op" }.into()),
        }
    }
}

/// Decodes canonical RFC 8949 §4.2 CBOR `ops_cbor` bytes into `Vec<KernelOp>`.
pub fn decode_ops_cbor(bytes: &[u8]) -> Result<Vec<KernelOp>, KernelAbiError> {
    let mut r = CborReader::new(bytes)?;
    let count = r.read_array_len("ops")?;
    if count > MAX_OPS_PER_TRANSACTION.min(MAX_CBOR_ITEMS) {
        return Err(HashError::MaxItemsExceeded {
            max: MAX_OPS_PER_TRANSACTION,
        }
        .into());
    }
    let mut ops = Vec::with_capacity(count);
    for _ in 0..count {
        let len = r.read_map_len("kernel_op")?;
        let mut prev: Option<&[u8]> = None;
        let mut acc = OpAcc::default();
        for _ in 0..len {
            let ks = r.pos();
            let k = r.read_text("op_key")?;
            let kb = r.slice_from(ks);
            CborReader::check_key_order(prev, kb)?;
            prev = Some(kb);
            acc.read_field(k, &mut r)?;
        }
        ops.push(acc.finish()?);
    }
    if !r.is_eof() {
        return Err(HashError::TrailingBytes.into());
    }
    Ok(ops)
}
