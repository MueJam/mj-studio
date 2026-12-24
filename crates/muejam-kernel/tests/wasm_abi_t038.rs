mod common;

use muejam_kernel::hash::CborWriter;
use muejam_kernel::wasm::{
    AudioInsertSpec, CaptionInsertSpec, KernelSession, VideoInsertSpec, decode_snapshot_cbor,
};
use muejam_kernel::{FLICKS_PER_SECOND, canonical_snapshot_cbor};

use common::{VALID_SHA, anchor_of, start_of};

fn sec_f64(n: i64) -> f64 {
    (n * FLICKS_PER_SECOND) as f64
}

fn video<'a>(track: &'a str, clip: &'a str, start_s: i64, dur_s: i64) -> VideoInsertSpec<'a> {
    VideoInsertSpec {
        track_id: track,
        clip_id: clip,
        asset_sha256: VALID_SHA,
        start_flicks: sec_f64(start_s),
        duration_flicks: sec_f64(dur_s),
        source_in_flicks: 0.0,
        speed: 1.0,
        master_width_px: 1920,
        master_height_px: 1080,
        color_space_code: 0,
    }
}

fn audio<'a>(track: &'a str, clip: &'a str, start_s: i64, dur_s: i64) -> AudioInsertSpec<'a> {
    AudioInsertSpec {
        track_id: track,
        clip_id: clip,
        asset_sha256: VALID_SHA,
        start_flicks: sec_f64(start_s),
        duration_flicks: sec_f64(dur_s),
        source_in_flicks: 0.0,
        speed: 1.0,
        sample_rate_hz: 48_000,
        gain_linear: 1.0,
        role_code: 0,
    }
}

fn caption<'a>(
    track: &'a str,
    clip: &'a str,
    start_s: i64,
    dur_s: i64,
    parent: Option<&'a str>,
    source_pts_s: i64,
) -> CaptionInsertSpec<'a> {
    CaptionInsertSpec {
        track_id: track,
        clip_id: clip,
        text: "Hello",
        font_family: "Inter",
        font_size_px: 48.0,
        start_flicks: sec_f64(start_s),
        duration_flicks: sec_f64(dur_s),
        anchor_parent_id: parent,
        anchor_source_pts_flicks: sec_f64(source_pts_s),
    }
}

#[allow(clippy::expect_used)]
fn make_session() -> KernelSession {
    let mut s = KernelSession::try_new(1920, 1080, 30, 1, 0, 48_000).expect("session");
    s.add_track("t_main", 0, "Main").expect("main");
    s.add_track("t_ov", 1, "Overlay").expect("ov");
    s.add_track("t_aud", 2, "Audio").expect("aud");
    s.add_track("t_cap", 3, "Captions").expect("cap");
    s.insert_video_clip(video("t_main", "v1", 0, 4))
        .expect("v1");
    s.insert_video_clip(video("t_main", "v2", 4, 4))
        .expect("v2");
    s.insert_video_clip(video("t_ov", "ov1", 0, 2))
        .expect("ov1");
    s.insert_audio_clip(audio("t_aud", "a1", 0, 3)).expect("a1");
    s
}

fn write_insert_gap_op(
    w: &mut CborWriter<Vec<u8>>,
    gap_id: &str,
    start_flicks: i64,
    dur_flicks: i64,
) {
    w.write_map_header(3);
    w.write_text("op");
    w.write_text("insert_gap");
    w.write_text("gap");
    w.write_map_header(4);
    w.write_text("kind");
    w.write_text("gap");
    w.write_text("gap_id");
    w.write_text(gap_id);
    w.write_text("start_flicks");
    w.write_i64(start_flicks);
    w.write_text("duration_flicks");
    w.write_i64(dur_flicks);
    w.write_text("track_id");
    w.write_text("t_main");
}

