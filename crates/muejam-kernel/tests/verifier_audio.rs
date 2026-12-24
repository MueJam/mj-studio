mod common;

use muejam_kernel::model::{
    AssetSha256, AudioPayload, AudioStemRole, CaptionPayload, Clip, ColorSpaceId, FitMode,
    GainLinear, MediaPayload, SpatialTransform, SpatialTransformSpec, SpeedMultiplier, StoreError,
    TrackId, TrackItem, TrackKind, VideoPayload, VideoPayloadSpec,
};
use muejam_kernel::verifier::{
    AudioLoudnessProbe, DEFAULT_MAX_PAUSE_FLICKS, DEFAULT_MIN_PAUSE_FLICKS, FrameLumaInput,
    MAX_LUMA_FRAMES, MAX_VERIFIER_VIOLATIONS, PauseGapBounds, SafeZoneNorm, Stage1VerifyConfig,
    Stage1VerifyInput, VerifierCode, VerifierSeverity, verify_stage1,
};
use muejam_kernel::{FLICKS_PER_SECOND, TimelineSnapshot};

use common::{
    VALID_SHA, audio_clip, base_snapshot, cid, dur_flicks, dur_sec, flicks, nz, sec, tid,
    video_clip,
};

fn snapshot_with_hot_audio() -> Result<TimelineSnapshot, StoreError> {
    let (base, main_id, _, _) = base_snapshot()?;
    let aud_id = tid("t_aud")?;
    let v1 = video_clip("v1", sec(0), dur_sec(4), sec(0), 1.0, None)?;
    let hot_audio = Clip::try_new(
        cid("a_hot")?,
        sec(0),
        dur_sec(4),
        MediaPayload::Audio(AudioPayload::new(
            AssetSha256::try_new(VALID_SHA)?,
            nz(48_000),
            sec(0),
            SpeedMultiplier::ONE,
            GainLinear::try_new(4.0)?,
            AudioStemRole::Voice,
        )),
        None,
    )?;
    base.add_track(aud_id.clone(), TrackKind::Audio, "Audio")?
        .insert_clip(&main_id, v1)?
        .insert_clip(&aud_id, hot_audio)
}

fn snapshot_with_voice_pauses() -> Result<(TimelineSnapshot, TrackId), StoreError> {
    let (base, main_id, _, _) = base_snapshot()?;
    let aud_id = tid("t_aud")?;
    let ms = |m: i64| flicks(m * (FLICKS_PER_SECOND / 1_000));
    let v0 = video_clip("v0", sec(0), dur_sec(10), sec(0), 1.0, None)?;
    // a1 [0..1000ms], a2 [900..1900ms] (-100ms overlap), a3 [2150..3000ms] (250ms ok), a4 [3800..4500ms] (800ms)
    let a1 = audio_clip("a1", ms(0), dur_sec(1), sec(0), 1.0, None)?;
    let a2 = audio_clip("a2", ms(900), dur_sec(1), sec(0), 1.0, None)?;
    let a3 = audio_clip(
        "a3",
        ms(2150),
        dur_flicks(850 * (FLICKS_PER_SECOND / 1_000)),
        sec(0),
        1.0,
        None,
    )?;
    let a4 = audio_clip(
        "a4",
        ms(3800),
        dur_flicks(700 * (FLICKS_PER_SECOND / 1_000)),
        sec(0),
        1.0,
        None,
    )?;
    let snap = base
        .add_track(aud_id.clone(), TrackKind::Audio, "Voice")?
        .insert_clip(&main_id, v0)?
        .insert_clip(&aud_id, a1)?
        .insert_clip(&aud_id, a2)?
        .insert_clip(&aud_id, a3)?
        .insert_clip(&aud_id, a4)?;
    Ok((snap, aud_id))
}

