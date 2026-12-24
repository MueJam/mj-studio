mod common;

use muejam_kernel::hash::cbor::validate_canonical_cbor;
use muejam_kernel::hash::{canonical_snapshot_cbor, compute_doc_hash};
use muejam_kernel::model::{
    ClipId, KeyframeEasing, KeyframeProperty, MAX_CLIP_EFFECTS, MAX_CLIP_KEYFRAMES, TransitionKind,
};
use muejam_kernel::wasm::{KernelAbiError, KernelSession, VideoInsertSpec, decode_snapshot_cbor};
use muejam_kernel::{FLICKS_PER_SECOND, NonNegativeFlicks};

use common::VALID_SHA;

fn sec_f64(n: i64) -> f64 {
    (n * FLICKS_PER_SECOND) as f64
}

fn setup_session_with_video() -> Result<KernelSession, KernelAbiError> {
    let mut s = KernelSession::try_new(1920, 1080, 30, 1, 0, 48_000)?;
    let _ = s.add_track("t_main", 0, "Main")?;
    let _ = s.insert_video_clip(VideoInsertSpec {
        track_id: "t_main",
        clip_id: "v1",
        asset_sha256: VALID_SHA,
        start_flicks: 0.0,
        duration_flicks: sec_f64(10),
        source_in_flicks: 0.0,
        speed: 1.0,
        master_width_px: 1920,
        master_height_px: 1080,
        color_space_code: 0,
    })?;
    Ok(s)
}

fn apply_all_creative_ops(s: &mut KernelSession) -> Result<Vec<String>, KernelAbiError> {
    let mut hashes = vec![s.doc_hash_hex()];
    let _ = s.set_clip_fades("v1", sec_f64(1), sec_f64(2))?;
    hashes.push(s.doc_hash_hex());
    let _ = s.set_clip_transition("v1", 0, Some(1), sec_f64(1))?;
    hashes.push(s.doc_hash_hex());
    let _ = s.set_clip_transition("v1", 1, Some(5), sec_f64(1))?;
    hashes.push(s.doc_hash_hex());
    let _ = s.set_clip_effects(
        "v1",
        &[String::from("vignette"), String::from("glow-bloom")],
        &[0.35, 0.8],
    )?;
    hashes.push(s.doc_hash_hex());
    let _ = s.set_clip_keyframes(
        "v1",
        &[0.0, sec_f64(5), sec_f64(10)],
        &[0, 1, 6],
        &[0.0, 1.25, 0.5],
        &[0, 2, 4],
    )?;
    hashes.push(s.doc_hash_hex());
    let _ = s.set_clip_component("v1", Some("pack.finance.kpi-card"))?;
    hashes.push(s.doc_hash_hex());
    Ok(hashes)
}

#[test]
fn v1_cbor_and_blake3_hash_invariance_when_creative_empty_or_cleared() {
    let mut s = setup_session_with_video().expect("setup");
    let v1_cbor = s.canonical_snapshot_cbor().expect("v1 cbor");
    let v1_hash = s.doc_hash_hex();
    validate_canonical_cbor(&v1_cbor).expect("valid v1 cbor");
    assert!(
        !v1_cbor.windows(8).any(|w| w == b"creative"),
        "v1 clip CBOR must omit empty creative field"
    );

    let _ = apply_all_creative_ops(&mut s).expect("apply creative");
    assert_ne!(s.doc_hash_hex(), v1_hash);

    let _ = s.set_clip_fades("v1", 0.0, 0.0).expect("clear fades");
    let _ = s.set_clip_transition("v1", 0, None, 0.0).expect("clear in");
    let _ = s
        .set_clip_transition("v1", 1, None, 0.0)
        .expect("clear out");
    let _ = s.set_clip_effects("v1", &[], &[]).expect("clear effects");
    let _ = s
        .set_clip_keyframes("v1", &[], &[], &[], &[])
        .expect("clear keyframes");
    let _ = s.set_clip_component("v1", None).expect("clear component");

    assert_eq!(s.doc_hash_hex(), v1_hash);
    assert_eq!(s.canonical_snapshot_cbor().expect("cleared cbor"), v1_cbor);
}

