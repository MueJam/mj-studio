mod common;

use std::time::Instant;

use muejam_kernel::index::TimelineIntervalIndex;
use muejam_kernel::model::{
    AssetSha256, CaptionPayload, Clip, ColorSpaceId, FitMode, GainLinear, MediaPayload,
    SpatialTransform, SpatialTransformSpec, SpeedMultiplier, StoreError, TrackItem, TrackKind,
    VideoPayload, VideoPayloadSpec,
};
use muejam_kernel::spatial::MasterDimensions;
use muejam_kernel::verifier::{
    AvSyncProbe, CaptionBoxHint, FrameLumaInput, MAX_VERIFIER_VIOLATIONS, Stage1VerifyConfig,
    Stage1VerifyInput, VerifierCode, VerifierSeverity, verify_stage1, verify_stage1_with_index,
};
use muejam_kernel::{DurationFlicks, FLICKS_PER_SECOND, NonNegativeFlicks, TimelineSnapshot};

use common::{
    VALID_SHA, anchor_to, audio_clip, base_snapshot, caption_clip, cid, dur_sec, flicks,
    image_clip, nz, sec, tid, video_clip,
};

fn custom_video(
    id: &str,
    start: NonNegativeFlicks,
    dur: DurationFlicks,
    tf: SpatialTransform,
    gain: f64,
    audio_muted: bool,
) -> Result<Clip, StoreError> {
    let payload = MediaPayload::Video(VideoPayload::new(VideoPayloadSpec {
        asset_sha256: AssetSha256::try_new(VALID_SHA)?,
        master_width_px: nz(1920),
        master_height_px: nz(1080),
        color_space: ColorSpaceId::Rec709,
        source_in_flicks: NonNegativeFlicks::ZERO,
        speed: SpeedMultiplier::ONE,
        transform: tf,
        has_embedded_audio: true,
        gain_linear: GainLinear::try_new(gain)?,
        audio_muted,
    }));
    Clip::try_new(cid(id)?, start, dur, payload, None)
}

fn custom_caption(
    id: &str,
    start: NonNegativeFlicks,
    dur: DurationFlicks,
    pos_x: f64,
    pos_y: f64,
) -> Result<Clip, StoreError> {
    let tf = SpatialTransform::try_new(SpatialTransformSpec {
        position_x_norm: pos_x,
        position_y_norm: pos_y,
        fit_mode: FitMode::Native,
        ..SpatialTransformSpec::identity()
    })?;
    let payload = MediaPayload::Caption(CaptionPayload::try_new("Hello", "Inter", 48.0, tf)?);
    Clip::try_new(cid(id)?, start, dur, payload, None)
}

#[test]
fn verifier_catches_1_flick_av_sync_drift_and_out_of_range_orphaned_anchor() {
    let (base, main_id, ov_id, _) = base_snapshot().expect("base");
    let aud_id = tid("t_aud").expect("aud");
    let c1 = video_clip("c1", sec(0), dur_sec(4), sec(0), 2.0, None).expect("c1");
    // Exact Eq. (3) for s_pts=2s at 2x is start=1s; place drifted by +1 flick!
    let o_drift = image_clip(
        "o_drift",
        flicks(FLICKS_PER_SECOND + 1),
        dur_sec(1),
        anchor_to("c1", sec(2)).expect("a"),
    )
    .expect("od");
    // Out-of-source-range s_pts=20s (parent source_out=8s) -> OrphanedAnchor.
    let o_orphan = image_clip(
        "o_orphan",
        sec(2),
        dur_sec(1),
        anchor_to("c1", sec(20)).expect("ao"),
    )
    .expect("oo");
    let a1 = audio_clip("a1", flicks(1), dur_sec(4), sec(0), 1.0, None).expect("a1");
    let snap = base
        .add_track(aud_id.clone(), TrackKind::Audio, "Audio")
        .expect("add")
        .insert_clip(&main_id, c1)
        .expect("ic1")
        .insert_clip(&ov_id, o_drift)
        .expect("iod")
        .insert_clip(&ov_id, o_orphan)
        .expect("ioo")
        .insert_clip(&aud_id, a1)
        .expect("ia1");

    let probes = [AvSyncProbe {
        video_clip_id: cid("c1").expect("c1"),
        audio_clip_id: cid("a1").expect("a1"),
        expected_offset_flicks: 0,
    }];
    let input = Stage1VerifyInput {
        av_sync_probes: &probes,
        ..Stage1VerifyInput::default()
    };
    let report = verify_stage1(&snap, &Stage1VerifyConfig::default(), &input);
    assert!(!report.passed());
    assert!(report.findings().iter().any(|f| {
        f.code == VerifierCode::AvSyncDrift
            && f.clip_id.as_ref() == Some(&cid("o_drift").expect("id"))
    }));
    assert!(report.findings().iter().any(|f| {
        f.code == VerifierCode::OrphanedAnchor
            && f.clip_id.as_ref() == Some(&cid("o_orphan").expect("id"))
    }));
    assert!(report.findings().iter().any(|f| {
        f.code == VerifierCode::AvSyncDrift && f.clip_id.as_ref() == Some(&cid("a1").expect("id"))
    }));
}

