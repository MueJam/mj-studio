use std::hint::black_box;
use std::num::NonZeroU32;

use criterion::{Criterion, criterion_group, criterion_main};
use muejam_kernel::index::{ActiveItemRef, TimelineIntervalIndex};
use muejam_kernel::model::{
    AssetSha256, Clip, ClipId, ColorSpaceId, ImagePayload, MAX_CLIPS_PER_TRACK, MediaPayload,
    SpatialTransform, TimelineConfig, TrackId, TrackItem, TrackKind,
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

fn img_payload() -> Result<MediaPayload, StoreError> {
    Ok(MediaPayload::Image(ImagePayload::new(
        AssetSha256::try_new(VALID_SHA)?,
        nz(1920),
        nz(1080),
        ColorSpaceId::Rec709,
        SpatialTransform::identity(),
    )))
}

struct BenchFixtures {
    snap_a: TimelineSnapshot,
    snap_b: TimelineSnapshot,
    snap_adversarial: TimelineSnapshot,
    snap_adversarial_alt: TimelineSnapshot,
}

fn build_adversarial_snapshot(
    cfg: TimelineConfig,
    payload: &MediaPayload,
    d1: DurationFlicks,
) -> Result<TimelineSnapshot, StoreError> {
    let adv_id = TrackId::try_new("adv")?;
    let mut adv_items = Vec::with_capacity(MAX_CLIPS_PER_TRACK);
    adv_items.push(TrackItem::Clip(Clip::try_new(
        ClipId::try_new("bg-0")?,
        sec(0),
        dur(10_000)?,
        payload.clone(),
        None,
    )?));
    for i in 1..MAX_CLIPS_PER_TRACK {
        adv_items.push(TrackItem::Clip(Clip::try_new(
            ClipId::try_new(&format!("a-{i}"))?,
            sec(i as i64),
            d1,
            payload.clone(),
            None,
        )?));
    }
    TimelineSnapshot::new(cfg)
        .add_track(adv_id.clone(), TrackKind::Overlay, "Adv")?
        .replace_track_items(&adv_id, adv_items)
}

fn replace_tail_clip(
    snap: &TimelineSnapshot,
    track_id: &TrackId,
    new_id: &str,
    payload: MediaPayload,
    d1: DurationFlicks,
) -> Result<TimelineSnapshot, StoreError> {
    let mut items = snap
        .track(track_id)
        .ok_or(StoreError::TrackNotFound)?
        .items()
        .to_vec();
    if let Some(last) = items.last_mut() {
        *last = TrackItem::Clip(Clip::try_new(
            ClipId::try_new(new_id)?,
            sec((MAX_CLIPS_PER_TRACK - 1) as i64),
            d1,
            payload,
            None,
        )?);
    }
    snap.replace_track_items(track_id, items)
}

fn build_fixtures() -> Result<BenchFixtures, StoreError> {
    let cfg = TimelineConfig::new(
        nz(1920),
        nz(1080),
        RationalRate::FPS_30,
        ColorSpaceId::Rec709,
        nz(48_000),
    );
    let payload = img_payload()?;
    let d1 = dur(1)?;
    let main_id = TrackId::try_new("main")?;
    let mut base =
        TimelineSnapshot::new(cfg).add_track(main_id.clone(), TrackKind::Main, "Main")?;
    let mut main_items = Vec::with_capacity(MAX_CLIPS_PER_TRACK);
    for i in 0..MAX_CLIPS_PER_TRACK {
        main_items.push(TrackItem::Clip(Clip::try_new(
            ClipId::try_new(&format!("m-{i}"))?,
            sec(i as i64),
            d1,
            payload.clone(),
            None,
        )?));
    }
    base = base.replace_track_items(&main_id, main_items)?;

    for t in 0..5 {
        let tid = TrackId::try_new(&format!("ov-{t}"))?;
        let mut items = Vec::with_capacity(200);
        for k in 0..200 {
            items.push(TrackItem::Clip(Clip::try_new(
                ClipId::try_new(&format!("o{t}-{k}"))?,
                sec(k * 50),
                dur(10)?,
                payload.clone(),
                None,
            )?));
        }
        base = base
            .add_track(tid.clone(), TrackKind::Overlay, "Ov")?
            .replace_track_items(&tid, items)?;
    }

    let snap_b = replace_tail_clip(&base, &main_id, "m-tail-alt", payload.clone(), d1)?;
    let snap_adversarial = build_adversarial_snapshot(cfg, &payload, d1)?;
    let adv_id = TrackId::try_new("adv")?;
    let snap_adversarial_alt =
        replace_tail_clip(&snap_adversarial, &adv_id, "a-tail-alt", payload, d1)?;

    Ok(BenchFixtures {
        snap_a: base,
        snap_b,
        snap_adversarial,
        snap_adversarial_alt,
    })
}

fn bench_interval_index(c: &mut Criterion) {
    let Ok(fixtures) = build_fixtures() else {
        return;
    };

    let mut rebuild_idx = TimelineIntervalIndex::new();
    let _ = rebuild_idx.sync(&fixtures.snap_a);
    let mut flip = false;
    c.bench_function("dirty_track_rebuild_10k", |b| {
        b.iter(|| {
            flip = !flip;
            let target = if flip {
                &fixtures.snap_b
            } else {
                &fixtures.snap_a
            };
            black_box(rebuild_idx.sync(black_box(target)))
        });
    });

    let mut adv_rebuild_idx = TimelineIntervalIndex::new();
    let _ = adv_rebuild_idx.sync(&fixtures.snap_adversarial);
    let mut flip_adv = false;
    c.bench_function("dirty_track_rebuild_10k_overlapping", |b| {
        b.iter(|| {
            flip_adv = !flip_adv;
            let target = if flip_adv {
                &fixtures.snap_adversarial_alt
            } else {
                &fixtures.snap_adversarial
            };
            black_box(adv_rebuild_idx.sync(black_box(target)))
        });
    });

    let mut query_idx = TimelineIntervalIndex::new();
    let _ = query_idx.sync(&fixtures.snap_a);
    let mut out = [ActiveItemRef::EMPTY; 32];
    let q_mid = sec(5_005);
    c.bench_function("playhead_query_10k_6tracks_zero_alloc", |b| {
        b.iter(|| {
            black_box(query_idx.query_frame_plan_into_slice(black_box(q_mid), black_box(&mut out)))
        });
    });

    let mut adv_idx = TimelineIntervalIndex::new();
    let _ = adv_idx.sync(&fixtures.snap_adversarial);
    c.bench_function("playhead_query_10k_adversarial_long_bg_zero_alloc", |b| {
        b.iter(|| {
            black_box(adv_idx.query_frame_plan_into_slice(black_box(q_mid), black_box(&mut out)))
        });
    });
}

criterion_group!(benches, bench_interval_index);
criterion_main!(benches);
