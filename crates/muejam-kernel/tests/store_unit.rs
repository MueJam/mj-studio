use std::num::NonZeroU32;
use std::sync::Arc;

use muejam_kernel::model::{
    AssetSha256, AudioGeneratorPayload, AudioPayload, AudioStemRole, CaptionGeneratorPayload,
    CaptionPayload, Clip, ClipId, ColorSpaceId, FitMode, GainLinear, Gap, GeneratorPayload,
    ImagePayload, MediaKind, MediaPayload, SpatialTransform, SpeedMultiplier, TimelineConfig,
    TrackId, TrackKind, VectorPayload, VideoPayload, VideoPayloadSpec, VisualGeneratorPayload,
};
use muejam_kernel::store::TimelineSnapshot;
use muejam_kernel::{
    DurationFlicks, FLICKS_PER_SECOND, NonNegativeFlicks, RationalRate, StoreError,
};

const VALID_SHA: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

fn nz(v: u32) -> NonZeroU32 {
    NonZeroU32::new(v).unwrap_or(NonZeroU32::MIN)
}

fn sec(s: i64) -> NonNegativeFlicks {
    NonNegativeFlicks::try_new(s * FLICKS_PER_SECOND).unwrap_or(NonNegativeFlicks::ZERO)
}

fn dur(s: i64) -> Result<DurationFlicks, StoreError> {
    DurationFlicks::try_new(s * FLICKS_PER_SECOND).map_err(|_| StoreError::TimeOverflow)
}

fn test_config() -> TimelineConfig {
    TimelineConfig::new(
        nz(1920),
        nz(1080),
        RationalRate::FPS_30,
        ColorSpaceId::Rec709,
        nz(48_000),
    )
}

fn make_video_payload() -> Result<MediaPayload, StoreError> {
    let sha = AssetSha256::try_new(VALID_SHA)?;
    Ok(MediaPayload::Video(VideoPayload::new(VideoPayloadSpec {
        asset_sha256: sha,
        master_width_px: nz(1920),
        master_height_px: nz(1080),
        color_space: ColorSpaceId::Rec709,
        source_in_flicks: NonNegativeFlicks::ZERO,
        speed: SpeedMultiplier::ONE,
        transform: SpatialTransform::identity(),
        has_embedded_audio: true,
        gain_linear: GainLinear::UNITY,
        audio_muted: false,
    })))
}

fn make_generator_payloads(
    tf: SpatialTransform,
) -> Result<Vec<(MediaKind, MediaPayload)>, StoreError> {
    let vis = VisualGeneratorPayload::try_new(Some("gen:tx1:0"), "B-roll", nz(1920), nz(1080), tf)?;
    let aud = AudioGeneratorPayload::try_new(
        Some("gen:tx1:1"),
        "Voiceover",
        GainLinear::UNITY,
        AudioStemRole::Voice,
    )?;
    let cap = CaptionGeneratorPayload::try_new(Some("gen:tx1:2"), "Sub", "Translated", tf)?;
    Ok(vec![
        (
            MediaKind::Generator,
            MediaPayload::Generator(GeneratorPayload::Visual(vis)),
        ),
        (
            MediaKind::Generator,
            MediaPayload::Generator(GeneratorPayload::Audio(aud)),
        ),
        (
            MediaKind::Generator,
            MediaPayload::Generator(GeneratorPayload::Caption(cap)),
        ),
    ])
}