#[test]
fn verifier_catches_caption_safe_zone_and_warns_only_on_off_canvas_video() {
    let (base, main_id, ov_id, cap_id) = base_snapshot().expect("base");
    let c1 = video_clip("c1", sec(0), dur_sec(4), sec(0), 1.0, None).expect("c1");
    let off_tf = SpatialTransform::try_new(SpatialTransformSpec {
        position_x_norm: 3.0,
        position_y_norm: 0.5,
        ..SpatialTransformSpec::identity()
    })
    .expect("tf");
    let ov_off = custom_video("ov_off", sec(0), dur_sec(4), off_tf, 1.0, true).expect("off");
    let cap_ok = custom_caption("cap_ok", sec(0), dur_sec(2), 0.5, 0.5).expect("ok");
    let snap_ok = base
        .insert_clip(&main_id, c1)
        .expect("ic1")
        .insert_clip(&ov_id, ov_off)
        .expect("io")
        .insert_clip(&cap_id, cap_ok)
        .expect("ic");

    // Off-canvas non-caption video is Warning only -> report.passed() stays true!
    let rep_ok = verify_stage1(
        &snap_ok,
        &Stage1VerifyConfig::default(),
        &Stage1VerifyInput::default(),
    );
    assert!(rep_ok.passed());
    assert!(rep_ok.findings().iter().any(|f| {
        f.code == VerifierCode::OffCanvasVisualWarning && f.severity == VerifierSeverity::Warning
    }));

    // Caption pushed to bottom edge fails fallback box; centered caption with huge measured box fails too.
    let cap_edge = custom_caption("cap_edge", sec(2), dur_sec(2), 0.5, 0.98).expect("edge");
    let snap_bad = snap_ok.insert_clip(&cap_id, cap_edge).expect("ib");
    let hints = [CaptionBoxHint {
        clip_id: cid("cap_ok").expect("id"),
        box_dims: MasterDimensions::new(nz(1900), nz(200)),
    }];
    let rep_bad = verify_stage1(
        &snap_bad,
        &Stage1VerifyConfig::default(),
        &Stage1VerifyInput {
            caption_boxes: &hints,
            ..Stage1VerifyInput::default()
        },
    );
    assert!(!rep_bad.passed());
    let sz_hits: Vec<_> = rep_bad
        .findings()
        .iter()
        .filter(|f| {
            f.code == VerifierCode::CaptionSafeZoneViolation
                && f.severity == VerifierSeverity::HardFail
        })
        .collect();
    assert_eq!(sz_hits.len(), 2);
}

