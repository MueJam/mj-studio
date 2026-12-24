mod common;

use common::VALID_SHA;
use muejam_kernel::MAX_JS_INT53;
use muejam_kernel::model::ClipId;
use muejam_kernel::wasm::{AudioInsertSpec, KernelSession, VideoInsertSpec};

fn video_spec<'a>(
    clip_id: &'a str,
    start_flicks: f64,
    source_in_flicks: f64,
    speed: f64,
) -> VideoInsertSpec<'a> {
    VideoInsertSpec {
        track_id: "t_ov",
        clip_id,
        asset_sha256: VALID_SHA,
        start_flicks,
        duration_flicks: 20.0,
        source_in_flicks,
        speed,
        master_width_px: 1920,
        master_height_px: 1080,
        color_space_code: 0,
    }
}

#[test]
fn split_free_rejects_right_source_in_overflow() {
    let mut s = KernelSession::try_new(1920, 1080, 30, 1, 0, 48_000).expect("session");
    s.add_track("t_ov", 1, "Overlay").expect("ov");
    s.add_track("t_aud", 2, "Audio").expect("aud");
    let big_src = (MAX_JS_INT53 - 10) as f64;

    s.insert_video_clip(video_spec("ov-fast", 0.0, big_src, 4.0))
        .expect("ov-fast");
    assert!(
        s.split_clip_free("ov-fast", 10.0, "ov-fast-right", 0)
            .is_err(),
        "video split_clip_free must reject source_in overflow instead of falling back"
    );

    s.insert_audio_clip(AudioInsertSpec {
        track_id: "t_aud",
        clip_id: "a-fast",
        asset_sha256: VALID_SHA,
        start_flicks: 0.0,
        duration_flicks: 20.0,
        source_in_flicks: big_src,
        speed: 2.0,
        sample_rate_hz: 48_000,
        gain_linear: 1.0,
        role_code: 0,
    })
    .expect("a-fast");
    assert!(
        s.split_clip_free("a-fast", 10.0, "a-fast-right", 0)
            .is_err(),
        "audio split_clip_free must reject source_in overflow"
    );
}

#[test]
fn split_free_preserves_exact_int53_at_1x() {
    let mut s = KernelSession::try_new(1920, 1080, 30, 1, 0, 48_000).expect("session");
    s.add_track("t_ov", 1, "Overlay").expect("ov");
    let big_src = (MAX_JS_INT53 - 10) as f64;

    s.insert_video_clip(video_spec("ov-exact", 100.0, big_src, 1.0))
        .expect("ov-exact");
    s.split_clip_free("ov-exact", 110.0, "ov-exact-right", 0)
        .expect("exact 1x split at MAX_JS_INT53");
    let right_id = ClipId::try_new("ov-exact-right").expect("id");
    let right_src = s
        .committed_snapshot()
        .find_item(&right_id)
        .and_then(|(_, item)| item.as_clip())
        .and_then(|clip| clip.payload().source_in_flicks())
        .expect("right source_in");
    assert_eq!(right_src.as_i64(), MAX_JS_INT53);
}