#[test]
fn creative_ops_cbor_roundtrip_preserves_all_fields() {
    let mut s = setup_session_with_video().expect("setup");
    let hashes = apply_all_creative_ops(&mut s).expect("apply creative");
    let final_hash = hashes.last().expect("final hash");

    let encoded = s.canonical_snapshot_cbor().expect("encode");
    validate_canonical_cbor(&encoded).expect("canonical cbor");
    let decoded = decode_snapshot_cbor(&encoded).expect("decode");
    assert_eq!(
        canonical_snapshot_cbor(&decoded).expect("reencode"),
        encoded
    );
    assert_eq!(
        &compute_doc_hash(&decoded).expect("hash").to_hex(),
        final_hash
    );

    let (_, item) = decoded
        .find_item(&ClipId::try_new("v1").expect("id"))
        .expect("v1 exists");
    let creative = item.as_clip().expect("clip").creative();
    assert_eq!(
        creative.fade_in_flicks(),
        NonNegativeFlicks::try_new(FLICKS_PER_SECOND).expect("1s")
    );
    assert_eq!(
        creative.fade_out_flicks(),
        NonNegativeFlicks::try_new(2 * FLICKS_PER_SECOND).expect("2s")
    );
    assert_eq!(
        creative.transition_in().expect("tr_in").kind(),
        TransitionKind::SlideLeft
    );
    assert_eq!(
        creative.transition_out().expect("tr_out").kind(),
        TransitionKind::GlitchCut
    );
    assert_eq!(creative.effects().len(), 2);
    assert_eq!(creative.effects()[0].effect_id(), "vignette");
    assert_eq!(creative.keyframes().len(), 3);
    assert_eq!(creative.keyframes()[1].property(), KeyframeProperty::ScaleX);
    assert_eq!(creative.keyframes()[2].easing(), KeyframeEasing::Step);
    assert_eq!(creative.component_id(), Some("pack.finance.kpi-card"));
}

#[test]
fn creative_ops_o1_undo_and_redo_restore_exact_blake3_hashes() {
    let mut s = setup_session_with_video().expect("setup");
    let hashes = apply_all_creative_ops(&mut s).expect("apply creative");

    for expected in hashes.iter().rev().skip(1) {
        assert!(s.undo());
        assert_eq!(&s.doc_hash_hex(), expected);
    }
    for expected in hashes.iter().skip(1) {
        assert!(s.redo());
        assert_eq!(&s.doc_hash_hex(), expected);
    }
}

#[test]
fn creative_wal_envelope_replays_cleanly_on_replica_session() {
    let mut a = KernelSession::try_new(1920, 1080, 30, 1, 0, 48_000).expect("a");
    let mut b = KernelSession::try_new(1920, 1080, 30, 1, 0, 48_000).expect("b");
    let w1 = a.add_track("t_main", 0, "Main").expect("w1");
    let w2 = a
        .insert_video_clip(VideoInsertSpec {
            track_id: "t_main",
            clip_id: "v1",
            asset_sha256: VALID_SHA,
            start_flicks: 0.0,
            duration_flicks: sec_f64(6),
            source_in_flicks: 0.0,
            speed: 1.0,
            master_width_px: 1920,
            master_height_px: 1080,
            color_space_code: 0,
        })
        .expect("w2");
    let w3 = a.set_clip_fades("v1", sec_f64(1), sec_f64(1)).expect("w3");
    let w4 = a
        .set_clip_component("v1", Some("comp.lower-third"))
        .expect("w4");

    for wal in [&w1, &w2, &w3, &w4] {
        let _ = b.replay_wal_envelope_cbor(wal).expect("replay");
    }
    assert_eq!(a.doc_hash_hex(), b.doc_hash_hex());
    assert_eq!(
        a.canonical_snapshot_cbor().expect("a cbor"),
        b.canonical_snapshot_cbor().expect("b cbor")
    );
}

