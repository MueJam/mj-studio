use std::num::NonZeroU32;

use muejam_kernel::index::{FramePlanBuffer, TimelineIntervalIndex, resolve_item};
use muejam_kernel::model::{
    AssetSha256, Clip, ClipId, ColorSpaceId, Gap, ImagePayload, MediaPayload, SpatialTransform,
    TimelineConfig, TrackId, TrackItem, TrackKind,
};
use muejam_kernel::store::TimelineSnapshot;
use muejam_kernel::{
    DurationFlicks, FLICKS_PER_SECOND, NonNegativeFlicks, RationalRate, StoreError,
};
use proptest::prelude::*;

const VALID_SHA: &str = "3333333333333333333333333333333333333333333333333333333333333333";

fn nz(v: u32) -> NonZeroU32 {
    NonZeroU32::new(v).unwrap_or(NonZeroU32::MIN)
}

fn sec(s: i64) -> NonNegativeFlicks {
    NonNegativeFlicks::try_new(s * FLICKS_PER_SECOND).unwrap_or(NonNegativeFlicks::ZERO)
}

fn dur(s: i64) -> Result<DurationFlicks, StoreError> {
    DurationFlicks::try_new(s * FLICKS_PER_SECOND).map_err(|_| StoreError::TimeOverflow)
}

fn img_payload() -> Result<MediaPayload, StoreError> {
    Ok(MediaPayload::Image(ImagePayload::new(
        AssetSha256::try_new(VALID_SHA)?,
        nz(1920),
        nz(1080),
        ColorSpaceId::Rec709,
        SpatialTransform::identity(),
    )))
}

fn build_random_snapshot(
    main_specs: &[(u16, bool)],
    ov_specs: &[(u16, u16)],
) -> Result<TimelineSnapshot, StoreError> {
    let cfg = TimelineConfig::new(
        nz(1920),
        nz(1080),
        RationalRate::FPS_30,
        ColorSpaceId::Rec709,
        nz(48_000),
    );
    let main_id = TrackId::try_new("main")?;
    let ov_id = TrackId::try_new("ov")?;
    let payload = img_payload()?;

    let mut main_items = Vec::with_capacity(main_specs.len());
    let mut cursor = 0i64;
    for (idx, &(d, is_gap)) in main_specs.iter().enumerate() {
        let d_s = i64::from(d);
        if is_gap {
            main_items.push(TrackItem::Gap(Gap::try_new(
                ClipId::try_new(&format!("mg-{idx}"))?,
                sec(cursor),
                dur(d_s)?,
            )?));
        } else {
            main_items.push(TrackItem::Clip(Clip::try_new(
                ClipId::try_new(&format!("mc-{idx}"))?,
                sec(cursor),
                dur(d_s)?,
                payload.clone(),
                None,
            )?));
        }
        cursor += d_s;
    }

    let mut ov_items = Vec::with_capacity(ov_specs.len());
    for (idx, &(start, d)) in ov_specs.iter().enumerate() {
        ov_items.push(TrackItem::Clip(Clip::try_new(
            ClipId::try_new(&format!("ov-{idx}"))?,
            sec(i64::from(start)),
            dur(i64::from(d))?,
            payload.clone(),
            None,
        )?));
    }

    TimelineSnapshot::new(cfg)
        .add_track(main_id.clone(), TrackKind::Main, "Main")?
        .add_track(ov_id.clone(), TrackKind::Overlay, "Ov")?
        .replace_track_items(&main_id, main_items)?
        .replace_track_items(&ov_id, ov_items)
}

fn brute_point_ids(snap: &TimelineSnapshot, q: NonNegativeFlicks) -> Vec<String> {
    let mut ids = Vec::new();
    for track in snap.tracks() {
        for item in track.items() {
            if item.start_flicks() <= q && q < item.end_flicks() {
                ids.push(item.item_id().as_str().to_owned());
            }
        }
    }
    ids
}

fn brute_range_ids(
    snap: &TimelineSnapshot,
    start: NonNegativeFlicks,
    end: NonNegativeFlicks,
) -> Vec<String> {
    if start >= end {
        return Vec::new();
    }
    let mut ids = Vec::new();
    for track in snap.tracks() {
        for item in track.items() {
            if item.start_flicks() < end && item.end_flicks() > start {
                ids.push(item.item_id().as_str().to_owned());
            }
        }
    }
    ids
}

proptest! {
    #[test]
    fn index_proptest_point_and_range_match_brute_force_oracle(
        main_specs in prop::collection::vec((1u16..10, any::<bool>()), 0..80),
        ov_specs in prop::collection::vec((0u16..120, 1u16..150), 0..100),
        q_s in 0i64..150,
        r_start_s in 0i64..150,
        r_end_s in 0i64..150,
    ) {
        let snap = build_random_snapshot(&main_specs, &ov_specs).expect("snap");
        let mut index = TimelineIntervalIndex::new();
        let _ = index.sync(&snap);
        let mut buf = FramePlanBuffer::with_capacity(128);

        let q = sec(q_s);
        index.query_frame_plan(q, &mut buf);
        let actual_point: Vec<String> = buf
            .hits()
            .iter()
            .map(|&h| resolve_item(&snap, h).expect("hit").1.item_id().as_str().to_owned())
            .collect();
        prop_assert_eq!(actual_point, brute_point_ids(&snap, q));

        let rs = sec(r_start_s);
        let re = sec(r_end_s);
        index.query_range(rs, re, &mut buf);
        let actual_range: Vec<String> = buf
            .hits()
            .iter()
            .map(|&h| resolve_item(&snap, h).expect("hit").1.item_id().as_str().to_owned())
            .collect();
        prop_assert_eq!(actual_range, brute_range_ids(&snap, rs, re));
    }
}