#[test]
fn verifier_allows_neg_inf_digital_silence_and_catches_hot_gain() {
    let snap = snapshot_with_hot_audio().expect("snap");
    let silent_probe = AudioLoudnessProbe {
        integrated_lufs: None,
        true_peak_dbtp: f64::NEG_INFINITY,
        is_all_silence: true,
    };
    let rep_s = verify_stage1(
        &snap,
        &Stage1VerifyConfig::default(),
        &Stage1VerifyInput {
            loudness: Some(silent_probe),
            ..Stage1VerifyInput::default()
        },
    );
    assert!(!rep_s.findings().iter().any(|f| matches!(
        f.code,
        VerifierCode::TruePeakCeilingExceeded
            | VerifierCode::LoudnessOutOfBounds
            | VerifierCode::NonFiniteMetricInput
    )));
    assert!(
        rep_s
            .findings()
            .iter()
            .any(|f| f.code == VerifierCode::ExcessiveClipGain)
    );
}

#[test]
fn verifier_catches_loudness_true_peak_and_invalid_config_bounds() {
    let snap = snapshot_with_hot_audio().expect("snap");
    let loud_bad = AudioLoudnessProbe {
        integrated_lufs: Some(-11.0),
        true_peak_dbtp: -0.5,
        is_all_silence: false,
    };
    let rep_bad = verify_stage1(
        &snap,
        &Stage1VerifyConfig::default(),
        &Stage1VerifyInput {
            loudness: Some(loud_bad),
            ..Stage1VerifyInput::default()
        },
    );
    assert!(
        rep_bad
            .findings()
            .iter()
            .any(|f| f.code == VerifierCode::TruePeakCeilingExceeded)
    );
    assert!(
        rep_bad
            .findings()
            .iter()
            .any(|f| f.code == VerifierCode::LoudnessOutOfBounds)
    );

    let bad_cfg = Stage1VerifyConfig {
        safe_zone: SafeZoneNorm {
            left: 0.8,
            top: 0.1,
            right: 0.2,
            bottom: 0.9,
        },
        ..Stage1VerifyConfig::default()
    };
    let rep_cfg = verify_stage1(&snap, &bad_cfg, &Stage1VerifyInput::default());
    assert!(
        rep_cfg
            .findings()
            .iter()
            .any(|f| f.code == VerifierCode::NonFiniteMetricInput)
    );
}

#[test]
fn verifier_catches_pause_gaps_overlaps_dramatic_beats_and_muted_audio() {
    let (snap, aud_id) = snapshot_with_voice_pauses().expect("snap");
    let cfg = Stage1VerifyConfig {
        pause_gap_bounds: Some(PauseGapBounds {
            min_pause_flicks: dur_flicks(DEFAULT_MIN_PAUSE_FLICKS),
            max_pause_flicks: dur_flicks(DEFAULT_MAX_PAUSE_FLICKS),
        }),
        ..Stage1VerifyConfig::default()
    };
    let rep = verify_stage1(&snap, &cfg, &Stage1VerifyInput::default());
    let pause_errs: Vec<_> = rep
        .findings()
        .iter()
        .filter(|f| f.code == VerifierCode::PauseGapOutOfBounds)
        .collect();
    assert_eq!(pause_errs.len(), 2);
    assert!(pause_errs[0].measured < 0.0);

    let beats = [cid("a4").expect("a4")];
    let rep_beat = verify_stage1(
        &snap,
        &cfg,
        &Stage1VerifyInput {
            dramatic_beat_clip_ids: &beats,
            ..Stage1VerifyInput::default()
        },
    );
    assert_eq!(
        rep_beat
            .findings()
            .iter()
            .filter(|f| f.code == VerifierCode::PauseGapOutOfBounds)
            .count(),
        1
    );

    let muted = snap
        .set_track_state(&aud_id, Some(true), None, None)
        .expect("m");
    let rep_m = verify_stage1(&muted, &cfg, &Stage1VerifyInput::default());
    assert!(rep_m.passed());
}

