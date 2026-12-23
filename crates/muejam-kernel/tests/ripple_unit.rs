use std::num::NonZeroU32;

use muejam_kernel::model::{
    AssetSha256, Clip, ClipId, ColorSpaceId, GainLinear, Gap, MediaPayload, SpatialTransform,
    SpeedMultiplier, TimelineConfig, TrackId, TrackItem, TrackKind, VideoPayload, VideoPayloadSpec,
};
use muejam_kernel::ripple::{RippleEdit, RippleError, apply_ripple_edit, pack_magnetic_sequence};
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
    start_s: i64,
    dur_s: i64,
    src_in_s: i64,
    speed: f64,
) -> Result<TrackItem, StoreError> {
    let payload = MediaPayload::Video(VideoPayload::new(VideoPayloadSpec {
        asset_sha256: AssetSha256::try_new(VALID_SHA)?,
        master_width_px: nz(1920),
        master_height_px: nz(1080),
        color_space: ColorSpaceId::Rec709,
        source_in_flicks: sec(src_in_s),
        speed: SpeedMultiplier::try_new(speed)?,
        transform: SpatialTransform::identity(),
        has_embedded_audio: true,
        gain_linear: GainLinear::UNITY,
        audio_muted: false,
    }));
    Ok(TrackItem::Clip(Clip::try_new(
        ClipId::try_new(id)?,
        sec(start_s),
        dur_sec(dur_s),
        payload,
        None,
    )?))
}

fn gap_item(id: &str, start_s: i64, dur_s: i64) -> Result<TrackItem, StoreError> {
    Ok(TrackItem::Gap(Gap::try_new(
        ClipId::try_new(id)?,
        sec(start_s),
        dur_sec(dur_s),
    )?))
}

fn main_snapshot() -> Result<(TimelineSnapshot, TrackId), StoreError> {
    let cfg = TimelineConfig::new(
        nz(1920),
        nz(1080),
        RationalRate::FPS_30,
        ColorSpaceId::Rec709,
        nz(48_000),
    );
    let main_id = TrackId::try_new("t_main")?;
    let snap = TimelineSnapshot::new(cfg).add_track(main_id.clone(), TrackKind::Main, "Main")?;
    Ok((snap, main_id))
}

fn summary(snap: &TimelineSnapshot, tid: &TrackId) -> Vec<(String, i64, i64)> {
    snap.track(tid)
        .map(|t| {
            t.items()
                .iter()
                .map(|i| {
                    (
                        i.item_id().as_str().to_string(),
                        i.start_flicks().as_i64() / FLICKS_PER_SECOND,
                        i.end_flicks().as_i64() / FLICKS_PER_SECOND,
                    )
                })
                .collect()
        })
        .unwrap_or_default()
}

fn run_del(
    snap: &TimelineSnapshot,
    tid: &TrackId,
    id: &str,
) -> Result<(TimelineSnapshot, i64, usize, usize), RippleError> {
    let (next, plan) = apply_ripple_edit(
        snap,
        &RippleEdit::DeleteItem {
            track_id: tid.clone(),
            item_id: cid(id),
        },
    )?;
    Ok((
        next,
        plan.net_duration_delta_flicks(),
        plan.first_changed_index(),
        plan.deleted_clip_ids().len(),
    ))
}

#[test]
fn ripple_pack_sequence_and_duplicate_id_guard() {
    let packed = pack_magnetic_sequence(vec![
        video_clip("c0", 99, 2, 0, 1.0).expect("c0"),
        gap_item("g0", 50, 3).expect("g0"),
        video_clip("c1", 0, 4, 1, 1.0).expect("c1"),
    ])
    .expect("pack");
    assert_eq!(packed[0].start_flicks(), sec(0));
    assert_eq!(packed[1].start_flicks(), sec(2));
    assert_eq!(packed[2].start_flicks(), sec(5));
    assert_eq!(packed[2].end_flicks(), sec(9));

    let dup = pack_magnetic_sequence(vec![
        video_clip("dup", 0, 2, 0, 1.0).expect("d1"),
        gap_item("dup", 2, 1).expect("d2"),
    ]);
    assert_eq!(dup, Err(RippleError::Store(StoreError::DuplicateItemId)));
}

