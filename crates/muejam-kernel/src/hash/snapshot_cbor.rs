use crate::model::{
    Clip, ContentAnchor, FitMode, Gap, SpatialTransform, TimelineConfig, Track, TrackItem,
    TrackKind,
};
use crate::store::TimelineSnapshot;

use super::cbor::{CborSink, CborWriter};
use super::creative_cbor::write_creative_meta;
use super::error::{HashError, SCHEMA_VERSION};
use super::payload_cbor::{color_space_str, write_payload};

const fn track_kind_str(kind: TrackKind) -> &'static str {
    match kind {
        TrackKind::Main => "main",
        TrackKind::Overlay => "overlay",
        TrackKind::Audio => "audio",
        TrackKind::Caption => "caption",
    }
}

const fn fit_mode_str(fm: FitMode) -> &'static str {
    match fm {
        FitMode::Contain => "contain",
        FitMode::Cover => "cover",
        FitMode::Native => "native",
    }
}

/// Writes canonical logical `TimelineSnapshot` CBOR into any `CborSink` (`Vec<u8>` or `blake3::Hasher`).
///
/// Explicitly excludes ephemeral `snapshot_rev` / `track_rev` and sorts tracks by `track_id`
/// and items by `(start_flicks, item_id)` (`SRS §3.2`, `ADR-0003`).
pub(crate) fn write_canonical_snapshot<S: CborSink>(
    w: &mut CborWriter<S>,
    snapshot: &TimelineSnapshot,
) -> Result<(), HashError> {
    w.write_map_header(3);
    w.write_text("config");
    write_config(w, snapshot.config());
    w.write_text("tracks");
    let mut sorted_tracks: Vec<&Track> = snapshot.tracks().iter().map(AsRef::as_ref).collect();
    sorted_tracks.sort_by(|a, b| a.track_id().as_str().cmp(b.track_id().as_str()));
    w.write_array_header(sorted_tracks.len());
    for track in sorted_tracks {
        write_track(w, track)?;
    }
    w.write_text("schema_ver");
    w.write_u64(u64::from(SCHEMA_VERSION));
    Ok(())
}

fn write_config<S: CborSink>(w: &mut CborWriter<S>, cfg: &TimelineConfig) {
    w.write_map_header(6);
    w.write_text("fps_den");
    w.write_u64(u64::from(cfg.fps_rate().den()));
    w.write_text("fps_num");
    w.write_u64(u64::from(cfg.fps_rate().num()));
    w.write_text("width_px");
    w.write_u64(u64::from(cfg.width_px().get()));
    w.write_text("height_px");
    w.write_u64(u64::from(cfg.height_px().get()));
    w.write_text("color_space");
    w.write_text(color_space_str(cfg.color_space()));
    w.write_text("audio_sample_rate_hz");
    w.write_u64(u64::from(cfg.audio_sample_rate_hz().get()));
}

fn write_track<S: CborSink>(w: &mut CborWriter<S>, track: &Track) -> Result<(), HashError> {
    w.write_map_header(7);
    w.write_text("kind");
    w.write_text(track_kind_str(track.kind()));
    w.write_text("name");
    w.write_text(track.name());
    w.write_text("items");
    let mut sorted_items: Vec<&TrackItem> = track.items().iter().collect();
    sorted_items.sort_by(|a, b| {
        a.start_flicks()
            .cmp(&b.start_flicks())
            .then_with(|| a.item_id().as_str().cmp(b.item_id().as_str()))
    });
    w.write_array_header(sorted_items.len());
    for item in sorted_items {
        write_track_item(w, item)?;
    }
    w.write_text("muted");
    w.write_bool(track.muted());
    w.write_text("hidden");
    w.write_bool(track.hidden());
    w.write_text("locked");
    w.write_bool(track.locked());
    w.write_text("track_id");
    w.write_text(track.track_id().as_str());
    Ok(())
}

pub(crate) fn write_track_item<S: CborSink>(
    w: &mut CborWriter<S>,
    item: &TrackItem,
) -> Result<(), HashError> {
    match item {
        TrackItem::Clip(c) => write_clip(w, c),
        TrackItem::Gap(g) => {
            write_gap(w, g);
            Ok(())
        }
    }
}

pub(crate) fn write_gap<S: CborSink>(w: &mut CborWriter<S>, gap: &Gap) {
    w.write_map_header(4);
    w.write_text("kind");
    w.write_text("gap");
    w.write_text("gap_id");
    w.write_text(gap.gap_id().as_str());
    w.write_text("start_flicks");
    w.write_i64(gap.start_flicks().as_i64());
    w.write_text("duration_flicks");
    w.write_i64(gap.duration_flicks().as_i64());
}

pub(crate) fn write_clip<S: CborSink>(w: &mut CborWriter<S>, clip: &Clip) -> Result<(), HashError> {
    let has_creative = !clip.creative().is_empty();
    w.write_map_header(if has_creative { 7 } else { 6 });
    w.write_text("kind");
    w.write_text("clip");
    w.write_text("anchor");
    match clip.anchor() {
        Some(a) => write_anchor(w, a),
        None => w.write_null(),
    }
    w.write_text("clip_id");
    w.write_text(clip.clip_id().as_str());
    w.write_text("payload");
    write_payload(w, clip.payload())?;
    if has_creative {
        w.write_text("creative");
        write_creative_meta(w, clip.creative())?;
    }
    w.write_text("start_flicks");
    w.write_i64(clip.start_flicks().as_i64());
    w.write_text("duration_flicks");
    w.write_i64(clip.duration_flicks().as_i64());
    Ok(())
}

fn write_anchor<S: CborSink>(w: &mut CborWriter<S>, a: &ContentAnchor) {
    w.write_map_header(2);
    w.write_text("parent_clip_id");
    w.write_text(a.parent_clip_id().as_str());
    w.write_text("source_pts_flicks");
    w.write_i64(a.source_pts_flicks().as_i64());
}

pub(crate) fn write_transform<S: CborSink>(
    w: &mut CborWriter<S>,
    tf: &SpatialTransform,
) -> Result<(), HashError> {
    w.write_map_header(9);
    w.write_text("scale_x");
    w.write_f64(tf.scale_x())?;
    w.write_text("scale_y");
    w.write_f64(tf.scale_y())?;
    w.write_text("fit_mode");
    w.write_text(fit_mode_str(tf.fit_mode()));
    w.write_text("opacity_norm");
    w.write_f64(tf.opacity_norm())?;
    w.write_text("rotation_rad");
    w.write_f64(tf.rotation_rad())?;
    w.write_text("anchor_x_norm");
    w.write_f64(tf.anchor_x_norm())?;
    w.write_text("anchor_y_norm");
    w.write_f64(tf.anchor_y_norm())?;
    w.write_text("position_x_norm");
    w.write_f64(tf.position_x_norm())?;
    w.write_text("position_y_norm");
    w.write_f64(tf.position_y_norm())?;
    Ok(())
}
