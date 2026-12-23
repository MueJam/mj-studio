use std::collections::{HashMap, HashSet};
use std::num::NonZeroU32;

use crate::index::{ActiveItemRef, FramePlanBuffer, TimelineIntervalIndex, resolve_item};
use crate::model::{
    AudioStemRole, Clip, ClipId, GeneratorPayload, MAX_TRACKS, MediaPayload, Track, TrackItem,
    TrackKind,
};
use crate::spatial::{CanvasDimensions, MasterDimensions, evaluate_clip_spatial_with_caption_box};
use crate::store::TimelineSnapshot;
use crate::time::NonNegativeFlicks;

use super::rules::{ClipLoc, clip_finding};
use super::{
    CaptionBoxHint, FindingSink, PauseGapBounds, Stage1VerifyConfig, VerifierCode, VerifierSeverity,
};

fn fallback_caption_box(clip: &Clip) -> Option<MasterDimensions> {
    let (w, h) = match clip.payload() {
        MediaPayload::Caption(c) => {
            let px = f64::from(c.font_size_px()).max(1.0);
            (px.ceil() as u32, (px * 1.2).ceil() as u32)
        }
        MediaPayload::Generator(GeneratorPayload::Caption(_)) => (32, 32),
        _ => return None,
    };
    Some(MasterDimensions::new(
        NonZeroU32::new(w.max(1))?,
        NonZeroU32::new(h.max(1))?,
    ))
}

fn check_clip_spatial_bounds(
    loc: ClipLoc<'_>,
    cfg: &crate::model::TimelineConfig,
    safe_px: [f64; 4],
    hint_map: &HashMap<&str, MasterDimensions>,
    sink: &mut FindingSink,
) {
    let is_caption = matches!(
        loc.clip.payload(),
        MediaPayload::Caption(_) | MediaPayload::Generator(GeneratorPayload::Caption(_))
    );
    let box_hint = if is_caption {
        hint_map
            .get(loc.clip.clip_id().as_str())
            .copied()
            .or_else(|| fallback_caption_box(loc.clip))
    } else {
        None
    };
    let plan = match evaluate_clip_spatial_with_caption_box(cfg, loc.clip, box_hint) {
        Ok(Some(p)) => p,
        Ok(None) => return,
        Err(_) => {
            sink.push(clip_finding(
                VerifierCode::NonFiniteMetricInput,
                VerifierSeverity::HardFail,
                loc,
                f64::INFINITY,
                0.0,
            ));
            return;
        }
    };
    let rect = plan.aabb_canvas_px();
    if is_caption {
        let [safe_l, safe_t, safe_r, safe_b] = safe_px;
        let inside = rect.min_x() >= safe_l
            && rect.max_x() <= safe_r
            && rect.min_y() >= safe_t
            && rect.max_y() <= safe_b;
        if !inside {
            let overshoot = (safe_l - rect.min_x())
                .max(rect.max_x() - safe_r)
                .max(safe_t - rect.min_y())
                .max(rect.max_y() - safe_b);
            sink.push(clip_finding(
                VerifierCode::CaptionSafeZoneViolation,
                VerifierSeverity::HardFail,
                loc,
                overshoot,
                0.0,
            ));
        }
    } else if !rect.intersects_canvas(CanvasDimensions::new(cfg.width_px(), cfg.height_px())) {
        sink.push(clip_finding(
            VerifierCode::OffCanvasVisualWarning,
            VerifierSeverity::Warning,
            loc,
            rect.min_x(),
            f64::from(cfg.width_px().get()),
        ));
    }
}

pub(crate) fn check_spatial_and_safe_zones(
    snapshot: &TimelineSnapshot,
    config: &Stage1VerifyConfig,
    hints: &[CaptionBoxHint],
    sink: &mut FindingSink,
) {
    let hint_map: HashMap<&str, MasterDimensions> = hints
        .iter()
        .map(|h| (h.clip_id.as_str(), h.box_dims))
        .collect();
    let cfg = snapshot.config();
    let cw = f64::from(cfg.width_px().get());
    let ch = f64::from(cfg.height_px().get());
    let safe_px = [
        config.safe_zone.left * cw,
        config.safe_zone.top * ch,
        config.safe_zone.right * cw,
        config.safe_zone.bottom * ch,
    ];
    for (t_idx, track) in snapshot.tracks().iter().enumerate() {
        for (i_idx, item) in track.items().iter().enumerate() {
            if sink.is_full() {
                return;
            }
            if let TrackItem::Clip(clip) = item {
                let loc = ClipLoc {
                    t_idx,
                    i_idx,
                    track,
                    clip,
                };
                check_clip_spatial_bounds(loc, cfg, safe_px, &hint_map, sink);
            }
        }
    }
}

