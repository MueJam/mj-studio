use std::num::NonZeroU32;

use muejam_kernel::hash::cbor::{CborWriter, validate_canonical_cbor};
use muejam_kernel::hash::{
    DocHash, HashError, SCHEMA_VERSION, WalEnvelope, canonical_snapshot_cbor, compute_cbor_blake3,
    compute_doc_hash,
};
use muejam_kernel::history::{
    KernelOp, TimelineHistory, Transaction, TransactionActor, TransactionId, TransactionProvenance,
};
use muejam_kernel::model::{
    AssetSha256, Clip, ClipId, ColorSpaceId, ImagePayload, MediaPayload, SpatialTransform,
    TimelineConfig, TrackId, TrackKind,
};
use muejam_kernel::store::TimelineSnapshot;
use muejam_kernel::{
    DurationFlicks, FLICKS_PER_SECOND, NonNegativeFlicks, RationalRate, StoreError,
};

const VALID_SHA: &str = "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";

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

fn make_clip(id: &str, start_s: i64) -> Result<Clip, StoreError> {
    let payload = MediaPayload::Image(ImagePayload::new(
        AssetSha256::try_new(VALID_SHA)?,
        nz(1920),
        nz(1080),
        ColorSpaceId::Rec709,
        SpatialTransform::identity(),
    ));
    Clip::try_new(ClipId::try_new(id)?, sec(start_s), dur(2)?, payload, None)
}

#[test]
fn history_canonical_hash_is_independent_of_order_and_revisions() {
    let t_a = TrackId::try_new("track-a").expect("a");
    let t_b = TrackId::try_new("track-b").expect("b");

    // Snapshot 1: add track-a then track-b; insert clips c1 then c2.
    let s1 = TimelineSnapshot::new(test_config())
        .add_track(t_a.clone(), TrackKind::Overlay, "A")
        .expect("a")
        .add_track(t_b.clone(), TrackKind::Overlay, "B")
        .expect("b")
        .insert_clip(&t_a, make_clip("c1", 1).expect("c1"))
        .expect("c1")
        .insert_clip(&t_a, make_clip("c2", 5).expect("c2"))
        .expect("c2");

    // Snapshot 2: reversed track order, reversed clip order, plus extra no-op state toggles raising snapshot_rev/track_rev.
    let s2 = TimelineSnapshot::new(test_config())
        .add_track(t_b.clone(), TrackKind::Overlay, "B")
        .expect("b")
        .add_track(t_a.clone(), TrackKind::Overlay, "A")
        .expect("a")
        .insert_clip(&t_a, make_clip("c2", 5).expect("c2"))
        .expect("c2")
        .insert_clip(&t_a, make_clip("c1", 1).expect("c1"))
        .expect("c1")
        .set_track_state(&t_a, Some(true), None, None)
        .expect("mute")
        .set_track_state(&t_a, Some(false), None, None)
        .expect("unmute");

    assert_ne!(s1.snapshot_rev(), s2.snapshot_rev());
    assert_eq!(
        canonical_snapshot_cbor(&s1).expect("cbor1"),
        canonical_snapshot_cbor(&s2).expect("cbor2")
    );
    assert_eq!(
        compute_doc_hash(&s1).expect("h1"),
        compute_doc_hash(&s2).expect("h2")
    );
    assert_eq!(
        compute_doc_hash(&s1).expect("h1"),
        compute_cbor_blake3(&canonical_snapshot_cbor(&s1).expect("cbor1"))
    );
}

#[test]
fn history_cbor_minimal_ints_i64_min_and_rfc8949_boundaries() {
    let mut w = CborWriter::new_vec();
    w.write_array_header(8);
    w.write_u64(0);
    w.write_u64(23);
    w.write_u64(24);
    w.write_u64(255);
    w.write_u64(256);
    w.write_u64(u64::MAX);
    w.write_i64(-1);
    w.write_i64(i64::MIN);
    let bytes = w.into_inner();
    validate_canonical_cbor(&bytes).expect("valid canonical cbor");
    // i64::MIN encodes as Major 1 + ai 27 (0x3b) + 0x7fff_ffff_ffff_ffff.
    assert_eq!(
        &bytes[bytes.len() - 9..],
        &[0x3b, 0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]
    );
}

