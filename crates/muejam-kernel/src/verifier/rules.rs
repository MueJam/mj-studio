use std::collections::HashMap;

use crate::anchor::{AnchorEval, evaluate_anchor_start};
use crate::model::{
    Clip, GeneratorPayload, MAX_ANCHOR_DEPTH, MAX_CLIPS_PER_TRACK, MAX_TOTAL_CLIPS, MAX_TRACKS,
    MediaPayload, Track, TrackItem, TrackKind,
};
use crate::store::TimelineSnapshot;
use crate::time::NonNegativeFlicks;

use super::{
    AvSyncProbe, FindingSink, Stage1VerifyConfig, VerifierCode, VerifierFinding, VerifierSeverity,
};

pub(crate) type ClipIndexMap<'a> = HashMap<&'a str, (usize, usize, &'a Track, &'a Clip)>;

#[derive(Copy, Clone)]
pub(crate) struct ClipLoc<'a> {
    pub(crate) t_idx: usize,
    pub(crate) i_idx: usize,
    pub(crate) track: &'a Track,
    pub(crate) clip: &'a Clip,
}

pub(crate) fn clip_finding(
    code: VerifierCode,
    severity: VerifierSeverity,
    loc: ClipLoc<'_>,
    measured: f64,
    limit: f64,
) -> VerifierFinding {
    VerifierFinding {
        code,
        severity,
        track_index: u32::try_from(loc.t_idx).ok(),
        item_index: u32::try_from(loc.i_idx).ok(),
        track_id: Some(loc.track.track_id().clone()),
        clip_id: Some(loc.clip.clip_id().clone()),
        timestamp_flicks: Some(loc.clip.start_flicks()),
        measured,
        limit,
    }
}

fn active_audio_gain(track: &Track, clip: &Clip) -> Option<f64> {
    if track.muted() {
        return None;
    }
    match clip.payload() {
        MediaPayload::Audio(a) => Some(a.gain_linear().as_f64()),
        MediaPayload::Video(v) if v.has_embedded_audio() && !v.audio_muted() => {
            Some(v.gain_linear().as_f64())
        }
        MediaPayload::Generator(GeneratorPayload::Audio(g)) => Some(g.gain_linear().as_f64()),
        _ => None,
    }
}

fn push_hard_clip_err(
    sink: &mut FindingSink,
    code: VerifierCode,
    loc: ClipLoc<'_>,
    measured: f64,
    limit: f64,
) {
    sink.push(clip_finding(
        code,
        VerifierSeverity::HardFail,
        loc,
        measured,
        limit,
    ));
}

fn find_direct_parent_checked<'a>(
    loc: ClipLoc<'_>,
    clip_map: &ClipIndexMap<'a>,
    sink: &mut FindingSink,
) -> Option<&'a Clip> {
    let anchor = loc.clip.anchor()?;
    if loc.track.kind() == TrackKind::Main {
        push_hard_clip_err(sink, VerifierCode::AnchorNotAllowedOnMain, loc, 1.0, 0.0);
        return None;
    }
    let mut visited: [&str; MAX_ANCHOR_DEPTH + 1] = [""; MAX_ANCHOR_DEPTH + 1];
    visited[0] = loc.clip.clip_id().as_str();
    let mut cursor = anchor.parent_clip_id().as_str();
    let mut direct_parent: Option<&'a Clip> = None;
    for hop in 1..=MAX_ANCHOR_DEPTH {
        if visited[..hop].contains(&cursor) {
            push_hard_clip_err(
                sink,
                VerifierCode::AnchorCycleOrDepthExceeded,
                loc,
                hop as f64,
                MAX_ANCHOR_DEPTH as f64,
            );
            return None;
        }
        let Some(&(_, _, _, p_clip)) = clip_map.get(cursor) else {
            let s_pts = anchor.source_pts_flicks().as_i64() as f64;
            push_hard_clip_err(sink, VerifierCode::OrphanedAnchor, loc, s_pts, 0.0);
            return None;
        };
        if hop == 1 {
            direct_parent = Some(p_clip);
        }
        let Some(next) = p_clip.anchor() else {
            return direct_parent;
        };
        visited[hop] = cursor;
        cursor = next.parent_clip_id().as_str();
    }
    push_hard_clip_err(
        sink,
        VerifierCode::AnchorCycleOrDepthExceeded,
        loc,
        (MAX_ANCHOR_DEPTH + 1) as f64,
        MAX_ANCHOR_DEPTH as f64,
    );
    None
}

fn verify_anchor_sync(
    loc: ClipLoc<'_>,
    clip_map: &ClipIndexMap<'_>,
    config: &Stage1VerifyConfig,
    sink: &mut FindingSink,
) {
    let Some(anchor) = loc.clip.anchor() else {
        return;
    };
    let Some(parent) = find_direct_parent_checked(loc, clip_map, sink) else {
        return;
    };
    match evaluate_anchor_start(parent, anchor.source_pts_flicks()) {
        Ok(AnchorEval::InSync { start_flicks }) => {
            let drift = (i128::from(loc.clip.start_flicks().as_i64())
                - i128::from(start_flicks.as_i64()))
            .abs();
            if drift > i128::from(config.max_av_sync_drift_flicks) {
                push_hard_clip_err(
                    sink,
                    VerifierCode::AvSyncDrift,
                    loc,
                    drift as f64,
                    config.max_av_sync_drift_flicks as f64,
                );
            }
        }
        Ok(AnchorEval::Orphaned { .. }) | Err(_) => push_hard_clip_err(
            sink,
            VerifierCode::OrphanedAnchor,
            loc,
            anchor.source_pts_flicks().as_i64() as f64,
            0.0,
        ),
    }
}

