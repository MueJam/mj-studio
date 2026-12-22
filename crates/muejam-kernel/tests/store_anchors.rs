use std::num::NonZeroU32;
use std::sync::Arc;

use muejam_kernel::model::{
    AssetSha256, Clip, ClipId, ColorSpaceId, ContentAnchor, GainLinear, Gap, MediaPayload,
    SpatialTransform, SpeedMultiplier, TimelineConfig, TrackId, TrackItem, TrackKind, VideoPayload,
    VideoPayloadSpec,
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

fn video_payload() -> Result<MediaPayload, StoreError> {
    Ok(MediaPayload::Video(VideoPayload::new(VideoPayloadSpec {
        asset_sha256: AssetSha256::try_new(VALID_SHA)?,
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

fn anchored_clip(
    id: &str,
    start_s: i64,
    dur_s: i64,
    parent: Option<&str>,
    payload: MediaPayload,
) -> Result<Clip, StoreError> {
    let anchor = match parent {
        Some(p) => Some(ContentAnchor::new(ClipId::try_new(p)?, sec(1))),
        None => None,
    };
    Clip::try_new(
        ClipId::try_new(id)?,
        sec(start_s),
        dur(dur_s)?,
        payload,
        anchor,
    )
}

fn build_four_hop_fixture()
-> Result<(TimelineSnapshot, TrackId, TrackId, TrackId, MediaPayload), StoreError> {
    let main_id = TrackId::try_new("main")?;
    let ov1 = TrackId::try_new("ov1")?;
    let ov2 = TrackId::try_new("ov2")?;
    let v = video_payload()?;

    let mut snap = TimelineSnapshot::new(test_config())
        .add_track(main_id.clone(), TrackKind::Main, "Main")?
        .add_track(ov1.clone(), TrackKind::Overlay, "Ov1")?
        .add_track(ov2.clone(), TrackKind::Overlay, "Ov2")?
        .insert_clip(&main_id, anchored_clip("a", 0, 10, None, v.clone())?)?;

    for (track, id, parent) in [
        (&ov1, "b", "a"),
        (&ov1, "c", "b"),
        (&ov2, "d", "c"),
        (&ov2, "e", "d"),
    ] {
        snap = snap.insert_clip(track, anchored_clip(id, 1, 2, Some(parent), v.clone())?)?;
    }
    Ok((snap, main_id, ov1, ov2, v))
}

#[test]
fn store_cross_track_anchor_depth_and_cycles() {
    let (snap, main_id, ov1, ov2, v) = build_four_hop_fixture().expect("fixture");

    // 5-hop chain f->e rejected.
    assert_eq!(
        snap.insert_clip(
            &ov2,
            anchored_clip("f", 1, 2, Some("e"), v.clone()).expect("f")
        )
        .unwrap_err(),
        StoreError::AnchorCycleOrDepthExceeded { max_depth: 4 }
    );
    // Cross-track cycle: updating 'b' on ov1 to anchor onto 'e' on ov2 rejected.
    assert_eq!(
        snap.update_clip(&ov1, anchored_clip("b", 1, 2, Some("e"), v).expect("b"))
            .unwrap_err(),
        StoreError::AnchorCycleOrDepthExceeded { max_depth: 4 }
    );
    // Deleting or gap-replacing parent clip or removing parent track rejected while 'b' anchors to 'a'.
    let a_id = ClipId::try_new("a").expect("a");
    assert_eq!(
        snap.remove_item(&main_id, &a_id).unwrap_err(),
        StoreError::DanglingAnchorTarget
    );
    assert_eq!(
        snap.replace_item_with_gap(&main_id, &a_id, ClipId::try_new("g-a").expect("g-a"))
            .unwrap_err(),
        StoreError::DanglingAnchorTarget
    );
    assert_eq!(
        snap.remove_track(&main_id).unwrap_err(),
        StoreError::DanglingAnchorTarget
    );
}

#[test]
fn store_atomic_batch_parent_removal_and_detach_preserves_sharing() {
    let (snap, main_id, ov1, ov2, v) = build_four_hop_fixture().expect("fixture");
    let ov2_before = Arc::clone(snap.track(&ov2).expect("ov2"));
    let c_item = snap
        .find_item(&ClipId::try_new("c").expect("c"))
        .expect("c")
        .1
        .clone();
    let batch_snap = snap
        .replace_tracks_batch(vec![
            (main_id.clone(), vec![]),
            (
                ov1.clone(),
                vec![
                    TrackItem::Clip(anchored_clip("b", 1, 2, None, v).expect("b")),
                    c_item,
                ],
            ),
        ])
        .expect("atomic batch");
    assert_eq!(batch_snap.snapshot_rev(), snap.snapshot_rev() + 1);
    assert!(Arc::ptr_eq(
        &ov2_before,
        batch_snap.track(&ov2).expect("ov2")
    ));
    assert!(batch_snap.remove_track(&main_id).is_ok());
}

#[test]
fn store_update_clip_rejects_pushing_untouched_child_past_max_depth() {
    let main_id = TrackId::try_new("main").expect("main");
    let ov1 = TrackId::try_new("ov1").expect("ov1");
    let ov2 = TrackId::try_new("ov2").expect("ov2");
    let v = video_payload().expect("v");

    // Build unanchored 'b' on ov1 with 4-hop chain f->e->d->c->b on ov2 (depth 4, valid).
    let mut snap = TimelineSnapshot::new(test_config())
        .add_track(main_id.clone(), TrackKind::Main, "Main")
        .expect("main")
        .add_track(ov1.clone(), TrackKind::Overlay, "Ov1")
        .expect("ov1")
        .add_track(ov2.clone(), TrackKind::Overlay, "Ov2")
        .expect("ov2")
        .insert_clip(
            &main_id,
            anchored_clip("a", 0, 10, None, v.clone()).expect("a"),
        )
        .expect("a")
        .insert_clip(&ov1, anchored_clip("b", 1, 2, None, v.clone()).expect("b"))
        .expect("b");

    for (id, parent) in [("c", "b"), ("d", "c"), ("e", "d"), ("f", "e")] {
        snap = snap
            .insert_clip(
                &ov2,
                anchored_clip(id, 1, 2, Some(parent), v.clone()).expect("c"),
            )
            .expect("depth <= 4");
    }

    // Anchoring 'b' -> 'a' on ov1 would push untouched 'f' on ov2 to depth 5: must fail.
    assert_eq!(
        snap.update_clip(&ov1, anchored_clip("b", 1, 2, Some("a"), v).expect("b"))
            .unwrap_err(),
        StoreError::AnchorCycleOrDepthExceeded { max_depth: 4 }
    );
}

#[test]
fn store_rejects_self_main_gap_anchors_and_duplicate_batch_tracks() {
    let main_id = TrackId::try_new("main").expect("main");
    let ov_id = TrackId::try_new("ov").expect("ov");
    let v = video_payload().expect("v");

    let snap = TimelineSnapshot::new(test_config())
        .add_track(main_id.clone(), TrackKind::Main, "Main")
        .expect("main")
        .add_track(ov_id.clone(), TrackKind::Overlay, "Ov")
        .expect("ov")
        .insert_gap(
            &main_id,
            Gap::try_new(
                ClipId::try_new("g0").expect("g0"),
                sec(0),
                dur(3).expect("dur"),
            )
            .expect("g0"),
        )
        .expect("g0");

    assert_eq!(
        snap.replace_tracks_batch(vec![])
            .expect("empty batch")
            .snapshot_rev(),
        snap.snapshot_rev()
    );
    assert_eq!(
        snap.replace_tracks_batch(vec![(ov_id.clone(), vec![]), (ov_id.clone(), vec![])])
            .unwrap_err(),
        StoreError::DuplicateBatchTrackId
    );
    assert_eq!(
        snap.insert_clip(
            &ov_id,
            anchored_clip("x", 0, 2, Some("x"), v.clone()).expect("x")
        )
        .unwrap_err(),
        StoreError::SelfAnchor
    );
    assert_eq!(
        snap.insert_clip(
            &ov_id,
            anchored_clip("y", 0, 2, Some("g0"), v.clone()).expect("y")
        )
        .unwrap_err(),
        StoreError::DanglingAnchorTarget
    );
    assert_eq!(
        snap.insert_clip(
            &main_id,
            anchored_clip("m1", 3, 2, Some("g0"), v).expect("m1")
        )
        .unwrap_err(),
        StoreError::AnchorNotAllowedOnMainTrack
    );
}