fn make_all_payloads() -> Result<Vec<(MediaKind, MediaPayload)>, StoreError> {
    let sha = AssetSha256::try_new(VALID_SHA)?;
    let tf = SpatialTransform::identity();
    let mut out = vec![
        (MediaKind::Video, make_video_payload()?),
        (
            MediaKind::Image,
            MediaPayload::Image(ImagePayload::new(
                sha.clone(),
                nz(1920),
                nz(1080),
                ColorSpaceId::Rec709,
                tf,
            )),
        ),
        (
            MediaKind::Audio,
            MediaPayload::Audio(AudioPayload::new(
                sha.clone(),
                nz(48_000),
                NonNegativeFlicks::ZERO,
                SpeedMultiplier::ONE,
                GainLinear::UNITY,
                AudioStemRole::Voice,
            )),
        ),
        (
            MediaKind::Vector,
            MediaPayload::Vector(VectorPayload::new(sha, nz(512), nz(512), tf)),
        ),
        (
            MediaKind::Caption,
            MediaPayload::Caption(CaptionPayload::try_new("Hello", "Inter", 48.0, tf)?),
        ),
    ];
    out.extend(make_generator_payloads(tf)?);
    Ok(out)
}

fn make_clip(
    id: &str,
    start_s: i64,
    dur_s: i64,
    payload: MediaPayload,
) -> Result<Clip, StoreError> {
    Clip::try_new(
        ClipId::try_new(id)?,
        sec(start_s),
        dur(dur_s)?,
        payload,
        None,
    )
}

#[test]
fn store_enforces_complete_track_media_binding_matrix() {
    let payloads = make_all_payloads().expect("payloads");
    let cases = [
        (
            TrackKind::Main,
            [true, true, false, true, false, true, false, false],
        ),
        (
            TrackKind::Overlay,
            [true, true, false, true, false, true, false, false],
        ),
        (
            TrackKind::Audio,
            [false, false, true, false, false, false, true, false],
        ),
        (
            TrackKind::Caption,
            [false, false, false, false, true, false, false, true],
        ),
    ];

    for (track_kind, expected) in cases {
        let tid = TrackId::try_new("t1").expect("tid");
        let base = TimelineSnapshot::new(test_config())
            .add_track(tid.clone(), track_kind, "Track")
            .expect("add track");
        for (idx, ((kind, payload), allowed)) in payloads.iter().zip(expected).enumerate() {
            assert_eq!(payload.media_kind(), *kind);
            assert_eq!(payload.is_allowed_on_track(track_kind), allowed);
            let clip = make_clip(&format!("c{idx}"), 0, 2, payload.clone()).expect("clip");
            let res = base.insert_clip(&tid, clip);
            if allowed {
                assert!(res.is_ok(), "{track_kind:?} should accept idx {idx}");
            } else {
                assert_eq!(
                    res.unwrap_err(),
                    StoreError::InvalidMediaTrackBinding {
                        track_kind,
                        media_kind: *kind,
                    }
                );
            }
        }
    }
}

#[test]
fn store_main_contiguity_explicit_gap_and_gap_rejection() {
    let main_id = TrackId::try_new("main").expect("main");
    let ov_id = TrackId::try_new("ov").expect("ov");
    let snap = TimelineSnapshot::new(test_config())
        .add_track(main_id.clone(), TrackKind::Main, "Primary")
        .expect("main")
        .add_track(ov_id.clone(), TrackKind::Overlay, "B-Roll")
        .expect("ov")
        .insert_clip(
            &main_id,
            make_clip("c1", 0, 3, make_video_payload().expect("v")).expect("c1"),
        )
        .expect("insert c1");

    let c_bad = make_clip("c-bad", 5, 2, make_video_payload().expect("v")).expect("c-bad");
    assert_eq!(
        snap.insert_clip(&main_id, c_bad).unwrap_err(),
        StoreError::MagneticTrackNotContiguous
    );

    let g1 = Gap::try_new(
        ClipId::try_new("g1").expect("g1"),
        sec(3),
        dur(2).expect("dur"),
    )
    .expect("gap");
    assert_eq!(
        snap.insert_gap(&ov_id, g1.clone()).unwrap_err(),
        StoreError::GapNotAllowedOnTrack {
            track_kind: TrackKind::Overlay
        }
    );
    let snap = snap
        .insert_gap(&main_id, g1)
        .expect("insert gap")
        .insert_clip(
            &main_id,
            make_clip("c2", 5, 4, make_video_payload().expect("v")).expect("c2"),
        )
        .expect("insert c2");
    assert_eq!(snap.duration_flicks(), sec(9));

    assert_eq!(
        snap.remove_item(&main_id, &ClipId::try_new("c1").expect("c1"))
            .unwrap_err(),
        StoreError::MagneticTrackNotContiguous
    );
    let snap = snap
        .remove_item(&main_id, &ClipId::try_new("c2").expect("c2"))
        .expect("remove tail");
    assert_eq!(snap.duration_flicks(), sec(5));
}

