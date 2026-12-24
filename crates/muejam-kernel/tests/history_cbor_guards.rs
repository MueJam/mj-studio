use std::num::NonZeroU32;
use std::sync::Arc;

use muejam_kernel::hash::cbor::{CborWriter, validate_canonical_cbor};
use muejam_kernel::hash::{HashError, WalEnvelope, canonical_snapshot_cbor};
use muejam_kernel::history::{
    KernelOp, TimelineHistory, Transaction, TransactionActor, TransactionId, TransactionProvenance,
};
use muejam_kernel::model::{
    AssetSha256, AudioGeneratorPayload, AudioPayload, AudioStemRole, CaptionGeneratorPayload,
    CaptionPayload, Clip, ClipId, ColorSpaceId, ContentAnchor, GainLinear, Gap, GeneratorPayload,
    ImagePayload, MediaPayload, SpatialTransform, SpeedMultiplier, TimelineConfig, TrackId,
    TrackKind, VectorPayload, VideoPayload, VideoPayloadSpec, VisualGeneratorPayload,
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

fn build_variant_payloads() -> Result<[MediaPayload; 8], StoreError> {
    let sha = AssetSha256::try_new(VALID_SHA)?;
    let tf = SpatialTransform::identity();
    let vid = MediaPayload::Video(VideoPayload::new(VideoPayloadSpec {
        asset_sha256: sha.clone(),
        master_width_px: nz(1920),
        master_height_px: nz(1080),
        color_space: ColorSpaceId::Rec709,
        source_in_flicks: NonNegativeFlicks::ZERO,
        speed: SpeedMultiplier::ONE,
        transform: tf,
        has_embedded_audio: true,
        gain_linear: GainLinear::UNITY,
        audio_muted: false,
    }));
    let img = MediaPayload::Image(ImagePayload::new(
        sha.clone(),
        nz(1920),
        nz(1080),
        ColorSpaceId::Rec709,
        tf,
    ));
    let vec_p = MediaPayload::Vector(VectorPayload::new(sha.clone(), nz(512), nz(512), tf));
    let aud = MediaPayload::Audio(AudioPayload::new(
        sha,
        nz(48_000),
        NonNegativeFlicks::ZERO,
        SpeedMultiplier::ONE,
        GainLinear::UNITY,
        AudioStemRole::Voice,
    ));
    let cap = MediaPayload::Caption(CaptionPayload::try_new("Hi", "Inter", 48.0, tf)?);
    let g_vis = MediaPayload::Generator(GeneratorPayload::Visual(VisualGeneratorPayload::try_new(
        Some("gen:1"),
        "B-roll",
        nz(1920),
        nz(1080),
        tf,
    )?));
    let g_aud = MediaPayload::Generator(GeneratorPayload::Audio(AudioGeneratorPayload::try_new(
        Some("gen:2"),
        "VO",
        GainLinear::UNITY,
        AudioStemRole::Voice,
    )?));
    let g_cap = MediaPayload::Generator(GeneratorPayload::Caption(
        CaptionGeneratorPayload::try_new(None, "Sub", "Hola", tf)?,
    ));
    Ok([vid, img, vec_p, aud, cap, g_vis, g_aud, g_cap])
}

fn build_all_variant_snapshot() -> Result<TimelineSnapshot, StoreError> {
    let [vid, img, vec_p, aud, cap, g_vis, g_aud, g_cap] = build_variant_payloads()?;
    let cfg = TimelineConfig::new(
        nz(1920),
        nz(1080),
        RationalRate::FPS_30,
        ColorSpaceId::Rec709,
        nz(48_000),
    );
    let (m, ov, au, ca) = (
        TrackId::try_new("main")?,
        TrackId::try_new("ov")?,
        TrackId::try_new("au")?,
        TrackId::try_new("ca")?,
    );
    let anchor = Some(ContentAnchor::new(ClipId::try_new("v1")?, sec(1)));
    TimelineSnapshot::new(cfg)
        .add_track(m.clone(), TrackKind::Main, "Main")?
        .add_track(ov.clone(), TrackKind::Overlay, "Ov")?
        .add_track(au.clone(), TrackKind::Audio, "Au")?
        .add_track(ca.clone(), TrackKind::Caption, "Ca")?
        .insert_clip(
            &m,
            Clip::try_new(ClipId::try_new("v1")?, sec(0), dur(3)?, vid, None)?,
        )?
        .insert_gap(&m, Gap::try_new(ClipId::try_new("g1")?, sec(3), dur(1)?)?)?
        .insert_clip(
            &ov,
            Clip::try_new(ClipId::try_new("i1")?, sec(0), dur(2)?, img, anchor)?,
        )?
        .insert_clip(
            &ov,
            Clip::try_new(ClipId::try_new("vc1")?, sec(1), dur(2)?, vec_p, None)?,
        )?
        .insert_clip(
            &ov,
            Clip::try_new(ClipId::try_new("gv1")?, sec(2), dur(2)?, g_vis, None)?,
        )?
        .insert_clip(
            &au,
            Clip::try_new(ClipId::try_new("a1")?, sec(0), dur(2)?, aud, None)?,
        )?
        .insert_clip(
            &au,
            Clip::try_new(ClipId::try_new("ga1")?, sec(2), dur(2)?, g_aud, None)?,
        )?
        .insert_clip(
            &ca,
            Clip::try_new(ClipId::try_new("c1")?, sec(0), dur(2)?, cap, None)?,
        )?
        .insert_clip(
            &ca,
            Clip::try_new(ClipId::try_new("gc1")?, sec(2), dur(2)?, g_cap, None)?,
        )
}

#[test]
fn history_all_payloads_and_ops_pass_strict_rfc8949_validator() {
    let snap = build_all_variant_snapshot().expect("full snapshot");
    let snap_cbor = canonical_snapshot_cbor(&snap).expect("cbor");
    validate_canonical_cbor(&snap_cbor).expect("snapshot cbor strictly canonical");

    let mut history = TimelineHistory::try_new(snap).expect("history");
    let tx = Transaction::try_new(
        TransactionId::try_new("tx-canon").expect("tid"),
        history.committed_snapshot().snapshot_rev(),
        vec![
            KernelOp::SetTrackState {
                track_id: TrackId::try_new("ov").expect("ov"),
                muted: Some(true),
                locked: None,
                hidden: None,
            },
            KernelOp::RemoveTrack {
                track_id: TrackId::try_new("ca").expect("ca"),
            },
            KernelOp::RestoreTrack {
                track_id: TrackId::try_new("ca").expect("ca"),
                kind: TrackKind::Caption,
                name: Arc::from("Ca"),
                muted: false,
                locked: false,
                hidden: false,
                items: Arc::from([]),
            },
        ],
        TransactionProvenance::try_new(TransactionActor::Script, "canon", None, None).expect("p"),
    )
    .expect("tx");
    let env = history.commit_transaction(tx).expect("commit");
    validate_canonical_cbor(&env.encode_cbor().expect("enc")).expect("envelope canonical");
    validate_canonical_cbor(env.ops_cbor()).expect("ops_cbor canonical");
}

fn write_envelope_with_custom_provenance(
    prov_bytes: &[u8],
    extra_unknown: Option<(&str, &[u8])>,
) -> Vec<u8> {
    let mut w = CborWriter::new_vec();
    w.write_map_header(if extra_unknown.is_some() { 10 } else { 9 });
    w.write_text("tx_id");
    w.write_text("tx-1");
    w.write_text("base_rev");
    w.write_u64(0);
    w.write_text("doc_hash");
    w.write_bytes(&[1u8; 32]);
    w.write_text("next_rev");
    w.write_u64(1);
    w.write_text("ops_cbor");
    w.write_bytes(&[0x80]);
    w.write_text("base_hash");
    w.write_bytes(&[0u8; 32]);
    w.write_text("ops_count");
    w.write_u64(1);
    w.write_text("provenance");
    w.write_raw_item(prov_bytes);
    w.write_text("schema_ver");
    w.write_u64(2);
    if let Some((k, raw)) = extra_unknown {
        w.write_text(k);
        w.write_raw_item(raw);
    }
    w.into_inner()
}

#[test]
fn history_rejects_bad_provenance_keys_empty_depth17_and_accepts_major7_unknowns() {
    // Misordered provenance keys {"label": "x", "actor": "human"}.
    let mut bad_ord = CborWriter::new_vec();
    bad_ord.write_map_header(2);
    bad_ord.write_text("label");
    bad_ord.write_text("x");
    bad_ord.write_text("actor");
    bad_ord.write_text("human");
    assert_eq!(
        WalEnvelope::decode_cbor(&write_envelope_with_custom_provenance(
            &bad_ord.into_inner(),
            None
        ))
        .unwrap_err(),
        HashError::NonCanonicalKeyOrder
    );

    // Duplicate provenance keys {"actor": "human", "actor": "agent"}.
    let mut dup_prov = CborWriter::new_vec();
    dup_prov.write_map_header(2);
    dup_prov.write_text("actor");
    dup_prov.write_text("human");
    dup_prov.write_text("actor");
    dup_prov.write_text("agent");
    assert_eq!(
        WalEnvelope::decode_cbor(&write_envelope_with_custom_provenance(
            &dup_prov.into_inner(),
            None
        ))
        .unwrap_err(),
        HashError::DuplicateCborKey
    );

    // Depth-17 empty container [0x81; 16] + 0x80 rejected.
    let mut empty_deep = vec![0x81u8; 16];
    empty_deep.push(0x80);
    assert_eq!(
        validate_canonical_cbor(&empty_deep).unwrap_err(),
        HashError::MaxDepthExceeded { max: 16 }
    );

    // Unknown field with Major 7 f16, f32, f64, and undefined (0xf7) round-trips verbatim.
    let mut valid_prov = CborWriter::new_vec();
    valid_prov.write_map_header(2);
    valid_prov.write_text("actor");
    valid_prov.write_text("human");
    valid_prov.write_text("label");
    valid_prov.write_text("ok");
    let m7_array: Vec<u8> = vec![
        0x84, 0xf7, 0xf9, 0x3c, 0x00, 0xfa, 0x3f, 0x80, 0x00, 0x00, 0xfb, 0x3f, 0xf0, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00,
    ];
    let bytes = write_envelope_with_custom_provenance(
        &valid_prov.into_inner(),
        Some(("future_vals", &m7_array)),
    );
    let env = WalEnvelope::decode_cbor(&bytes).expect("major7 unknown ok");
    assert_eq!(env.encode_cbor().expect("reenc"), bytes);
}