fn off_canvas_video_item(idx: usize) -> Result<TrackItem, StoreError> {
    let off_tf = SpatialTransform::try_new(SpatialTransformSpec {
        position_x_norm: 3.0,
        ..SpatialTransformSpec::identity()
    })?;
    let p = MediaPayload::Video(VideoPayload::new(VideoPayloadSpec {
        asset_sha256: AssetSha256::try_new(VALID_SHA)?,
        master_width_px: nz(1920),
        master_height_px: nz(1080),
        color_space: ColorSpaceId::Rec709,
        source_in_flicks: sec(0),
        speed: SpeedMultiplier::ONE,
        transform: off_tf,
        has_embedded_audio: false,
        gain_linear: GainLinear::UNITY,
        audio_muted: true,
    }));
    Ok(TrackItem::Clip(Clip::try_new(
        cid(&format!("off_{idx}"))?,
        sec(0),
        dur_sec(1),
        p,
        None,
    )?))
}

#[test]
fn verifier_warnings_never_starve_hard_fail_checks() {
    let (base, main_id, ov_id, cap_id) = base_snapshot().expect("base");
    let v1 = video_clip("v1", sec(0), dur_sec(4), sec(0), 1.0, None).expect("v1");
    let ov_items: Vec<TrackItem> = (0..(MAX_VERIFIER_VIOLATIONS + 5))
        .map(|i| off_canvas_video_item(i).expect("off"))
        .collect();
    let bad_cap_tf = SpatialTransform::try_new(SpatialTransformSpec {
        position_x_norm: 0.5,
        position_y_norm: 0.99,
        fit_mode: FitMode::Native,
        ..SpatialTransformSpec::identity()
    })
    .expect("ctf");
    let bad_cap = Clip::try_new(
        cid("c_bad").expect("id"),
        sec(0),
        dur_sec(1),
        MediaPayload::Caption(
            CaptionPayload::try_new("Oops", "Inter", 48.0, bad_cap_tf).expect("cp"),
        ),
        None,
    )
    .expect("cap");
    let snap = base
        .insert_clip(&main_id, v1)
        .expect("v1")
        .replace_track_items(&ov_id, ov_items)
        .expect("ov")
        .insert_clip(&cap_id, bad_cap)
        .expect("cap");
    let rep = verify_stage1(
        &snap,
        &Stage1VerifyConfig::default(),
        &Stage1VerifyInput::default(),
    );
    assert!(!rep.passed(), "261 warnings must NOT mask HardFail caption");
    assert!(rep.truncated());
    assert!(rep.findings().iter().any(|f| {
        f.code == VerifierCode::CaptionSafeZoneViolation && f.severity == VerifierSeverity::HardFail
    }));
}

#[test]
fn verifier_fails_closed_on_spatial_overflow_and_excess_luma_frames() {
    let (base, main_id, _, cap_id) = base_snapshot().expect("base");
    let v1 = video_clip("v1", sec(0), dur_sec(4), sec(0), 1.0, None).expect("v1");
    let huge_tf = SpatialTransform::try_new(SpatialTransformSpec {
        position_x_norm: 1e307,
        fit_mode: FitMode::Native,
        ..SpatialTransformSpec::identity()
    })
    .expect("tf");
    let overflow_cap = Clip::try_new(
        cid("c_ovf").expect("id"),
        sec(0),
        dur_sec(1),
        MediaPayload::Caption(CaptionPayload::try_new("Hi", "Inter", 48.0, huge_tf).expect("cp")),
        None,
    )
    .expect("cap");
    let snap = base
        .insert_clip(&main_id, v1)
        .expect("v1")
        .insert_clip(&cap_id, overflow_cap)
        .expect("cap");
    let luma: Vec<FrameLumaInput<'_>> = (0..=MAX_LUMA_FRAMES)
        .map(|i| FrameLumaInput::Summary {
            timestamp_flicks: sec(i as i64),
            mean_y: 0.5,
            variance_y: 0.05,
        })
        .collect();
    let rep = verify_stage1(
        &snap,
        &Stage1VerifyConfig::default(),
        &Stage1VerifyInput {
            luma_frames: &luma,
            ..Stage1VerifyInput::default()
        },
    );
    assert!(!rep.passed());
    assert!(
        rep.findings()
            .iter()
            .any(|f| f.code == VerifierCode::NonFiniteMetricInput)
    );
    assert!(
        rep.findings()
            .iter()
            .any(|f| f.code == VerifierCode::TimelineBoundsExceeded)
    );
}
