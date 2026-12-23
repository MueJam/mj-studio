use std::sync::Arc;

use crate::hash::cbor::CborReader;
use crate::hash::{HashError, MAX_CBOR_ITEMS};
use crate::history::{KernelOp, MAX_OPS_PER_TRANSACTION};
use crate::model::{
    ClipId, MAX_CLIPS_PER_TRACK, MAX_TRACKS, TimelineConfig, TrackId, TrackItem, TrackKind,
};
use crate::store::TimelineSnapshot;
use crate::time::RationalRate;

use super::cbor_decode_payload::{
    decode_clip, decode_gap, decode_track_item, parse_color_space, read_nz_u32,
};
use super::codec::KernelAbiError;

fn req<T>(opt: Option<T>, field: &'static str) -> Result<T, HashError> {
    opt.ok_or(HashError::MissingRequiredField { field })
}

fn parse_track_kind(raw: &str) -> Result<TrackKind, HashError> {
    match raw {
        "main" => Ok(TrackKind::Main),
        "overlay" => Ok(TrackKind::Overlay),
        "audio" => Ok(TrackKind::Audio),
        "caption" => Ok(TrackKind::Caption),
        _ => Err(HashError::InvalidFieldValue { field: "kind" }),
    }
}

fn read_track_id(r: &mut CborReader<'_>, field: &'static str) -> Result<TrackId, HashError> {
    TrackId::try_new(r.read_text(field)?).map_err(|_| HashError::InvalidFieldValue { field })
}

fn read_clip_id(r: &mut CborReader<'_>, field: &'static str) -> Result<ClipId, HashError> {
    ClipId::try_new(r.read_text(field)?).map_err(|_| HashError::InvalidFieldValue { field })
}

fn decode_config(r: &mut CborReader<'_>) -> Result<TimelineConfig, KernelAbiError> {
    let len = r.read_map_len("config")?;
    let mut prev: Option<&[u8]> = None;
    let (mut fps_num, mut fps_den) = (None, None);
    let (mut w, mut h, mut cs, mut sr) = (None, None, None, None);
    for _ in 0..len {
        let ks = r.pos();
        let k = r.read_text("config_key")?;
        let kb = r.slice_from(ks);
        CborReader::check_key_order(prev, kb)?;
        prev = Some(kb);
        match k {
            "fps_num" => fps_num = Some(read_nz_u32(r, "fps_num")?.get()),
            "fps_den" => fps_den = Some(read_nz_u32(r, "fps_den")?.get()),
            "width_px" => w = Some(read_nz_u32(r, "width_px")?),
            "height_px" => h = Some(read_nz_u32(r, "height_px")?),
            "color_space" => cs = Some(parse_color_space(r.read_text("color_space")?)?),
            "audio_sample_rate_hz" => sr = Some(read_nz_u32(r, "audio_sample_rate_hz")?),
            _ => {
                let _ = r.skip_canonical_item_at_depth(2)?;
            }
        }
    }
    let fps = RationalRate::new(req(fps_num, "fps_num")?, req(fps_den, "fps_den")?)?;
    Ok(TimelineConfig::new(
        req(w, "width_px")?,
        req(h, "height_px")?,
        fps,
        req(cs, "color_space")?,
        req(sr, "audio_sample_rate_hz")?,
    ))
}

struct DecodedTrack {
    track_id: TrackId,
    kind: TrackKind,
    name: String,
    muted: bool,
    locked: bool,
    items: Vec<TrackItem>,
}

fn decode_items_array(
    r: &mut CborReader<'_>,
    depth: usize,
) -> Result<Vec<TrackItem>, KernelAbiError> {
    let count = r.read_array_len("items")?;
    if count > MAX_CLIPS_PER_TRACK {
        return Err(HashError::MaxItemsExceeded {
            max: MAX_CLIPS_PER_TRACK,
        }
        .into());
    }
    let mut items = Vec::with_capacity(count);
    for _ in 0..count {
        items.push(decode_track_item(r, depth + 1)?);
    }
    Ok(items)
}

fn decode_track(r: &mut CborReader<'_>) -> Result<DecodedTrack, KernelAbiError> {
    let len = r.read_map_len("track")?;
    let mut prev: Option<&[u8]> = None;
    let (mut tid, mut kind, mut name) = (None, None, None);
    let (mut muted, mut locked, mut items) = (None, None, None);
    for _ in 0..len {
        let ks = r.pos();
        let k = r.read_text("track_key")?;
        let kb = r.slice_from(ks);
        CborReader::check_key_order(prev, kb)?;
        prev = Some(kb);
        match k {
            "kind" => kind = Some(parse_track_kind(r.read_text("kind")?)?),
            "name" => name = Some(r.read_text("name")?.to_owned()),
            "items" => items = Some(decode_items_array(r, 3)?),
            "muted" => muted = Some(r.read_bool("muted")?),
            "locked" => locked = Some(r.read_bool("locked")?),
            "track_id" => tid = Some(read_track_id(r, "track_id")?),
            _ => {
                let _ = r.skip_canonical_item_at_depth(3)?;
            }
        }
    }
    Ok(DecodedTrack {
        track_id: req(tid, "track_id")?,
        kind: req(kind, "kind")?,
        name: req(name, "name")?,
        muted: req(muted, "muted")?,
        locked: req(locked, "locked")?,
        items: req(items, "items")?,
    })
}