#[test]
fn verifier_catches_blank_luma_u8_normalized_and_non_finite_samples() {
    let (base, main_id, _, _) = base_snapshot().expect("base");
    let invisible_tf = SpatialTransform::try_new(SpatialTransformSpec {
        opacity_norm: 0.0,
        ..SpatialTransformSpec::identity()
    })
    .expect("tf");
    let blank_clip = custom_video("v0", sec(0), dur_sec(4), invisible_tf, 1.0, true).expect("v0");
    let snap = base.insert_clip(&main_id, blank_clip).expect("i");

    // 1-LSB banding in u8 (128, 129, ...) has normalized variance (0.5/255)^2 ~= 3.8e-6 < 1e-4.
    let banded_u8 = [128u8, 129, 128, 129, 128, 129, 128, 129];
    let solid_f32 = [0.0f32; 16];
    let textured_u8 = [10u8, 240, 20, 230, 15, 245, 25, 220];
    let nan_f32 = [0.5f32, f32::NAN, 0.2];
    let luma = [
        FrameLumaInput::SamplesU8 {
            timestamp_flicks: sec(0),
            luma_y: &banded_u8,
        },
        FrameLumaInput::SamplesF32 {
            timestamp_flicks: sec(1),
            luma_y: &solid_f32,
        },
        FrameLumaInput::SamplesU8 {
            timestamp_flicks: sec(2),
            luma_y: &textured_u8,
        },
        FrameLumaInput::SamplesF32 {
            timestamp_flicks: sec(3),
            luma_y: &nan_f32,
        },
    ];
    let rep = verify_stage1(
        &snap,
        &Stage1VerifyConfig::default(),
        &Stage1VerifyInput {
            luma_frames: &luma,
            ..Stage1VerifyInput::default()
        },
    );
    assert!(!rep.passed());
    assert_eq!(
        rep.findings()
            .iter()
            .filter(|f| f.code == VerifierCode::BlankFrameLuma)
            .count(),
        2
    );
    assert!(
        rep.findings()
            .iter()
            .any(|f| f.code == VerifierCode::NonFiniteMetricInput)
    );
    assert!(
        rep.findings()
            .iter()
            .any(|f| f.code == VerifierCode::BlankVisualCoverage)
    );
}

#[test]
fn verifier_catches_muted_main_track_blank_visual_coverage() {
    let (b2, m2, _, _) = base_snapshot().expect("b2");
    let s_muted = b2
        .insert_clip(
            &m2,
            video_clip("v1", sec(0), dur_sec(4), sec(0), 1.0, None).expect("v1"),
        )
        .expect("i")
        .set_track_state(&m2, Some(true), None, None)
        .expect("mute");
    let rep_m = verify_stage1(
        &s_muted,
        &Stage1VerifyConfig::default(),
        &Stage1VerifyInput::default(),
    );
    assert!(
        rep_m
            .findings()
            .iter()
            .any(|f| f.code == VerifierCode::BlankVisualCoverage)
    );
}

#[test]
fn verifier_10k_clips_completes_under_10ms_budget() {
    let (base, main_id, _, cap_id) = base_snapshot().expect("base");
    let mut main_items = Vec::with_capacity(9_500);
    for i in 0..9_500i64 {
        let clip = video_clip(&format!("m{i}"), sec(i), dur_sec(1), sec(0), 1.0, None).expect("m");
        main_items.push(TrackItem::Clip(clip));
    }
    let mut cap_items = Vec::with_capacity(500);
    for i in 0..500i64 {
        let cap = caption_clip(
            &format!("c{i}"),
            sec(i * 2),
            dur_sec(1),
            anchor_to(&format!("m{}", i * 2), sec(0)).expect("a"),
        )
        .expect("c");
        cap_items.push(TrackItem::Clip(cap));
    }
    let snap: TimelineSnapshot = base
        .replace_tracks_batch(vec![(main_id, main_items), (cap_id, cap_items)])
        .expect("10k");
    assert_eq!(snap.total_item_count(), 10_000);

    let mut index = TimelineIntervalIndex::new();
    let _ = index.sync(&snap);

    let start = Instant::now();
    let rep = verify_stage1_with_index(
        &snap,
        &mut index,
        &Stage1VerifyConfig::default(),
        &Stage1VerifyInput::default(),
    );
    let elapsed = start.elapsed();
    println!("Stage 1 10k verify elapsed: {elapsed:.2?}");
    assert!(rep.passed());
    assert!(rep.findings().len() <= MAX_VERIFIER_VIOLATIONS);

    #[cfg(not(debug_assertions))]
    assert!(
        elapsed.as_micros() < 10_000,
        "Stage 1 10k verify took {elapsed:?}, exceeding 10 ms SLA"
    );
    #[cfg(debug_assertions)]
    assert!(
        elapsed.as_millis() < 1_000,
        "Stage 1 10k debug verify took {elapsed:?}"
    );
}
