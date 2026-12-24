use std::num::NonZeroU32;
use std::sync::Arc;

use muejam_kernel::hash::compute_doc_hash;
use muejam_kernel::history::{
    TimelineHistory, Transaction, TransactionActor, TransactionId, TransactionProvenance,
};
use muejam_kernel::model::{
    AssetSha256, AudioPayload, AudioStemRole, CaptionPayload, Clip, ClipId, ColorSpaceId,
    ContentAnchor, GainLinear, Gap, ImagePayload, MediaPayload, SpatialTransform, SpeedMultiplier,
    TimelineConfig, TrackId, TrackItem, TrackKind, VideoPayload, VideoPayloadSpec,
};
use muejam_kernel::ripple::{
    RippleEdit, RippleError, apply_ripple_edit, compile_ripple_op, pack_magnetic_sequence,
    plan_ripple_edit,
};
use muejam_kernel::store::TimelineSnapshot;
use muejam_kernel::{
    DurationFlicks, FLICKS_PER_SECOND, NonNegativeFlicks, RationalRate, StoreError,
};

const VALID_SHA: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

fn nz(v: u32) -> NonZeroU32 {
    NonZeroU32::new(v).unwrap_or(NonZeroU32::MIN)
}

fn sec(n: i64) -> NonNegativeFlicks {
    NonNegativeFlicks::try_new(n * FLICKS_PER_SECOND).unwrap_or(NonNegativeFlicks::ZERO)
}

fn dur_sec(n: i64) -> DurationFlicks {
    DurationFlicks::try_new(n * FLICKS_PER_SECOND).unwrap_or(DurationFlicks::MIN)
}

fn cid(raw: &str) -> ClipId {
    ClipId::try_new(raw).unwrap_or_else(|_| unreachable!())
}

fn video_clip(
    id: &str,
    dur: DurationFlicks,
    src_in: NonNegativeFlicks,
    speed: f64,
) -> Result<TrackItem, StoreError> {
    let payload = MediaPayload::Video(VideoPayload::new(VideoPayloadSpec {
        asset_sha256: AssetSha256::try_new(VALID_SHA)?,
        master_width_px: nz(1920),
        master_height_px: nz(1080),
        color_space: ColorSpaceId::Rec709,
        source_in_flicks: src_in,
        speed: SpeedMultiplier::try_new(speed)?,
        transform: SpatialTransform::identity(),
        has_embedded_audio: true,
        gain_linear: GainLinear::UNITY,
        audio_muted: false,
    }));
    Ok(TrackItem::Clip(Clip::try_new(
        ClipId::try_new(id)?,
        NonNegativeFlicks::ZERO,
        dur,
        payload,
        None,
    )?))
}

fn image_clip(
    id: &str,
    start_s: i64,
    dur_s: i64,
    anchor: Option<ContentAnchor>,
) -> Result<Clip, StoreError> {
    let payload = MediaPayload::Image(ImagePayload::new(
        AssetSha256::try_new(VALID_SHA)?,
        nz(640),
        nz(360),
        ColorSpaceId::Rec709,
        SpatialTransform::identity(),
    ));
    Clip::try_new(
        ClipId::try_new(id)?,
        sec(start_s),
        dur_sec(dur_s),
        payload,
        anchor,
    )
}