fn decode_tracks_array(r: &mut CborReader<'_>) -> Result<Vec<DecodedTrack>, KernelAbiError> {
    let count = r.read_array_len("tracks")?;
    if count > MAX_TRACKS {
        return Err(HashError::MaxItemsExceeded { max: MAX_TRACKS }.into());
    }
    let mut tracks = Vec::with_capacity(count);
    for _ in 0..count {
        tracks.push(decode_track(r)?);
    }
    Ok(tracks)
}

/// Decodes canonical RFC 8949 §4.2 CBOR bytes into a fully validated `TimelineSnapshot` (`rev = 0`).
pub fn decode_snapshot_cbor(bytes: &[u8]) -> Result<TimelineSnapshot, KernelAbiError> {
    let mut r = CborReader::new(bytes)?;
    let map_len = r.read_map_len("snapshot")?;
    let mut prev: Option<&[u8]> = None;
    let (mut schema_ver, mut config, mut tracks) = (None, None, None);
    for _ in 0..map_len {
        let ks = r.pos();
        let k = r.read_text("snapshot_key")?;
        let kb = r.slice_from(ks);
        CborReader::check_key_order(prev, kb)?;
        prev = Some(kb);
        match k {
            "schema_ver" => {
                let v = u32::try_from(r.read_u64("schema_ver")?)
                    .map_err(|_| HashError::InvalidSchemaVersion)?;
                if v == 0 {
                    return Err(HashError::InvalidSchemaVersion.into());
                }
                schema_ver = Some(v);
            }
            "config" => config = Some(decode_config(&mut r)?),
            "tracks" => tracks = Some(decode_tracks_array(&mut r)?),
            _ => {
                let _ = r.skip_canonical_item_at_depth(1)?;
            }
        }
    }
    if !r.is_eof() {
        return Err(HashError::TrailingBytes.into());
    }
    let _ = req(schema_ver, "schema_ver")?;
    let cfg = req(config, "config")?;
    let decoded_tracks = req(tracks, "tracks")?;

    let mut snap = TimelineSnapshot::new(cfg);
    let mut batch: Vec<(TrackId, Vec<TrackItem>)> = Vec::with_capacity(decoded_tracks.len());
    let mut states: Vec<(TrackId, bool, bool)> = Vec::with_capacity(decoded_tracks.len());
    for t in decoded_tracks {
        snap = snap.add_track(t.track_id.clone(), t.kind, &t.name)?;
        if !t.items.is_empty() {
            batch.push((t.track_id.clone(), t.items));
        }
        if t.muted || t.locked {
            states.push((t.track_id, t.muted, t.locked));
        }
    }
    if !batch.is_empty() {
        snap = snap.replace_tracks_batch(batch)?;
    }
    for (tid, muted, locked) in states {
        snap = snap.set_track_state(&tid, Some(muted), Some(locked))?;
    }
    Ok(TimelineSnapshot::from_validated(
        0,
        *snap.config(),
        Arc::clone(snap.tracks_arc()),
        snap.total_item_count(),
    ))
}

type TrackBatchUpdates = Vec<(TrackId, Arc<[TrackItem]>)>;

fn decode_batch_updates(r: &mut CborReader<'_>) -> Result<TrackBatchUpdates, KernelAbiError> {
    let count = r.read_array_len("updates")?;
    if count > MAX_TRACKS {
        return Err(HashError::MaxItemsExceeded { max: MAX_TRACKS }.into());
    }
    let mut updates = Vec::with_capacity(count);
    for _ in 0..count {
        let len = r.read_map_len("batch_entry")?;
        let mut prev: Option<&[u8]> = None;
        let (mut tid, mut items) = (None, None);
        for _ in 0..len {
            let ks = r.pos();
            let k = r.read_text("batch_key")?;
            let kb = r.slice_from(ks);
            CborReader::check_key_order(prev, kb)?;
            prev = Some(kb);
            match k {
                "track_id" => tid = Some(read_track_id(r, "track_id")?),
                "items" => items = Some(Arc::from(decode_items_array(r, 4)?)),
                _ => {
                    let _ = r.skip_canonical_item_at_depth(4)?;
                }
            }
        }
        updates.push((req(tid, "track_id")?, req(items, "items")?));
    }
    Ok(updates)
}

#[derive(Default)]
struct OpAcc {
    op: Option<String>,
    track_id: Option<TrackId>,
    kind: Option<TrackKind>,
    name: Option<String>,
    muted_bool: Option<bool>,
    muted_opt: Option<Option<bool>>,
    locked_opt: Option<Option<bool>>,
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
                self.locked_opt = Some(if r.peek_is_null()? {
                    r.consume_null("locked")?;
                    None
                } else {
                    Some(r.read_bool("locked")?)
                });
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
                items: Arc::from(req(self.items, "items")?),
            }),
            "set_track_state" => Ok(KernelOp::SetTrackState {
                track_id: req(self.track_id, "track_id")?,
                muted: req(self.muted_opt, "muted")?,
                locked: req(self.locked_opt, "locked")?,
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