fn is_visible_visual_clip(track: &Track, clip: &Clip) -> bool {
    if track.muted() {
        return false;
    }
    let Some(tf) = clip.transform() else {
        return false;
    };
    tf.opacity_norm() > f64::EPSILON
        && tf.scale_x().abs() > f64::EPSILON
        && tf.scale_y().abs() > f64::EPSILON
}

fn any_hit_visible(snapshot: &TimelineSnapshot, hits: &[ActiveItemRef]) -> bool {
    hits.iter().any(|h| {
        if h.track_muted() {
            return false;
        }
        resolve_item(snapshot, *h).is_some_and(|(trk, itm)| {
            itm.as_clip()
                .is_some_and(|c| is_visible_visual_clip(trk, c))
        })
    })
}

pub(crate) fn check_visual_coverage(
    snapshot: &TimelineSnapshot,
    index: &TimelineIntervalIndex,
    sink: &mut FindingSink,
) {
    let Some((m_idx, main_track)) = snapshot
        .tracks()
        .iter()
        .enumerate()
        .find(|(_, t)| t.kind() == TrackKind::Main)
    else {
        return;
    };
    let mut hits = [ActiveItemRef::EMPTY; MAX_TRACKS * 2];
    let mut overflow_buf = FramePlanBuffer::default();
    for (i_idx, item) in main_track.items().iter().enumerate() {
        if sink.is_full() {
            return;
        }
        let TrackItem::Clip(main_clip) = item else {
            continue;
        };
        let mid_raw =
            main_clip.start_flicks().as_i64() + (main_clip.duration_flicks().as_i64() / 2);
        let Ok(mid) = NonNegativeFlicks::try_new(mid_raw) else {
            continue;
        };
        let res = index.query_frame_plan_into_slice(mid, &mut hits);
        let mut any_visible = any_hit_visible(snapshot, &hits[..res.written()]);
        if !any_visible && res.truncated() {
            index.query_frame_plan(mid, &mut overflow_buf);
            any_visible = any_hit_visible(snapshot, overflow_buf.hits());
        }
        if !any_visible {
            let loc = ClipLoc {
                t_idx: m_idx,
                i_idx,
                track: main_track,
                clip: main_clip,
            };
            sink.push(clip_finding(
                VerifierCode::BlankVisualCoverage,
                VerifierSeverity::HardFail,
                loc,
                0.0,
                1.0,
            ));
        }
    }
}

pub(crate) fn check_pause_gaps(
    snapshot: &TimelineSnapshot,
    bounds: PauseGapBounds,
    dramatic_beats: &[ClipId],
    sink: &mut FindingSink,
) {
    let beat_set: HashSet<&str> = dramatic_beats.iter().map(ClipId::as_str).collect();
    let min_f = bounds.min_pause_flicks.as_i64();
    let max_f = bounds.max_pause_flicks.as_i64();
    for (t_idx, track) in snapshot.tracks().iter().enumerate() {
        if track.kind() != TrackKind::Audio || track.muted() {
            continue;
        }
        let mut prev_end: Option<i64> = None;
        let mut prev_is_beat = false;
        for (i_idx, item) in track.items().iter().enumerate() {
            if sink.is_full() {
                return;
            }
            let TrackItem::Clip(clip) = item else {
                continue;
            };
            let is_voice = matches!(
                clip.payload(),
                MediaPayload::Audio(a) if a.role() == AudioStemRole::Voice
            );
            if !is_voice {
                continue;
            }
            let cur_is_beat = beat_set.contains(clip.clip_id().as_str());
            if let Some(pe) = prev_end {
                let gap_flicks = clip.start_flicks().as_i64() - pe;
                if !prev_is_beat && !cur_is_beat && (gap_flicks < min_f || gap_flicks > max_f) {
                    let limit = if gap_flicks < min_f { min_f } else { max_f };
                    let loc = ClipLoc {
                        t_idx,
                        i_idx,
                        track,
                        clip,
                    };
                    sink.push(clip_finding(
                        VerifierCode::PauseGapOutOfBounds,
                        VerifierSeverity::HardFail,
                        loc,
                        gap_flicks as f64,
                        limit as f64,
                    ));
                }
            }
            let cur_end = clip.end_flicks().as_i64();
            prev_end = Some(prev_end.map_or(cur_end, |p| p.max(cur_end)));
            prev_is_beat = cur_is_beat;
        }
    }
}
