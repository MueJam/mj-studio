use std::num::NonZeroU32;

use muejam_kernel::model::{
    AssetSha256, CaptionPayload, Clip, ClipId, ColorSpaceId, FitMode, GainLinear, Gap,
    ImagePayload, MAX_CLIPS_PER_TRACK, MAX_TOTAL_CLIPS, MAX_TRACKS, MediaPayload, SpatialTransform,
    SpatialTransformSpec, SpeedMultiplier, TimelineConfig, TrackId, TrackItem, TrackKind,
};
use muejam_kernel::store::TimelineSnapshot;
use muejam_kernel::{
    DurationFlicks, FLICKS_PER_SECOND, NonNegativeFlicks, RationalRate, StoreError,
};

const VALID_SHA: &str = "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";

fn nz(v: u32) -> NonZeroU32 {
    NonZeroU32::new(v).unwrap_or(NonZeroU32::MIN)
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

fn image_payload() -> Result<MediaPayload, StoreError> {
    Ok(MediaPayload::Image(ImagePayload::new(
        AssetSha256::try_new(VALID_SHA)?,
        nz(1920),
        nz(1080),
        ColorSpaceId::Rec709,
        SpatialTransform::identity(),
    )))
}

fn make_batch_items(prefix: &str, count: usize) -> Result<Vec<TrackItem>, StoreError> {
    let payload = image_payload()?;
    let dur = DurationFlicks::try_new(FLICKS_PER_SECOND).map_err(|_| StoreError::TimeOverflow)?;
    let mut items = Vec::with_capacity(count);
    for idx in 0..count {
        let start = NonNegativeFlicks::try_new((idx as i64) * FLICKS_PER_SECOND)
            .map_err(|_| StoreError::TimeOverflow)?;
        let cid = ClipId::try_new(&format!("{prefix}-{idx}"))?;
        items.push(TrackItem::Clip(Clip::try_new(
            cid,
            start,
            dur,
            payload.clone(),
            None,
        )?));
    }
    Ok(items)
}

#[test]
fn store_enforces_max_tracks_duplicate_main_and_track_lock() {
    let mut snap = TimelineSnapshot::new(test_config());
    let main_id = TrackId::try_new("t-0").expect("t-0");
    snap = snap
        .add_track(main_id.clone(), TrackKind::Main, "Main")
        .expect("main");

    // Second Main track rejected.
    assert_eq!(
        snap.add_track(
            TrackId::try_new("main-2").expect("m2"),
            TrackKind::Main,
            "Main2"
        )
        .unwrap_err(),
        StoreError::DuplicateMainTrack
    );

    // Fill up to MAX_TRACKS = 64.
    for i in 1..MAX_TRACKS {
        let tid = TrackId::try_new(&format!("t-{i}")).expect("tid");
        snap = snap
            .add_track(tid, TrackKind::Overlay, "Ov")
            .expect("within max");
    }
    assert_eq!(snap.track_count(), MAX_TRACKS);
    assert_eq!(
        snap.add_track(
            TrackId::try_new("t-overflow").expect("ovf"),
            TrackKind::Overlay,
            "Ov"
        )
        .unwrap_err(),
        StoreError::MaxTracksExceeded { max: MAX_TRACKS }
    );

    // Lock blocks edits and remove_track; unlocking restores edits.
    let locked = snap
        .set_track_state(&main_id, Some(true), Some(true), None)
        .expect("lock");
    let clip = Clip::try_new(
        ClipId::try_new("c1").expect("c1"),
        NonNegativeFlicks::ZERO,
        DurationFlicks::try_new(1).expect("1"),
        image_payload().expect("img"),
        None,
    )
    .expect("clip");
    assert_eq!(
        locked.insert_clip(&main_id, clip.clone()).unwrap_err(),
        StoreError::TrackLocked
    );
    assert_eq!(
        locked.remove_track(&main_id).unwrap_err(),
        StoreError::TrackLocked
    );
    assert_eq!(
        locked
            .replace_tracks_batch(vec![(main_id.clone(), vec![])])
            .unwrap_err(),
        StoreError::TrackLocked
    );

    let unlocked = locked
        .set_track_state(&main_id, None, Some(false), None)
        .expect("unlock");
    assert!(unlocked.insert_clip(&main_id, clip).is_ok());
}

#[test]
fn store_enforces_max_clips_per_track_and_total_clips_in_linear_time() {
    let mut snap = TimelineSnapshot::new(test_config());
    let mut track_ids = Vec::with_capacity(6);
    for idx in 0..6 {
        let tid = TrackId::try_new(&format!("ov-{idx}")).expect("tid");
        snap = snap
            .add_track(tid.clone(), TrackKind::Overlay, "Overlay")
            .expect("add");
        track_ids.push(tid);
    }

    // 10,000 items on a single track succeeds; 10,001 fails.
    let ok_10k = make_batch_items("a", MAX_CLIPS_PER_TRACK).expect("10k");
    let s1 = snap
        .replace_track_items(&track_ids[0], ok_10k)
        .expect("10k fits");
    assert_eq!(s1.total_item_count(), MAX_CLIPS_PER_TRACK);

    let bad_10k1 = make_batch_items("b", MAX_CLIPS_PER_TRACK + 1).expect("10k+1");
    assert_eq!(
        snap.replace_track_items(&track_ids[0], bad_10k1)
            .unwrap_err(),
        StoreError::MaxClipsPerTrackExceeded {
            max: MAX_CLIPS_PER_TRACK
        }
    );

    // 50,000 items across 5 tracks succeeds via one O(N) batch; +1 on 6th track fails.
    let mut batch = Vec::with_capacity(5);
    for (idx, tid) in track_ids.iter().take(5).enumerate() {
        batch.push((
            tid.clone(),
            make_batch_items(&format!("k{idx}"), MAX_CLIPS_PER_TRACK).expect("10k"),
        ));
    }
    let full = snap.replace_tracks_batch(batch).expect("50k fits");
    assert_eq!(full.total_item_count(), MAX_TOTAL_CLIPS);

    let extra = Clip::try_new(
        ClipId::try_new("overflow-item").expect("id"),
        NonNegativeFlicks::ZERO,
        DurationFlicks::try_new(1).expect("1"),
        image_payload().expect("img"),
        None,
    )
    .expect("clip");
    assert_eq!(
        full.insert_clip(&track_ids[5], extra).unwrap_err(),
        StoreError::MaxTotalClipsExceeded {
            max: MAX_TOTAL_CLIPS
        }
    );
}

#[test]
fn store_validates_floats_and_canonical_zero() {
    let tf = SpatialTransform::try_new(SpatialTransformSpec {
        position_x_norm: -0.0,
        position_y_norm: 1.5,
        anchor_x_norm: -0.0,
        anchor_y_norm: 1.0,
        scale_x: -0.0,
        scale_y: -1.0,
        rotation_rad: -0.0,
        fit_mode: FitMode::Cover,
        opacity_norm: -0.0,
    })
    .expect("valid transform");
    assert!(!tf.position_x_norm().is_sign_negative());
    assert!(!tf.anchor_x_norm().is_sign_negative());
    assert!(!tf.scale_x().is_sign_negative());
    assert!(!tf.rotation_rad().is_sign_negative());
    assert!(!tf.opacity_norm().is_sign_negative());

    assert!(
        SpatialTransform::try_new(SpatialTransformSpec {
            opacity_norm: 1.01,
            ..SpatialTransformSpec::identity()
        })
        .is_err()
    );
    assert!(
        SpatialTransform::try_new(SpatialTransformSpec {
            anchor_x_norm: -0.01,
            ..SpatialTransformSpec::identity()
        })
        .is_err()
    );
    assert!(
        SpatialTransform::try_new(SpatialTransformSpec {
            rotation_rad: f64::NAN,
            ..SpatialTransformSpec::identity()
        })
        .is_err()
    );
    assert!(SpeedMultiplier::try_new(0.0).is_err());
    assert!(SpeedMultiplier::try_new(65.0).is_err());
    assert!(GainLinear::try_new(-0.1).is_err());
    assert!(
        !GainLinear::try_new(-0.0)
            .expect("-0")
            .as_f64()
            .is_sign_negative()
    );
    assert!(CaptionPayload::try_new("Hi", "Inter", 0.0, tf).is_err());
    assert!(CaptionPayload::try_new("Hi", "Inter", f32::INFINITY, tf).is_err());
}

#[test]
fn store_validates_ids_sha256_and_time_overflow() {
    assert!(TrackId::try_new("   ").is_err());
    assert!(ClipId::try_new("bad\nid").is_err());
    assert!(AssetSha256::try_new("ABCDEF").is_err());
    assert!(AssetSha256::try_new(&VALID_SHA.to_uppercase()).is_err());

    let near_max = NonNegativeFlicks::try_new(i64::MAX - 5).expect("near max");
    let big_dur = DurationFlicks::try_new(10).expect("10");
    assert_eq!(
        Gap::try_new(ClipId::try_new("g").expect("g"), near_max, big_dur).unwrap_err(),
        StoreError::TimeOverflow
    );
    assert_eq!(
        Clip::try_new(
            ClipId::try_new("c").expect("c"),
            near_max,
            big_dur,
            image_payload().expect("img"),
            None,
        )
        .unwrap_err(),
        StoreError::TimeOverflow
    );
}