#[test]
fn ripple_delete_base_cases_and_explicit_gap_preservation() {
    let (snap, main_id) = main_snapshot().expect("main");
    let solo = snap
        .replace_track_items(&main_id, vec![video_clip("solo", 0, 3, 0, 1.0).expect("s")])
        .expect("solo");
    let (empty, delta, first, del_cnt) = run_del(&solo, &main_id, "solo").expect("del solo");
    assert!(empty.track(&main_id).expect("m").is_empty());
    assert_eq!((delta, first, del_cnt), (-3 * FLICKS_PER_SECOND, 0, 1));

    let items = pack_magnetic_sequence(vec![
        gap_item("g1", 0, 2).expect("g1"),
        video_clip("c1", 0, 3, 0, 1.0).expect("c1"),
        gap_item("g2", 0, 4).expect("g2"),
        video_clip("c2", 0, 5, 0, 1.0).expect("c2"),
    ])
    .expect("pack");
    let snap = snap.replace_track_items(&main_id, items).expect("set");
    let (mid, _, first_mid, del_mid) = run_del(&snap, &main_id, "c1").expect("del c1");
    assert_eq!(
        summary(&mid, &main_id),
        vec![
            ("g1".into(), 0, 2),
            ("g2".into(), 2, 6),
            ("c2".into(), 6, 11)
        ]
    );
    assert_eq!((first_mid, del_mid), (1, 1));

    let (after_g1, _, first_g1, del_g1) = run_del(&mid, &main_id, "g1").expect("del g1");
    assert_eq!(
        summary(&after_g1, &main_id),
        vec![("g2".into(), 0, 4), ("c2".into(), 4, 9)]
    );
    assert_eq!((first_g1, del_g1), (0, 0));
}

#[test]
fn ripple_insert_at_positions_and_tail_extend_preserves_source_in() {
    let (snap, main_id) = main_snapshot().expect("main");
    let (snap, _) = apply_ripple_edit(
        &snap,
        &RippleEdit::InsertAt {
            track_id: main_id.clone(),
            index: 0,
            item: video_clip("c0", 100, 4, 2, 1.0).expect("c0"),
        },
    )
    .expect("i0");
    let (snap, _) = apply_ripple_edit(
        &snap,
        &RippleEdit::InsertAt {
            track_id: main_id.clone(),
            index: 1,
            item: video_clip("c1", 0, 6, 5, 1.0).expect("c1"),
        },
    )
    .expect("i1");
    let (snap, _) = apply_ripple_edit(
        &snap,
        &RippleEdit::InsertAt {
            track_id: main_id.clone(),
            index: 1,
            item: gap_item("g_mid", 0, 2).expect("g"),
        },
    )
    .expect("ig");
    assert_eq!(
        summary(&snap, &main_id),
        vec![
            ("c0".into(), 0, 4),
            ("g_mid".into(), 4, 6),
            ("c1".into(), 6, 12)
        ]
    );

    let (snap, pext) = apply_ripple_edit(
        &snap,
        &RippleEdit::TrimOrExtendItem {
            track_id: main_id.clone(),
            item_id: cid("c0"),
            new_duration_flicks: dur_sec(7),
            new_source_in_flicks: None,
        },
    )
    .expect("ext");
    assert_eq!(pext.net_duration_delta_flicks(), 3 * FLICKS_PER_SECOND);
    assert_eq!(
        summary(&snap, &main_id),
        vec![
            ("c0".into(), 0, 7),
            ("g_mid".into(), 7, 9),
            ("c1".into(), 9, 15)
        ]
    );
    let c0_src = snap.track(&main_id).expect("m").items()[0]
        .as_clip()
        .expect("c0")
        .source_in_flicks();
    assert_eq!(c0_src, Some(sec(2)));
}

