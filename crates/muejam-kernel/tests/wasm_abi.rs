mod common;

use muejam_kernel::hash::{CborWriter, WalEnvelope, canonical_snapshot_cbor, compute_doc_hash};
use muejam_kernel::model::{
    AssetSha256, AudioGeneratorPayload, AudioStemRole, CaptionGeneratorPayload, Clip,
    GeneratorPayload, MediaPayload, SpatialTransform, StoreError, TrackKind, VectorPayload,
};
use muejam_kernel::verifier::{VerifierCode, VerifierSeverity};
use muejam_kernel::wasm::{
    AudioInsertSpec, CaptionInsertSpec, KernelAbiError, KernelSession, Stage1FlatInput,
    VideoInsertSpec, decode_snapshot_cbor,
};
use muejam_kernel::{FLICKS_PER_SECOND, GainLinear, TimelineSnapshot};

use common::{
    VALID_SHA, anchor_to, audio_clip, base_snapshot, caption_clip, cid, dur_sec, gap_item,
    image_clip, nz, sec, tid, video_clip, visual_gen_clip,
};

fn sec_f64(n: i64) -> f64 {
    (n * FLICKS_PER_SECOND) as f64
}

fn default_safe_and_thresholds() -> [f64; 9] {
    [0.05, 0.05, 0.95, 0.95, 1e-4, -1.0, -14.0, 0.5, 2.0]
}

fn std_video<'a>(track_id: &'a str, clip_id: &'a str, dur_s: i64) -> VideoInsertSpec<'a> {
    VideoInsertSpec {
        track_id,
        clip_id,
        asset_sha256: VALID_SHA,
        start_flicks: 0.0,
        duration_flicks: sec_f64(dur_s),
        source_in_flicks: 0.0,
        speed: 1.0,
        master_width_px: 1920,
        master_height_px: 1080,
        color_space_code: 0,
    }
}

fn std_caption<'a>(
    track_id: &'a str,
    clip_id: &'a str,
    start_s: i64,
    dur_s: i64,
    parent: Option<&'a str>,
) -> CaptionInsertSpec<'a> {
    CaptionInsertSpec {
        track_id,
        clip_id,
        text: "Hello",
        font_family: "Inter",
        font_size_px: 48.0,
        start_flicks: sec_f64(start_s),
        duration_flicks: sec_f64(dur_s),
        anchor_parent_id: parent,
        anchor_source_pts_flicks: sec_f64(start_s),
    }
}

fn all_variants_snapshot() -> Result<TimelineSnapshot, StoreError> {
    let (base, main_id, ov_id, cap_id) = base_snapshot()?;
    let aud_id = tid("t_aud")?;
    let v1 = video_clip("v1", sec(0), dur_sec(4), sec(0), 1.5, None)?;
    let g1 = gap_item("g1", sec(4), dur_sec(2))?;
    let img = image_clip("img1", sec(0), dur_sec(2), anchor_to("v1", sec(0))?)?;
    let vec_clip = Clip::try_new(
        cid("vec1")?,
        sec(2),
        dur_sec(1),
        MediaPayload::Vector(VectorPayload::new(
            AssetSha256::try_new(VALID_SHA)?,
            nz(512),
            nz(512),
            SpatialTransform::identity(),
        )),
        None,
    )?;
    let vgen = visual_gen_clip("vgen1", sec(3), dur_sec(1), None)?;
    let aud = audio_clip("a1", sec(0), dur_sec(3), sec(0), 1.0, None)?;
    let agen = Clip::try_new(
        cid("agen1")?,
        sec(3),
        dur_sec(1),
        MediaPayload::Generator(GeneratorPayload::Audio(AudioGeneratorPayload::try_new(
            None,
            "bgm gen",
            GainLinear::UNITY,
            AudioStemRole::Music,
        )?)),
        None,
    )?;
    let cap = caption_clip("cap1", sec(0), dur_sec(2), None)?;
    let cgen = Clip::try_new(
        cid("cgen1")?,
        sec(2),
        dur_sec(2),
        MediaPayload::Generator(GeneratorPayload::Caption(CaptionGeneratorPayload::try_new(
            Some("gen:cap:1"),
            "cap gen",
            "generated subtitle",
            SpatialTransform::identity(),
        )?)),
        None,
    )?;
    let snap = base
        .add_track(aud_id.clone(), TrackKind::Audio, "Audio")?
        .replace_track_items(&main_id, vec![muejam_kernel::TrackItem::Clip(v1), g1])?
        .insert_clip(&ov_id, img)?
        .insert_clip(&ov_id, vec_clip)?
        .insert_clip(&ov_id, vgen)?
        .insert_clip(&aud_id, aud)?
        .insert_clip(&aud_id, agen)?
        .insert_clip(&cap_id, cap)?
        .insert_clip(&cap_id, cgen)?
        .set_track_state(&ov_id, Some(true), Some(true), None)?;
    Ok(snap)
}