#[test]
fn history_wal_envelope_roundtrip_and_req_data_05_unknown_fields() {
    let ov_id = TrackId::try_new("ov").expect("ov");
    let init = TimelineSnapshot::new(test_config())
        .add_track(ov_id.clone(), TrackKind::Overlay, "Ov")
        .expect("ov");
    let mut history = TimelineHistory::try_new(init).expect("history");
    let prov = TransactionProvenance::try_new(
        TransactionActor::Agent,
        "rough cut",
        Some("claude-sonnet"),
        Some(AssetSha256::try_new(VALID_SHA).expect("sha")),
    )
    .expect("prov");
    let tx = Transaction::try_new(
        TransactionId::try_new("tx-001").expect("txid"),
        history.committed_snapshot().snapshot_rev(),
        vec![KernelOp::InsertClip {
            track_id: ov_id,
            clip: make_clip("c1", 2).expect("c1"),
        }],
        prov,
    )
    .expect("tx");
    let env = history.commit_transaction(tx).expect("commit");
    assert_eq!(env.schema_ver(), SCHEMA_VERSION);
    let encoded = env.encode_cbor().expect("encode");
    let decoded = WalEnvelope::decode_cbor(&encoded).expect("decode");
    assert_eq!(decoded, env);

    // Craft a future schema_ver=2 CBOR map carrying nested unknown fields (including f16/null/map).
    let future_bytes = build_schema_v2_envelope(&env);
    let parsed = WalEnvelope::decode_cbor(&future_bytes).expect("forward compat decode");
    assert_eq!(parsed.schema_ver(), 2);
    assert_eq!(parsed.doc_hash(), env.doc_hash());
    assert_eq!(parsed.unknown_fields().len(), 2);
    let reencoded = parsed.encode_cbor().expect("reencode");
    assert_eq!(reencoded, future_bytes);
}

fn build_schema_v2_envelope(base: &WalEnvelope) -> Vec<u8> {
    // Sorted by RFC 8949 §4.2.1 bytewise key order (length first, then UTF-8):
    // 5: tx_id, 8: base_rev, doc_hash, next_rev, ops_cbor, 9: base_hash, ops_count,
    // 10: provenance, schema_ver, 11: future_flag, future_meta.
    let mut w = CborWriter::new_vec();
    w.write_map_header(11);
    w.write_text("tx_id");
    w.write_text(base.tx_id().as_str());
    w.write_text("base_rev");
    w.write_u64(base.base_rev());
    w.write_text("doc_hash");
    w.write_bytes(base.doc_hash().as_bytes());
    w.write_text("next_rev");
    w.write_u64(base.next_rev());
    w.write_text("ops_cbor");
    w.write_bytes(base.ops_cbor());
    w.write_text("base_hash");
    w.write_bytes(base.base_hash().as_bytes());
    w.write_text("ops_count");
    w.write_u64(u64::from(base.ops_count()));
    w.write_text("provenance");
    w.write_map_header(2);
    w.write_text("actor");
    w.write_text("agent");
    w.write_text("label");
    w.write_text("rough cut");
    w.write_text("schema_ver");
    w.write_u64(2);
    w.write_text("future_flag");
    w.write_bool(true);
    w.write_text("future_meta");
    w.write_array_header(2);
    w.write_null();
    w.write_map_header(1);
    w.write_text("k");
    w.write_text("v");
    w.into_inner()
}

#[test]
fn history_rejects_hostile_non_canonical_deep_and_schema_zero_cbor() {
    // Non-minimal integer (0x18 0x05 encodes 5 in 2 bytes instead of 1).
    assert_eq!(
        validate_canonical_cbor(&[0x18, 0x05]).unwrap_err(),
        HashError::NonMinimalInteger
    );
    // Indefinite-length array / break byte.
    assert_eq!(
        validate_canonical_cbor(&[0x9f, 0xff]).unwrap_err(),
        HashError::IndefiniteLengthNotAllowed
    );
    // Trailing garbage byte after valid integer 1.
    assert_eq!(
        validate_canonical_cbor(&[0x01, 0x00]).unwrap_err(),
        HashError::TrailingBytes
    );
    // Duplicate map key inside nested map: { "a": { "x": 1, "x": 2 } }.
    let dup_nested = [0xa1, 0x61, b'a', 0xa2, 0x61, b'x', 0x01, 0x61, b'x', 0x02];
    assert_eq!(
        validate_canonical_cbor(&dup_nested).unwrap_err(),
        HashError::DuplicateCborKey
    );
    // Misordered map keys inside nested map: { "a": { "b": 1, "a": 2 } }.
    let bad_order = [0xa1, 0x61, b'a', 0xa2, 0x61, b'b', 0x01, 0x61, b'a', 0x02];
    assert_eq!(
        validate_canonical_cbor(&bad_order).unwrap_err(),
        HashError::NonCanonicalKeyOrder
    );
    // Nesting depth > MAX_CBOR_DEPTH (16) rejected iteratively with zero recursion.
    let mut deep = vec![0x81u8; 17];
    deep.push(0x00);
    assert_eq!(
        validate_canonical_cbor(&deep).unwrap_err(),
        HashError::MaxDepthExceeded { max: 16 }
    );
    // schema_ver = 0 rejected by WalEnvelope::decode_cbor.
    let mut zero_ver = CborWriter::new_vec();
    zero_ver.write_map_header(1);
    zero_ver.write_text("schema_ver");
    zero_ver.write_u64(0);
    assert_eq!(
        WalEnvelope::decode_cbor(&zero_ver.into_inner()).unwrap_err(),
        HashError::InvalidSchemaVersion
    );
    // Verify DocHash hex display is 64 lowercase hex chars.
    let h = DocHash::from_bytes([0xab; 32]);
    assert_eq!(h.to_hex().len(), 64);
    assert_eq!(h.to_hex(), "ab".repeat(32));
}