fn multi_track_snapshot()
-> Result<(TimelineSnapshot, TrackId, TrackId, TrackId, TrackId), StoreError> {
    let cfg = TimelineConfig::new(
        nz(1920),
        nz(1080),
        RationalRate::FPS_30,
        ColorSpaceId::Rec709,
        nz(48_000),
    );
    let (main_id, ov_id) = (TrackId::try_new("t_main")?, TrackId::try_new("t_ov")?);
    let (aud_id, cap_id) = (TrackId::try_new("t_aud")?, TrackId::try_new("t_cap")?);
    let snap = TimelineSnapshot::new(cfg)
        .add_track(main_id.clone(), TrackKind::Main, "Main")?
        .add_track(ov_id.clone(), TrackKind::Overlay, "Overlay")?
        .add_track(aud_id.clone(), TrackKind::Audio, "Audio")?
        .add_track(cap_id.clone(), TrackKind::Caption, "Caption")?;
    let aud = Clip::try_new(
        ClipId::try_new("au1")?,
        sec(2),
        dur_sec(4),
        MediaPayload::Audio(AudioPayload::new(
            AssetSha256::try_new(VALID_SHA)?,
            nz(48_000),
            NonNegativeFlicks::ZERO,
            SpeedMultiplier::try_new(1.0)?,
            GainLinear::UNITY,
            AudioStemRole::Music,
        )),
        None,
    )?;
    let cap = Clip::try_new(
        ClipId::try_new("cp1")?,
        sec(1),
        dur_sec(2),
        MediaPayload::Caption(CaptionPayload::try_new(
            "hi",
            "Inter",
            48.0,
            SpatialTransform::identity(),
        )?),
        None,
    )?;
    let snap = snap
        .insert_clip(&ov_id, image_clip("ov1", 5, 3, None)?)?
        .insert_clip(&aud_id, aud)?
        .insert_clip(&cap_id, cap)?;
    Ok((snap, main_id, ov_id, aud_id, cap_id))
}

#[test]
fn ripple_split_speed_exact_gap_and_lift_replace() {
    let (snap, main_id, _, _, _) = multi_track_snapshot().expect("base");
    let items = pack_magnetic_sequence(vec![
        video_clip("v2x", dur_sec(4), sec(10), 2.0).expect("v"),
        TrackItem::Clip(image_clip("img", 0, 6, None).expect("i")),
        TrackItem::Gap(Gap::try_new(cid("g0"), NonNegativeFlicks::ZERO, dur_sec(4)).expect("g")),
    ])
    .expect("pack");
    let snap = snap.replace_track_items(&main_id, items).expect("init");

    let (snap, psp) = apply_ripple_edit(
        &snap,
        &RippleEdit::SplitItem {
            track_id: main_id.clone(),
            item_id: cid("v2x"),
            split_at_flicks: sec(1),
            right_item_id: cid("v2x_r"),
        },
    )
    .expect("split");
    assert_eq!(psp.net_duration_delta_flicks(), 0);
    assert_eq!(
        psp.split_record().expect("rec").right_source_in_flicks,
        Some(sec(12))
    );
    assert_eq!(
        snap.track(&main_id).expect("m").items()[2].start_flicks(),
        sec(4)
    );
    assert_eq!(
        snap.track(&main_id).expect("m").items()[1]
            .as_clip()
            .expect("r")
            .source_in_flicks(),
        Some(sec(12))
    );

    let (snap, pgsp) = apply_ripple_edit(
        &snap,
        &RippleEdit::SplitItem {
            track_id: main_id.clone(),
            item_id: cid("g0"),
            split_at_flicks: sec(12),
            right_item_id: cid("g0_r"),
        },
    )
    .expect("gsp");
    assert!(pgsp.split_record().is_none() && pgsp.net_duration_delta_flicks() == 0);

    let (snap, plift) = apply_ripple_edit(
        &snap,
        &RippleEdit::ReplaceClipWithGap {
            track_id: main_id.clone(),
            clip_id: cid("img"),
            gap_id: cid("g_lift"),
        },
    )
    .expect("lift");
    assert_eq!(plift.net_duration_delta_flicks(), 0);
    assert_eq!(plift.deleted_clip_ids(), &[cid("img")]);
    assert!(snap.track(&main_id).expect("m").items()[2].is_gap());
}