#[test]
fn creative_metadata_preserved_across_gain_speed_and_duplicate() {
    let mut s = setup_session_with_video().expect("setup");
    let _ = s.add_track("t_ov", 1, "Overlay").expect("ov");
    let _ = s
        .set_clip_component("v1", Some("comp.badge.pro"))
        .expect("comp");
    let _ = s
        .set_clip_effects("v1", &[String::from("film-grain")], &[0.25])
        .expect("eff");
    let _ = s.set_clip_gain("v1", 0.8, Some(false)).expect("gain");
    let _ = s.set_clip_speed("v1", 1.25).expect("speed");
    let _ = s
        .duplicate_clip("v1", "v1_copy", "t_ov", sec_f64(2))
        .expect("dup");

    let snap = s.committed_snapshot();
    for id in ["v1", "v1_copy"] {
        let (_, item) = snap
            .find_item(&ClipId::try_new(id).expect("id"))
            .expect("exists");
        let clip = item.as_clip().expect("clip");
        assert_eq!(clip.creative().component_id(), Some("comp.badge.pro"));
        assert_eq!(clip.creative().effects().len(), 1);
        assert_eq!(clip.creative().effects()[0].effect_id(), "film-grain");
    }
}

#[test]
fn creative_ops_enforce_fade_transition_component_and_lock_guards() {
    let mut s = setup_session_with_video().expect("setup");
    assert!(s.set_clip_fades("v1", sec_f64(11), 0.0).is_err());
    assert!(s.set_clip_fades("v1", -1.0, 0.0).is_err());
    assert!(s.set_clip_transition("v1", 2, Some(0), sec_f64(1)).is_err());
    assert!(
        s.set_clip_transition("v1", 0, Some(99), sec_f64(1))
            .is_err()
    );
    assert!(
        s.set_clip_transition("v1", 0, Some(0), sec_f64(11))
            .is_err()
    );
    assert!(s.set_clip_component("v1", Some("")).is_err());
    assert!(s.set_clip_component("v1", Some("   ")).is_err());
    assert!(s.set_clip_component("v1", Some("bad\nid")).is_err());

    let _ = s
        .set_track_state("t_main", None, Some(true), None)
        .expect("lock");
    assert!(s.set_clip_fades("v1", sec_f64(1), 0.0).is_err());
}

#[test]
fn creative_ops_enforce_effects_and_keyframes_caps_and_bounds() {
    let mut s = setup_session_with_video().expect("setup");

    let max_ids: Vec<String> = (0..MAX_CLIP_EFFECTS).map(|i| format!("fx_{i}")).collect();
    let max_vals = vec![0.5; MAX_CLIP_EFFECTS];
    assert!(s.set_clip_effects("v1", &max_ids, &max_vals).is_ok());

    let mut over_ids = max_ids;
    over_ids.push(String::from("fx_overflow"));
    assert!(
        s.set_clip_effects("v1", &over_ids, &[0.5; MAX_CLIP_EFFECTS + 1])
            .is_err()
    );
    assert!(
        s.set_clip_effects("v1", &[String::from("fx")], &[1.5])
            .is_err()
    );
    assert!(
        s.set_clip_effects("v1", &[String::from("fx")], &[f64::NAN])
            .is_err()
    );
    assert!(
        s.set_clip_effects("v1", &[String::from("fx")], &[])
            .is_err()
    );

    assert!(
        s.set_clip_keyframes(
            "v1",
            &vec![0.0; MAX_CLIP_KEYFRAMES],
            &vec![0u32; MAX_CLIP_KEYFRAMES],
            &vec![1.0; MAX_CLIP_KEYFRAMES],
            &vec![0u32; MAX_CLIP_KEYFRAMES],
        )
        .is_ok()
    );
    assert!(
        s.set_clip_keyframes(
            "v1",
            &vec![0.0; MAX_CLIP_KEYFRAMES + 1],
            &vec![0u32; MAX_CLIP_KEYFRAMES + 1],
            &vec![1.0; MAX_CLIP_KEYFRAMES + 1],
            &vec![0u32; MAX_CLIP_KEYFRAMES + 1],
        )
        .is_err()
    );
    assert!(
        s.set_clip_keyframes("v1", &[sec_f64(11)], &[0], &[1.0], &[0])
            .is_err()
    );
    assert!(
        s.set_clip_keyframes("v1", &[0.0], &[99], &[1.0], &[0])
            .is_err()
    );
    assert!(
        s.set_clip_keyframes("v1", &[0.0], &[0], &[1.0], &[99])
            .is_err()
    );
    assert!(
        s.set_clip_keyframes("v1", &[0.0], &[0], &[f64::INFINITY], &[0])
            .is_err()
    );
}