#[test]
fn free_move_detaches_self_anchor_and_reconciles_dependents() {
    let mut s = make_session();
    s.set_clip_anchor("ov1", Some("v1"), sec_f64(0))
        .expect("anchor ov1");
    s.insert_caption_clip(caption("t_cap", "c1", 0, 1, Some("ov1"), 0))
        .expect("c1");
    let before = s.doc_hash_hex();
    s.move_clip_free("ov1", "t_ov", sec_f64(2), 0)
        .expect("move ov1");
    let snap = s.committed_snapshot();
    assert_eq!(
        start_of(snap, "ov1").expect("ov1").as_i64(),
        sec_f64(2) as i64
    );
    assert!(
        anchor_of(snap, "ov1").expect("anchor query").is_none(),
        "move_clip_free must detach the moved clip's own anchor"
    );
    assert_eq!(
        start_of(snap, "c1").expect("c1").as_i64(),
        sec_f64(2) as i64,
        "anchored child must follow the moved parent"
    );
    assert!(s.undo());
    assert_eq!(s.doc_hash_hex(), before);
    assert!(s.redo());
}

#[test]
fn free_move_rejects_main_source_target_and_locked_tracks() {
    let mut s = make_session();
    assert!(s.move_clip_free("v1", "t_ov", 0.0, 0).is_err());
    assert!(s.move_clip_free("ov1", "t_main", 0.0, 0).is_err());
    s.set_track_state("t_ov", None, Some(true), None)
        .expect("lock ov");
    assert!(s.move_clip_free("ov1", "t_ov", sec_f64(1), 0).is_err());
    assert!(s.remove_clip_free("ov1", 0).is_err());
    s.set_track_state("t_ov", None, Some(false), None)
        .expect("unlock ov");
    assert!(s.move_clip_free("ov1", "t_ov", sec_f64(1), 0).is_ok());
}

#[test]
fn speed_update_supports_video_and_audio_and_reconciles_children_atomically() {
    let mut s = make_session();
    s.insert_caption_clip(caption("t_cap", "c1", 2, 1, Some("v1"), 2))
        .expect("c1");
    let before = s.doc_hash_hex();
    let parent_before = s.committed_snapshot().clone();
    assert!(s.set_clip_speed("v1", 2.0).is_ok());
    let snap = s.committed_snapshot();
    assert_eq!(
        start_of(snap, "c1").expect("c1").as_i64(),
        sec_f64(1) as i64,
        "speed=2 maps source_pts 2s to timeline offset 1s"
    );
    assert!(anchor_of(snap, "c1").expect("anchor").is_some());
    // Single transaction: undo restores both parent speed and child start.
    assert!(s.undo());
    assert_eq!(s.committed_snapshot().tracks(), parent_before.tracks());
    assert_eq!(s.doc_hash_hex(), before);
    assert!(s.redo());

    // Audio payload supports speed too.
    assert!(s.set_clip_speed("a1", 0.5).is_ok());
    assert!(s.undo());
    // Unsupported payload kinds reject cleanly.
    assert!(s.set_clip_speed("c1", 1.5).is_err());
    assert!(s.set_clip_speed("v1", 1000.0).is_err());
}

#[test]
fn transform_length_is_validated_before_indexing() {
    let mut s = make_session();
    assert!(s.set_clip_transform("ov1", &[], 0).is_err());
    assert!(s.set_clip_transform("ov1", &[0.5; 7], 0).is_err());
    assert!(s.set_clip_transform("ov1", &[0.5; 9], 0).is_err());
    // Audio payload has no transform and must error without panicking.
    assert!(
        s.set_clip_transform("a1", &[0.5, 0.5, 0.5, 0.5, 1.0, 1.0, 0.0, 1.0], 0)
            .is_err()
    );
    assert!(
        s.set_clip_transform("ov1", &[0.5, 0.5, 0.5, 0.5, 1.2, 1.2, 0.25, 0.8], 1)
            .is_ok()
    );
    assert!(s.set_clip_transform("ov1", &[0.5; 8], 99).is_err());
}