#[test]
fn ripple_split_extreme_speed_overflow_never_saturates() {
    let (snap, main_id, _, _, _) = multi_track_snapshot().expect("base");
    let huge = video_clip(
        "huge",
        DurationFlicks::try_new(i64::MAX / 16).expect("d"),
        NonNegativeFlicks::ZERO,
        64.0,
    )
    .expect("huge");
    let snap = snap.replace_track_items(&main_id, vec![huge]).expect("set");
    let res = plan_ripple_edit(
        &snap,
        &RippleEdit::SplitItem {
            track_id: main_id,
            item_id: cid("huge"),
            split_at_flicks: NonNegativeFlicks::try_new(i64::MAX / 32).expect("mid"),
            right_item_id: cid("huge_r"),
        },
    );
    assert_eq!(res, Err(RippleError::Store(StoreError::TimeOverflow)));
}

#[test]
fn ripple_keeps_non_magnetic_tracks_structurally_shared() {
    let (snap, main_id, ov_id, aud_id, cap_id) = multi_track_snapshot().expect("base");
    let items = pack_magnetic_sequence(vec![
        video_clip("m0", dur_sec(5), sec(0), 1.0).expect("m0"),
        TrackItem::Clip(image_clip("m1", 0, 4, None).expect("m1")),
    ])
    .expect("pack");
    let snap = snap.replace_track_items(&main_id, items).expect("init");
    let pre_ov = Arc::clone(snap.track(&ov_id).expect("ov"));
    let pre_aud = Arc::clone(snap.track(&aud_id).expect("aud"));
    let pre_cap = Arc::clone(snap.track(&cap_id).expect("cap"));

    let (after, _) = apply_ripple_edit(
        &snap,
        &RippleEdit::DeleteItem {
            track_id: main_id,
            item_id: cid("m0"),
        },
    )
    .expect("del");
    assert!(Arc::ptr_eq(&pre_ov, after.track(&ov_id).expect("ov")));
    assert!(Arc::ptr_eq(&pre_aud, after.track(&aud_id).expect("aud")));
    assert!(Arc::ptr_eq(&pre_cap, after.track(&cap_id).expect("cap")));
}

#[test]
fn ripple_rejects_non_magnetic_locked_source_in_and_split_bounds() {
    let (snap, main_id, ov_id, _, _) = multi_track_snapshot().expect("base");
    let items = pack_magnetic_sequence(vec![
        video_clip("m0", dur_sec(5), sec(0), 1.0).expect("m0"),
        TrackItem::Clip(image_clip("m1", 0, 4, None).expect("m1")),
    ])
    .expect("pack");
    let snap = snap.replace_track_items(&main_id, items).expect("init");

    let non_mag = plan_ripple_edit(
        &snap,
        &RippleEdit::DeleteItem {
            track_id: ov_id,
            item_id: cid("ov1"),
        },
    );
    assert_eq!(
        non_mag,
        Err(RippleError::NotMagneticTrack {
            track_kind: TrackKind::Overlay
        })
    );
    let locked = snap
        .set_track_state(&main_id, None, Some(true), None)
        .expect("lock");
    let on_locked = plan_ripple_edit(
        &locked,
        &RippleEdit::DeleteItem {
            track_id: main_id.clone(),
            item_id: cid("m0"),
        },
    );
    assert_eq!(on_locked, Err(RippleError::Store(StoreError::TrackLocked)));
    let bad_src = plan_ripple_edit(
        &snap,
        &RippleEdit::TrimOrExtendItem {
            track_id: main_id.clone(),
            item_id: cid("m1"),
            new_duration_flicks: dur_sec(3),
            new_source_in_flicks: Some(sec(1)),
        },
    );
    assert_eq!(bad_src, Err(RippleError::SourceInNotApplicable));
    let bad_split = plan_ripple_edit(
        &snap,
        &RippleEdit::SplitItem {
            track_id: main_id,
            item_id: cid("m0"),
            split_at_flicks: sec(5),
            right_item_id: cid("m0_r"),
        },
    );
    assert_eq!(bad_split, Err(RippleError::SplitPointOutOfBounds));
}

