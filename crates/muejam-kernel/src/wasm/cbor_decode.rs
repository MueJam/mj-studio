use std::sync::Arc;

use crate::hash::HashError;
use crate::hash::cbor::CborReader;
use crate::model::{
    ClipId, MAX_CLIPS_PER_TRACK, MAX_TRACKS, TimelineConfig, TrackId, TrackItem, TrackKind,
};
use crate::store::TimelineSnapshot;
use crate::time::RationalRate;

use super::cbor_decode_payload::{decode_track_item, parse_color_space, read_nz_u32};
use super::codec::KernelAbiError;

pub(super) fn req<T>(opt: Option<T>, field: &'static str) -> Result<T, HashError> {
    opt.ok_or(HashError::MissingRequiredField { field })
}

pub(super) fn parse_track_kind(raw: &str) -> Result<TrackKind, HashError> {
    match raw {
        "main" => Ok(TrackKind::Main),
        "overlay" => Ok(TrackKind::Overlay),
        "audio" => Ok(TrackKind::Audio),
        "caption" => Ok(TrackKind::Caption),
        _ => Err(HashError::InvalidFieldValue { field: "kind" }),
    }
}

pub(super) fn read_track_id(
    r: &mut CborReader<'_>,
    field: &'static str,
) -> Result<TrackId, HashError> {
    TrackId::try_new(r.read_text(field)?).map_err(|_| HashError::InvalidFieldValue { field })
}

pub(super) fn read_clip_id(
    r: &mut CborReader<'_>,
    field: &'static str,
) -> Result<ClipId, HashError> {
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
    hidden: bool,
    items: Vec<TrackItem>,
}

pub(super) fn decode_items_array(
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
    let (mut muted, mut locked, mut hidden, mut items) = (None, None, None, None);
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
            "hidden" => hidden = Some(r.read_bool("hidden")?),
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
        hidden: hidden.unwrap_or(false),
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
    let mut states: Vec<(TrackId, bool, bool, bool)> = Vec::with_capacity(decoded_tracks.len());
    for t in decoded_tracks {
        snap = snap.add_track(t.track_id.clone(), t.kind, &t.name)?;
        if !t.items.is_empty() {
            batch.push((t.track_id.clone(), t.items));
        }
        if t.muted || t.locked || t.hidden {
            states.push((t.track_id, t.muted, t.locked, t.hidden));
        }
    }
    if !batch.is_empty() {
        snap = snap.replace_tracks_batch(batch)?;
    }
    for (tid, muted, locked, hidden) in states {
        snap = snap.set_track_state(&tid, Some(muted), Some(locked), Some(hidden))?;
    }
    Ok(TimelineSnapshot::from_validated(
        0,
        *snap.config(),
        Arc::clone(snap.tracks_arc()),
        snap.total_item_count(),
    ))
}

pub(super) type TrackBatchUpdates = Vec<(TrackId, Arc<[TrackItem]>)>;

pub(super) fn decode_batch_updates(
    r: &mut CborReader<'_>,
) -> Result<TrackBatchUpdates, KernelAbiError> {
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