#[test]
fn gain_caption_duplicate_anchor_and_remove_track_ops() {
    let mut s = make_session();
    s.set_clip_anchor("ov1", Some("v1"), sec_f64(0))
        .expect("anchor ov1");
    assert!(s.set_clip_gain("v1", 0.5, Some(true)).is_ok());
    assert!(s.set_clip_gain("a1", 0.25, None).is_ok());
    assert!(s.set_clip_gain("ov1", 0.5, None).is_ok());
    assert!(s.set_clip_gain("v1", 100.0, None).is_err());
    s.insert_caption_clip(caption("t_cap", "c1", 0, 2, None, 0))
        .expect("c1");
    assert!(s.set_clip_caption_text("c1", "Updated text").is_ok());
    assert!(s.set_clip_caption_style("c1", "Inter", 64.0).is_ok());
    assert!(s.set_clip_caption_text("c1", "").is_err());
    assert!(s.set_clip_caption_text("v1", "Nope").is_err());
    assert!(s.set_clip_caption_style("v1", "Inter", 64.0).is_err());
    assert!(s.set_clip_gain("c1", 0.5, None).is_err());

    // duplicate onto Main clears the anchor; duplicate on overlay keeps it.
    s.duplicate_clip("ov1", "ov1-main", "t_main", sec_f64(8))
        .expect("dup main");
    s.duplicate_clip("ov1", "ov1-copy", "t_ov", sec_f64(5))
        .expect("dup ov");
    let snap = s.committed_snapshot();
    assert!(anchor_of(snap, "ov1-main").expect("main anchor").is_none());
    assert!(anchor_of(snap, "ov1-copy").expect("ov anchor").is_some());

    // remove_track rejects Main and locked tracks, accepts unlocked non-Main.
    assert!(s.remove_track("t_main").is_err());
    s.set_track_state("t_aud", None, Some(true), None)
        .expect("lock audio");
    assert!(s.remove_track("t_aud").is_err());
    s.set_track_state("t_aud", None, Some(false), None)
        .expect("unlock audio");
    assert!(s.remove_track("t_aud").is_ok());
    assert!(
        s.committed_snapshot()
            .track(&muejam_kernel::model::TrackId::try_new("t_aud").expect("tid"))
            .is_none()
    );
}

#[test]
fn hidden_track_state_persists_and_v1_snapshot_defaults_false() {
    let mut s = make_session();
    s.set_track_state("t_ov", Some(true), Some(false), Some(true))
        .expect("hidden");
    let bytes = canonical_snapshot_cbor(s.committed_snapshot()).expect("cbor");
    let decoded = decode_snapshot_cbor(&bytes).expect("decode");
    let tid = muejam_kernel::model::TrackId::try_new("t_ov").expect("tid");
    let track = decoded.track(&tid).expect("track");
    assert!(track.hidden());
    assert!(track.muted());
    assert!(!track.locked());

    // Hand-written v1 fixture without the `hidden` key decodes as hidden=false.
    let mut w = CborWriter::new_vec();
    w.write_map_header(3);
    w.write_text("config");
    w.write_map_header(6);
    w.write_text("fps_den");
    w.write_u64(1);
    w.write_text("fps_num");
    w.write_u64(30);
    w.write_text("width_px");
    w.write_u64(1920);
    w.write_text("height_px");
    w.write_u64(1080);
    w.write_text("color_space");
    w.write_text("rec709");
    w.write_text("audio_sample_rate_hz");
    w.write_u64(48_000);
    w.write_text("tracks");
    w.write_array_header(1);
    w.write_map_header(6);
    w.write_text("kind");
    w.write_text("main");
    w.write_text("name");
    w.write_text("Main");
    w.write_text("items");
    w.write_array_header(0);
    w.write_text("muted");
    w.write_bool(false);
    w.write_text("locked");
    w.write_bool(false);
    w.write_text("track_id");
    w.write_text("t_main");
    w.write_text("schema_ver");
    w.write_u64(1);
    let v1_bytes = w.into_inner();
    let v1 = decode_snapshot_cbor(&v1_bytes).expect("v1 decode");
    let main = v1
        .track(&muejam_kernel::model::TrackId::try_new("t_main").expect("tid"))
        .expect("main");
    assert!(!main.hidden());
}