#[test]
fn store_replace_item_with_gap_guards_and_contiguity() {
    let main_id = TrackId::try_new("main").expect("main");
    let snap = TimelineSnapshot::new(test_config())
        .add_track(main_id.clone(), TrackKind::Main, "Main")
        .expect("main")
        .insert_clip(
            &main_id,
            make_clip("c1", 0, 4, make_video_payload().expect("v")).expect("c1"),
        )
        .expect("c1");

    let c1_id = ClipId::try_new("c1").expect("c1");
    assert_eq!(
        snap.replace_item_with_gap(&main_id, &c1_id, c1_id.clone())
            .unwrap_err(),
        StoreError::DuplicateItemId
    );

    let g1_id = ClipId::try_new("g1").expect("g1");
    let snap = snap
        .replace_item_with_gap(&main_id, &c1_id, g1_id.clone())
        .expect("swap to gap");
    assert_eq!(snap.duration_flicks(), sec(4));
    assert!(snap.find_item(&g1_id).expect("g1").1.is_gap());
    assert_eq!(
        snap.replace_item_with_gap(&main_id, &g1_id, ClipId::try_new("g2").expect("g2"))
            .unwrap_err(),
        StoreError::ExpectedClipFoundGap
    );
}

#[test]
fn store_structural_sharing_track_rev_and_overlapping_end_flicks() {
    let main_id = TrackId::try_new("main").expect("main");
    let ov_id = TrackId::try_new("ov").expect("ov");
    let s1 = TimelineSnapshot::new(test_config())
        .add_track(main_id.clone(), TrackKind::Main, "Main")
        .expect("main")
        .add_track(ov_id.clone(), TrackKind::Overlay, "Overlay")
        .expect("ov")
        .insert_clip(
            &main_id,
            make_clip("m1", 0, 5, make_video_payload().expect("v")).expect("m1"),
        )
        .expect("m1");

    let main_before = Arc::clone(s1.track(&main_id).expect("main"));
    let s2 = s1
        .insert_clip(
            &ov_id,
            make_clip("o-long", 1, 10, make_video_payload().expect("v")).expect("o-long"),
        )
        .expect("o-long")
        .insert_clip(
            &ov_id,
            make_clip("o-short", 4, 2, make_video_payload().expect("v")).expect("o-short"),
        )
        .expect("o-short");

    let main_after = s2.track(&main_id).expect("main");
    assert!(Arc::ptr_eq(&main_before, main_after));
    assert_eq!(main_before.track_rev(), main_after.track_rev());
    assert!(s2.track(&ov_id).expect("ov").track_rev() > main_after.track_rev());
    assert_eq!(s2.track(&ov_id).expect("ov").end_flicks(), sec(11));
    assert_eq!(s2.duration_flicks(), sec(11));
    assert_eq!(s2.tracks_by_kind(TrackKind::Overlay).count(), 1);
    assert_eq!(
        s2.set_track_state(&ov_id, None, None, None)
            .expect("noop")
            .snapshot_rev(),
        s2.snapshot_rev()
    );
    assert_eq!(
        s2.track(&ov_id).expect("ov").items()[0]
            .as_clip()
            .expect("clip")
            .transform()
            .expect("tf")
            .fit_mode(),
        FitMode::Contain
    );
}