#[test]
fn ripple_anchor_plan_seam_and_t003_undo_blake3_parity() {
    let (snap, main_id, ov_id, _, _) = multi_track_snapshot().expect("base");
    let items = pack_magnetic_sequence(vec![
        video_clip("m0", dur_sec(5), sec(0), 1.0).expect("m0"),
        TrackItem::Clip(image_clip("m1", 0, 4, None).expect("m1")),
    ])
    .expect("pack");
    let snap = snap.replace_track_items(&main_id, items).expect("init");

    let anc = image_clip("ov_anc", 1, 2, Some(ContentAnchor::new(cid("m0"), sec(1)))).expect("anc");
    let snap_anc = snap.insert_clip(&ov_id, anc).expect("ins anc");
    let del_m0 = RippleEdit::DeleteItem {
        track_id: main_id.clone(),
        item_id: cid("m0"),
    };
    let plan = plan_ripple_edit(&snap_anc, &del_m0).expect("plan ok for T-006");
    assert_eq!(plan.deleted_clip_ids(), &[cid("m0")]);
    assert_eq!(
        apply_ripple_edit(&snap_anc, &del_m0),
        Err(RippleError::Store(StoreError::DanglingAnchorTarget))
    );

    let root_hash = compute_doc_hash(&snap).expect("root");
    let mut history = TimelineHistory::try_new(snap).expect("hist");
    let gap =
        TrackItem::Gap(Gap::try_new(cid("g_h"), NonNegativeFlicks::ZERO, dur_sec(2)).expect("g"));
    let op = compile_ripple_op(
        history.committed_snapshot(),
        &RippleEdit::InsertAt {
            track_id: main_id,
            index: 1,
            item: gap,
        },
    )
    .expect("compile")
    .expect("some");
    let tx = Transaction::try_new(
        TransactionId::try_new("tx_rip_1").expect("tx"),
        history.committed_snapshot().snapshot_rev(),
        vec![op],
        TransactionProvenance::try_new(TransactionActor::Human, "insert gap", None, None)
            .expect("p"),
    )
    .expect("tx");
    let tip_hash = history.commit_transaction(tx).expect("commit").doc_hash();
    assert_ne!(tip_hash, root_hash);
    assert_eq!(history.undo().expect("undo").doc_hash(), root_hash);
    assert_eq!(history.redo().expect("redo").doc_hash(), tip_hash);
}

#[test]
fn ripple_rejects_lift_on_gap_dup_gap_id_and_invalid_pack_items() {
    let (snap, main_id, _, _, _) = multi_track_snapshot().expect("base");
    let items = pack_magnetic_sequence(vec![
        video_clip("m0", dur_sec(3), sec(0), 1.0).expect("m0"),
        TrackItem::Gap(Gap::try_new(cid("g0"), NonNegativeFlicks::ZERO, dur_sec(2)).expect("g0")),
    ])
    .expect("pack");
    let snap = snap.replace_track_items(&main_id, items).expect("init");
    assert_eq!(
        plan_ripple_edit(
            &snap,
            &RippleEdit::ReplaceClipWithGap {
                track_id: main_id.clone(),
                clip_id: cid("g0"),
                gap_id: cid("g1"),
            },
        ),
        Err(RippleError::Store(StoreError::ExpectedClipFoundGap))
    );
    assert_eq!(
        plan_ripple_edit(
            &snap,
            &RippleEdit::ReplaceClipWithGap {
                track_id: main_id,
                clip_id: cid("m0"),
                gap_id: cid("g0"),
            },
        ),
        Err(RippleError::Store(StoreError::DuplicateItemId))
    );
    let anchored = TrackItem::Clip(
        image_clip("a0", 0, 2, Some(ContentAnchor::new(cid("m0"), sec(0)))).expect("a0"),
    );
    assert_eq!(
        pack_magnetic_sequence(vec![anchored]),
        Err(RippleError::Store(StoreError::AnchorNotAllowedOnMainTrack))
    );
}