#[test]
fn batch_apply_ops_cbor_commits_one_atomic_transaction() {
    let mut s = make_session();
    let before = s.doc_hash_hex();
    let mut w = CborWriter::new_vec();
    w.write_array_header(2);
    write_insert_gap_op(&mut w, "g1", sec_f64(8) as i64, sec_f64(1) as i64);
    write_insert_gap_op(&mut w, "g2", sec_f64(9) as i64, sec_f64(1) as i64);
    let ops_bytes = w.into_inner();
    s.apply_ops_cbor(&ops_bytes, "apply_command_cbor")
        .expect("batch");
    let snap = s.committed_snapshot();
    assert_eq!(
        start_of(snap, "g1").expect("g1").as_i64(),
        sec_f64(8) as i64
    );
    assert_eq!(
        start_of(snap, "g2").expect("g2").as_i64(),
        sec_f64(9) as i64
    );
    let after = s.doc_hash_hex();
    assert_ne!(before, after);
    // one undo step reverts the whole batch.
    let depth_before = s.undo_depth();
    assert!(s.undo());
    assert_eq!(s.undo_depth(), depth_before - 1);
    assert_eq!(s.doc_hash_hex(), before);
    assert!(s.redo());
    assert_eq!(s.doc_hash_hex(), after);

    // Empty batch and invalid CBOR are rejected without committing.
    assert!(s.apply_ops_cbor(&[0x80], "apply_command_cbor").is_err());
    assert!(s.apply_ops_cbor(&[0xff], "apply_command_cbor").is_err());
}

#[test]
fn trim_free_preserves_anchor_when_start_unchanged_and_detaches_on_move() {
    let mut s = make_session();
    s.insert_caption_clip(caption("t_cap", "c1", 1, 2, Some("v1"), 1))
        .expect("c1");
    // Right-edge trim keeps start, so the caption remains content-locked to v1.
    s.trim_clip_free("c1", sec_f64(1), sec_f64(1), 0.0, 0)
        .expect("trim right");
    assert!(
        anchor_of(s.committed_snapshot(), "c1")
            .expect("a")
            .is_some()
    );
    // Left-edge trim changes start and detaches the free clip's own anchor.
    s.trim_clip_free("c1", sec_f64(2), sec_f64(1), 0.0, 0)
        .expect("trim left");
    assert!(
        anchor_of(s.committed_snapshot(), "c1")
            .expect("a")
            .is_none()
    );
}

#[test]
fn split_free_handoff_reanchors_right_half_dependents_to_right_clip() {
    let mut s = make_session();
    s.insert_caption_clip(caption("t_cap", "c1", 3, 1, Some("ov1"), 3))
        .expect("c1");
    // Insert v1 is on main; ov1 is overlay video 0..2s; add a 4s overlay source.
    s.insert_video_clip(video("t_ov", "ov-long", 5, 4))
        .expect("ov-long");
    s.set_clip_anchor("c1", Some("ov-long"), sec_f64(3))
        .expect("anchor to long");
    s.move_clip_free("c1", "t_cap", sec_f64(8), 0)
        .expect("place child");
    // Re-anchor to long clip at source PTS 3s (timeline start 8s is out of sync for
    // a free caption; use in-sync source PTS = 3s → child start must be 8s relative
    // to parent at 5s, i.e. offset 3s). Move parent so source PTS maps to child start.
    s.set_clip_anchor("c1", Some("ov-long"), sec_f64(3))
        .expect("anchor");
    s.split_clip_free("ov-long", sec_f64(7), "ov-long-right", 0)
        .expect("split");
    let snap = s.committed_snapshot();
    let c1 = anchor_of(snap, "c1").expect("anchor").expect("some");
    assert_eq!(c1.parent_clip_id().as_str(), "ov-long-right");
    assert_eq!(
        start_of(snap, "c1").expect("c1").as_i64(),
        sec_f64(8) as i64
    );
}