#[test]
fn abi_int53_wire_bounds_and_locked_track_rejections() {
    let mut s = KernelSession::try_new(1920, 1080, 30, 1, 0, 48_000).expect("new");
    let _ = s.add_track("t_main", 0, "Main").expect("main");
    assert!(s.query_frame_plan_flat(f64::NAN).is_err());
    assert!(s.query_frame_plan_flat(1e30).is_err());
    assert!(s.query_frame_plan_flat(0.5).is_err());
    assert!(s.query_frame_plan_flat(-1.0).is_err());

    let _ = s
        .set_track_state("t_main", None, Some(true), None)
        .expect("lock");
    let err = s.insert_video_clip(VideoInsertSpec {
        track_id: "t_main",
        clip_id: "v1",
        asset_sha256: VALID_SHA,
        start_flicks: 0.0,
        duration_flicks: sec_f64(2),
        source_in_flicks: 0.0,
        speed: 1.0,
        master_width_px: 1920,
        master_height_px: 1080,
        color_space_code: 0,
    });
    assert!(err.is_err());
}

#[test]
fn abi_cold_open_cbor_roundtrip_all_variants_and_neg_zero_rejection() {
    let snap = all_variants_snapshot().expect("snap");
    let orig_hash = compute_doc_hash(&snap).expect("hash");
    let bytes = canonical_snapshot_cbor(&snap).expect("cbor");

    let decoded = decode_snapshot_cbor(&bytes).expect("decode");
    assert_eq!(compute_doc_hash(&decoded).expect("h2"), orig_hash);
    assert_eq!(decoded.snapshot_rev(), 0);
    let session = KernelSession::from_snapshot_cbor(&bytes).expect("session");
    assert_eq!(session.doc_hash_hex(), orig_hash.to_hex());

    // Reject trailing bytes and non-canonical -0.0 f64 in CBOR.
    let mut bad_trailing = bytes.clone();
    bad_trailing.push(0x00);
    assert!(decode_snapshot_cbor(&bad_trailing).is_err());

    // Reject non-canonical -0.0 f64 bytes inside canonical snapshot CBOR.
    let pos_zero_f64: [u8; 9] = [0xfb, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
    if let Some(idx) = bytes.windows(9).position(|w| w == pos_zero_f64) {
        let mut neg_zero = bytes.clone();
        neg_zero[idx + 1] = 0x80; // flip sign bit to -0.0
        assert!(decode_snapshot_cbor(&neg_zero).is_err());
    }

    let mut w = CborWriter::new_vec();
    w.write_map_header(1);
    w.write_text("schema_ver");
    w.write_u64(0);
    assert!(decode_snapshot_cbor(&w.into_inner()).is_err());
}

#[test]
fn abi_wal_replay_roundtrip_and_precommit_corrupt_rollback() {
    let mut src = KernelSession::try_new(1920, 1080, 30, 1, 0, 48_000).expect("src");
    let mut dst = src.fork_slice().expect("fork");

    let env1 = src.add_track("t_main", 0, "Main").expect("m");
    let env2 = src.add_track("t_cap", 3, "Captions").expect("c");
    let env3 = src
        .insert_video_clip(std_video("t_main", "v1", 4))
        .expect("v1");
    let env4 = src
        .insert_caption_clip(std_caption("t_cap", "c1", 1, 1, Some("v1")))
        .expect("c1");
    let env5 = src
        .ripple_split("t_main", "v1", sec_f64(2), "v2", 0)
        .expect("split");

    for env in [&env1, &env2, &env3, &env4, &env5] {
        let _ = KernelSession::validate_wal_envelope_cbor(env).expect("valid");
        let _ = dst.replay_wal_envelope_cbor(env).expect("replay");
    }
    assert_eq!(dst.doc_hash_hex(), src.doc_hash_hex());
    assert_eq!(
        dst.snapshot_rev().expect("r"),
        src.snapshot_rev().expect("r")
    );

    // Corrupt a valid envelope's doc_hash: replay must fail with ZERO mutation to dst!
    let env6 = src
        .ripple_trim("t_main", "v1", sec_f64(3), f64::NAN, 0)
        .expect("trim");
    let decoded = WalEnvelope::decode_cbor(&env6).expect("dec");
    let mut tampered = env6.clone();
    let doc_hash = decoded.doc_hash();
    let doc_bytes = doc_hash.as_bytes();
    if let Some(pos) = tampered.windows(32).position(|w| w == doc_bytes) {
        tampered[pos] ^= 0xff;
    }
    let pre_hash = dst.doc_hash_hex();
    let pre_undo = dst.undo_depth();
    let pre_redo = dst.redo_depth();
    let err = dst.replay_wal_envelope_cbor(&tampered);
    assert!(matches!(err, Err(KernelAbiError::WalMismatch { .. })));
    assert_eq!(dst.doc_hash_hex(), pre_hash);
    assert_eq!(dst.undo_depth(), pre_undo);
    assert_eq!(dst.redo_depth(), pre_redo);

    // Subsequent local commit on dst after WAL replay must NOT collide with replayed tx_1..tx_5.
    let next_env = dst
        .set_track_state("t_cap", Some(true), None, None)
        .expect("local");
    let next_dec = WalEnvelope::decode_cbor(&next_env).expect("dec2");
    let first_dec = WalEnvelope::decode_cbor(&env1).expect("dec1");
    assert_ne!(next_dec.tx_id(), first_dec.tx_id());
    assert_ne!(next_dec.tx_id().as_str(), "tx_1");
    assert_ne!(next_dec.tx_id().as_str(), "tx_5");
}

#[test]
fn abi_flat_queries_wgsl_matrix_and_undo_redo_hash() {
    let mut s = KernelSession::try_new(1920, 1080, 30, 1, 0, 48_000).expect("s");
    let _ = s.add_track("t_main", 0, "Main").expect("m");
    let _ = s.add_track("t_aud", 2, "Audio").expect("a");
    let _ = s
        .insert_video_clip(VideoInsertSpec {
            track_id: "t_main",
            clip_id: "v1",
            asset_sha256: VALID_SHA,
            start_flicks: 0.0,
            duration_flicks: sec_f64(4),
            source_in_flicks: 0.0,
            speed: 1.0,
            master_width_px: 1920,
            master_height_px: 1080,
            color_space_code: 0,
        })
        .expect("v1");
    let _ = s
        .insert_audio_clip(AudioInsertSpec {
            track_id: "t_aud",
            clip_id: "a1",
            asset_sha256: VALID_SHA,
            start_flicks: 0.0,
            duration_flicks: sec_f64(2),
            source_in_flicks: 0.0,
            speed: 1.0,
            sample_rate_hz: 48_000,
            gain_linear: 1.0,
            role_code: 0,
        })
        .expect("a1");

    let _ = s.sync_index();
    let fp = s.query_frame_plan_flat(sec_f64(1)).expect("fp");
    assert_eq!(fp.len(), 8); // 2 active items * 4 u32s
    let rng = s.query_range_flat(0.0, sec_f64(4)).expect("rng");
    assert_eq!(rng.len(), 8);
    assert_eq!(s.evaluate_clip_wgsl_matrix("v1").expect("mat").len(), 12);
    assert!(s.evaluate_clip_wgsl_matrix("a1").expect("aud").is_empty());

    let h_before = s.doc_hash_hex();
    let _ = s
        .replace_clip_with_gap("t_main", "v1", "g1", 0)
        .expect("gap");
    assert_ne!(s.doc_hash_hex(), h_before);
    assert!(s.undo());
    assert_eq!(s.doc_hash_hex(), h_before);
    assert!(s.redo());
    assert_ne!(s.doc_hash_hex(), h_before);
}

#[test]
fn abi_verify_stage1_flat_metrics_and_fork_reset() {
    let mut s = KernelSession::try_new(1920, 1080, 30, 1, 0, 48_000).expect("s");
    let _ = s.add_track("t_main", 0, "Main").expect("m");
    let _ = s.add_track("t_cap", 3, "Captions").expect("c");
    let _ = s
        .insert_video_clip(std_video("t_main", "v1", 4))
        .expect("v1");
    let _ = s
        .insert_caption_clip(std_caption("t_cap", "c1", 0, 2, None))
        .expect("c1");

    let cfg = default_safe_and_thresholds();
    let ok_lp = [-14.0, -1.5, 0.0, 0.0];
    let ok_flat = s
        .verify_stage1_flat(Stage1FlatInput {
            safe_and_thresholds_f64: &cfg,
            flags_u32: 0b0011,
            loudness_and_pause_f64: &ok_lp,
            caption_boxes_u32: &[1, 0, 400, 64],
            luma_summaries_f64: &[0.0, 0.5, 0.05],
            luma_sample_timestamps_f64: &[sec_f64(1)],
            luma_sample_counts_u32: &[4],
            luma_samples_f32: &[0.1, 0.9, 0.2, 0.8],
        })
        .expect("ok");
    assert_eq!(ok_flat, vec![1, 0, 0]);
    assert!(s.last_verify_metrics_f64().is_empty());

    let bad_lp = [-11.0, -0.5, 0.0, 0.0];
    let bad_flat = s
        .verify_stage1_flat(Stage1FlatInput {
            safe_and_thresholds_f64: &cfg,
            flags_u32: 0b0011,
            loudness_and_pause_f64: &bad_lp,
            caption_boxes_u32: &[1, 0, 1900, 200],
            luma_summaries_f64: &[0.0, 0.0, 0.0],
            luma_sample_timestamps_f64: &[],
            luma_sample_counts_u32: &[],
            luma_samples_f32: &[],
        })
        .expect("bad");
    assert_eq!(bad_flat[0], 0);
    assert_eq!(bad_flat[2], 4);
    assert_eq!(s.last_verify_metrics_f64().len(), 12);
    assert_eq!(
        bad_flat[3],
        u32::from(VerifierCode::CaptionSafeZoneViolation.as_u16())
    );
    assert_eq!(bad_flat[4], u32::from(VerifierSeverity::HardFail.as_u8()));
    assert_eq!((bad_flat[5], bad_flat[6]), (1, 0));
    assert!(
        s.fork_slice()
            .expect("fork")
            .last_verify_metrics_f64()
            .is_empty()
    );
}

#[test]
fn abi_verify_stage1_flat_slice_and_gap_guards() {
    let mut s = KernelSession::try_new(1920, 1080, 30, 1, 0, 48_000).expect("s");
    let _ = s.add_track("t_main", 0, "Main").expect("m");
    let _ = s.insert_gap("t_main", "g1", 0.0, sec_f64(1)).expect("g");
    let cfg = default_safe_and_thresholds();
    let ok_lp = [-14.0, -1.5, 0.0, 0.0];
    assert!(
        s.verify_stage1_flat(Stage1FlatInput {
            safe_and_thresholds_f64: &cfg,
            flags_u32: 1,
            loudness_and_pause_f64: &ok_lp,
            caption_boxes_u32: &[],
            luma_summaries_f64: &[],
            luma_sample_timestamps_f64: &[0.0],
            luma_sample_counts_u32: &[3],
            luma_samples_f32: &[0.1, 0.2],
        })
        .is_err()
    );
    assert!(
        s.verify_stage1_flat(Stage1FlatInput {
            safe_and_thresholds_f64: &cfg,
            flags_u32: 1,
            loudness_and_pause_f64: &ok_lp,
            caption_boxes_u32: &[9, 0, 100, 50],
            luma_summaries_f64: &[],
            luma_sample_timestamps_f64: &[],
            luma_sample_counts_u32: &[],
            luma_samples_f32: &[],
        })
        .is_err()
    );
    assert!(
        s.verify_stage1_flat(Stage1FlatInput {
            safe_and_thresholds_f64: &cfg,
            flags_u32: 1,
            loudness_and_pause_f64: &ok_lp,
            caption_boxes_u32: &[0, 0, 100, 50],
            luma_summaries_f64: &[],
            luma_sample_timestamps_f64: &[],
            luma_sample_counts_u32: &[],
            luma_samples_f32: &[],
        })
        .is_err()
    );
}