#[test]
fn ripple_pure_slip_and_gap_resize_contract() {
    let (snap, main_id) = main_snapshot().expect("main");
    let items = pack_magnetic_sequence(vec![
        video_clip("c0", 0, 7, 2, 1.0).expect("c0"),
        gap_item("g_mid", 0, 2).expect("g"),
        video_clip("c1", 0, 6, 5, 1.0).expect("c1"),
    ])
    .expect("pack");
    let snap = snap.replace_track_items(&main_id, items).expect("set");

    let (snap, pslip) = apply_ripple_edit(
        &snap,
        &RippleEdit::TrimOrExtendItem {
            track_id: main_id.clone(),
            item_id: cid("c0"),
            new_duration_flicks: dur_sec(7),
            new_source_in_flicks: Some(sec(4)),
        },
    )
    .expect("slip");
    assert!(pslip.is_changed());
    assert_eq!(
        (
            pslip.first_changed_index(),
            pslip.net_duration_delta_flicks()
        ),
        (0, 0)
    );
    assert_eq!(
        snap.track(&main_id).expect("m").items()[0]
            .as_clip()
            .expect("c0")
            .source_in_flicks(),
        Some(sec(4))
    );

    let (snap, pgap) = apply_ripple_edit(
        &snap,
        &RippleEdit::TrimOrExtendItem {
            track_id: main_id.clone(),
            item_id: cid("g_mid"),
            new_duration_flicks: dur_sec(1),
            new_source_in_flicks: None,
        },
    )
    .expect("resize gap");
    assert_eq!(pgap.net_duration_delta_flicks(), -FLICKS_PER_SECOND);
    assert_eq!(
        summary(&snap, &main_id),
        vec![
            ("c0".into(), 0, 7),
            ("g_mid".into(), 7, 8),
            ("c1".into(), 8, 14)
        ]
    );
}

#[test]
fn ripple_move_both_directions_and_noop_contract() {
    let (snap, main_id) = main_snapshot().expect("main");
    let items = pack_magnetic_sequence(vec![
        video_clip("c0", 0, 7, 4, 1.0).expect("c0"),
        gap_item("g_mid", 0, 1).expect("g"),
        video_clip("c1", 0, 6, 5, 1.0).expect("c1"),
    ])
    .expect("pack");
    let snap = snap.replace_track_items(&main_id, items).expect("set");

    let (snap, pmr) = apply_ripple_edit(
        &snap,
        &RippleEdit::MoveItem {
            track_id: main_id.clone(),
            item_id: cid("c0"),
            target_index: 2,
        },
    )
    .expect("move right");
    assert_eq!(
        (pmr.first_changed_index(), pmr.net_duration_delta_flicks()),
        (0, 0)
    );
    assert_eq!(
        summary(&snap, &main_id),
        vec![
            ("g_mid".into(), 0, 1),
            ("c1".into(), 1, 7),
            ("c0".into(), 7, 14)
        ]
    );

    let (snap, pml) = apply_ripple_edit(
        &snap,
        &RippleEdit::MoveItem {
            track_id: main_id.clone(),
            item_id: cid("c0"),
            target_index: 1,
        },
    )
    .expect("move left");
    assert_eq!(pml.first_changed_index(), 1);
    assert_eq!(
        summary(&snap, &main_id),
        vec![
            ("g_mid".into(), 0, 1),
            ("c0".into(), 1, 8),
            ("c1".into(), 8, 14)
        ]
    );

    let rev = snap.snapshot_rev();
    let (same, pnoop) = apply_ripple_edit(
        &snap,
        &RippleEdit::MoveItem {
            track_id: main_id,
            item_id: cid("c0"),
            target_index: 1,
        },
    )
    .expect("noop");
    assert!(!pnoop.is_changed() && pnoop.first_changed_index() == 3);
    assert!(pnoop.to_kernel_op().is_none() && same.snapshot_rev() == rev);
}