fn push_item_err(
    sink: &mut FindingSink,
    code: VerifierCode,
    t_idx: usize,
    i_idx: usize,
    track: &Track,
    item: &TrackItem,
    bounds: (f64, f64),
) {
    sink.push(VerifierFinding {
        code,
        severity: VerifierSeverity::HardFail,
        track_index: u32::try_from(t_idx).ok(),
        item_index: u32::try_from(i_idx).ok(),
        track_id: Some(track.track_id().clone()),
        clip_id: Some(item.item_id().clone()),
        timestamp_flicks: Some(item.start_flicks()),
        measured: bounds.0,
        limit: bounds.1,
    });
}

fn scan_track_items<'a>(
    t_idx: usize,
    track: &'a Track,
    config: &Stage1VerifyConfig,
    clip_map: &mut ClipIndexMap<'a>,
    sink: &mut FindingSink,
) {
    let mut expected_main_start = NonNegativeFlicks::ZERO;
    for (i_idx, item) in track.items().iter().enumerate() {
        if track.kind() == TrackKind::Main {
            if item.start_flicks() != expected_main_start {
                let b = (
                    item.start_flicks().as_i64() as f64,
                    expected_main_start.as_i64() as f64,
                );
                push_item_err(
                    sink,
                    VerifierCode::MagneticTrackNotContiguous,
                    t_idx,
                    i_idx,
                    track,
                    item,
                    b,
                );
            }
            expected_main_start = item.end_flicks();
        }
        match item {
            TrackItem::Gap(_) if track.kind() != TrackKind::Main => {
                push_item_err(
                    sink,
                    VerifierCode::GapOnNonMainTrack,
                    t_idx,
                    i_idx,
                    track,
                    item,
                    (1.0, 0.0),
                );
            }
            TrackItem::Gap(_) => {}
            TrackItem::Clip(clip) => {
                clip_map.insert(clip.clip_id().as_str(), (t_idx, i_idx, track, clip));
                let loc = ClipLoc {
                    t_idx,
                    i_idx,
                    track,
                    clip,
                };
                if !clip.payload().is_allowed_on_track(track.kind()) {
                    push_hard_clip_err(sink, VerifierCode::InvalidMediaTrackBinding, loc, 1.0, 0.0);
                }
                if let Some(gain) = active_audio_gain(track, clip)
                    && gain > config.max_clip_gain_linear
                {
                    push_hard_clip_err(
                        sink,
                        VerifierCode::ExcessiveClipGain,
                        loc,
                        gain,
                        config.max_clip_gain_linear,
                    );
                }
            }
        }
    }
}

pub(crate) fn check_structure_media_gain_and_anchors<'a>(
    snapshot: &'a TimelineSnapshot,
    config: &Stage1VerifyConfig,
    sink: &mut FindingSink,
) -> ClipIndexMap<'a> {
    if snapshot.track_count() > MAX_TRACKS || snapshot.total_item_count() > MAX_TOTAL_CLIPS {
        sink.push(VerifierFinding {
            code: VerifierCode::TimelineBoundsExceeded,
            severity: VerifierSeverity::HardFail,
            track_index: None,
            item_index: None,
            track_id: None,
            clip_id: None,
            timestamp_flicks: None,
            measured: snapshot.total_item_count() as f64,
            limit: MAX_TOTAL_CLIPS as f64,
        });
    }
    let mut clip_map: ClipIndexMap<'a> = HashMap::with_capacity(snapshot.total_item_count());
    for (t_idx, track) in snapshot.tracks().iter().enumerate() {
        if track.len() > MAX_CLIPS_PER_TRACK {
            sink.push(VerifierFinding {
                code: VerifierCode::TimelineBoundsExceeded,
                severity: VerifierSeverity::HardFail,
                track_index: u32::try_from(t_idx).ok(),
                item_index: None,
                track_id: Some(track.track_id().clone()),
                clip_id: None,
                timestamp_flicks: None,
                measured: track.len() as f64,
                limit: MAX_CLIPS_PER_TRACK as f64,
            });
        }
        scan_track_items(t_idx, track, config, &mut clip_map, sink);
    }
    for (t_idx, track) in snapshot.tracks().iter().enumerate() {
        for (i_idx, item) in track.items().iter().enumerate() {
            if sink.is_full() {
                return clip_map;
            }
            if let TrackItem::Clip(clip) = item {
                let loc = ClipLoc {
                    t_idx,
                    i_idx,
                    track,
                    clip,
                };
                verify_anchor_sync(loc, &clip_map, config, sink);
            }
        }
    }
    clip_map
}

pub(crate) fn check_av_sync_probes(
    clip_map: &ClipIndexMap<'_>,
    config: &Stage1VerifyConfig,
    probes: &[AvSyncProbe],
    sink: &mut FindingSink,
) {
    for probe in probes {
        if sink.is_full() {
            break;
        }
        let Some(&(_, _, _, v_clip)) = clip_map.get(probe.video_clip_id.as_str()) else {
            continue;
        };
        let Some(&(at_idx, ai_idx, a_track, a_clip)) = clip_map.get(probe.audio_clip_id.as_str())
        else {
            continue;
        };
        let actual_offset =
            i128::from(a_clip.start_flicks().as_i64()) - i128::from(v_clip.start_flicks().as_i64());
        let drift = (actual_offset - i128::from(probe.expected_offset_flicks)).abs();
        if drift > i128::from(config.max_av_sync_drift_flicks) {
            let loc = ClipLoc {
                t_idx: at_idx,
                i_idx: ai_idx,
                track: a_track,
                clip: a_clip,
            };
            push_hard_clip_err(
                sink,
                VerifierCode::AvSyncDrift,
                loc,
                drift as f64,
                config.max_av_sync_drift_flicks as f64,
            );
        }
    }
}
