use std::num::NonZeroU32;

use muejam_kernel::history::{
    KernelOp, TimelineHistory, Transaction, TransactionActor, TransactionId, TransactionProvenance,
};
use muejam_kernel::index::{ActiveItemRef, FramePlanBuffer, TimelineIntervalIndex, resolve_item};
use muejam_kernel::model::{
    AssetSha256, Clip, ClipId, ColorSpaceId, Gap, ImagePayload, MAX_CLIPS_PER_TRACK, MediaPayload,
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

fn test_config() -> TimelineConfig {
    TimelineConfig::new(
        nz(1920),
        nz(1080),
        RationalRate::FPS_30,
        ColorSpaceId::Rec709,
        nz(48_000),
    )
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

fn make_clip(id: &str, start_s: i64, dur_s: i64) -> Result<Clip, StoreError> {
    Clip::try_new(
        ClipId::try_new(id)?,
        sec(start_s),
        dur(dur_s)?,
        img_payload()?,
        None,
    )
}

fn hit_id(snap: &TimelineSnapshot, hit: ActiveItemRef) -> Option<&str> {
    resolve_item(snap, hit).map(|(_, item)| item.item_id().as_str())
}

fn build_boundary_fixture() -> Result<TimelineSnapshot, StoreError> {
    let main_id = TrackId::try_new("main")?;
    let ov_id = TrackId::try_new("ov")?;
    TimelineSnapshot::new(test_config())
        .add_track(main_id.clone(), TrackKind::Main, "Main")?
        .add_track(ov_id.clone(), TrackKind::Overlay, "Ov")?
        .insert_clip(&main_id, make_clip("m1", 0, 3)?)?
        .insert_gap(
            &main_id,
            Gap::try_new(ClipId::try_new("g1")?, sec(3), dur(2)?)?,
        )?
        .insert_clip(&ov_id, make_clip("o1", 2, 4)?)?
        .set_track_state(&ov_id, Some(true), None, None)
}

#[test]
fn index_half_open_boundaries_gap_muted_and_resolve_item() {
    let snap = build_boundary_fixture().expect("fixture");
    let mut index = TimelineIntervalIndex::new();
    assert_eq!(index.sync(&snap).rebuilt_tracks(), 2);

    let mut out = [ActiveItemRef::EMPTY; 8];
    let r0 = index.query_frame_plan_into_slice(sec(0), &mut out);
    assert_eq!(
        (r0.written(), r0.total_matches(), r0.truncated()),
        (1, 1, false)
    );
    assert_eq!(hit_id(&snap, out[0]), Some("m1"));
    assert!(!out[0].is_gap() && !out[0].track_muted());

    // At t = 3s: m1 ended (half-open [0, 3) excludes 3), g1 [3, 5) + muted o1 [2, 6) hit.
    let r3 = index.query_frame_plan_into_slice(sec(3), &mut out);
    assert_eq!(r3.written(), 2);
    assert!(out[0].is_gap() && out[1].track_muted());
    assert_eq!(hit_id(&snap, out[0]), Some("g1"));
    assert_eq!(hit_id(&snap, out[1]), Some("o1"));

    // At t = 6s (exact end of o1) and t = end - 1 flick: exact half-open boundary.
    let just_before_end = NonNegativeFlicks::try_new(6 * FLICKS_PER_SECOND - 1).expect("t");
    assert_eq!(
        index
            .query_frame_plan_into_slice(just_before_end, &mut out)
            .written(),
        1
    );
    assert_eq!(
        index
            .query_frame_plan_into_slice(sec(6), &mut out)
            .written(),
        0
    );
}

#[test]
fn index_rebuilds_only_dirty_tracks_and_zero_on_mute_clean_or_undo() {
    let mut snap = TimelineSnapshot::new(test_config());
    let mut tids = Vec::new();
    for i in 0..6 {
        let tid = TrackId::try_new(&format!("ov-{i}")).expect("tid");
        snap = snap
            .add_track(tid.clone(), TrackKind::Overlay, "Ov")
            .expect("add")
            .insert_clip(&tid, make_clip(&format!("c-{i}"), 0, 5).expect("c"))
            .expect("ins");
        tids.push(tid);
    }

    let mut index = TimelineIntervalIndex::new();
    assert_eq!(index.sync(&snap).rebuilt_tracks(), 6);
    // Clean re-sync short-circuits via outer Arc::ptr_eq -> 0 rebuilds.
    let s_clean = index.sync(&snap);
    assert_eq!((s_clean.rebuilt_tracks(), s_clean.reused_tracks()), (0, 6));

    // Toggling mute/lock shares items_arc -> 0 rebuilds!
    let muted = snap
        .set_track_state(&tids[2], Some(true), Some(true), None)
        .expect("mute");
    let s_mute = index.sync(&muted);
    assert_eq!((s_mute.rebuilt_tracks(), s_mute.reused_tracks()), (0, 6));

    // Mutating 1 of 6 tracks rebuilds strictly 1 track (reuses 5).
    let mut history = TimelineHistory::try_new(snap).expect("history");
    let tx = Transaction::try_new(
        TransactionId::try_new("tx-1").expect("tx"),
        history.committed_snapshot().snapshot_rev(),
        vec![KernelOp::InsertClip {
            track_id: tids[1].clone(),
            clip: make_clip("c-extra", 2, 4).expect("extra"),
        }],
        TransactionProvenance::try_new(TransactionActor::Human, "add", None, None).expect("p"),
    )
    .expect("tx");
    let _ = history.commit_transaction(tx).expect("commit");
    let s_edit = index.sync(history.committed_snapshot());
    assert_eq!((s_edit.rebuilt_tracks(), s_edit.reused_tracks()), (1, 5));

    // Undo restores prior Arc<Track> pointers -> only the 1 reverted track rebuilds.
    let _ = history.undo().expect("undo");
    let s_undo = index.sync(history.committed_snapshot());
    assert_eq!((s_undo.rebuilt_tracks(), s_undo.reused_tracks()), (1, 5));
}

fn build_adversarial_10k(
    ov_id: &TrackId,
) -> Result<(TimelineSnapshot, TimelineSnapshot), StoreError> {
    let base =
        TimelineSnapshot::new(test_config()).add_track(ov_id.clone(), TrackKind::Overlay, "Ov")?;
    let payload = img_payload()?;
    let d1 = dur(1)?;
    let mut items = Vec::with_capacity(MAX_CLIPS_PER_TRACK);
    items.push(TrackItem::Clip(Clip::try_new(
        ClipId::try_new("bg-long")?,
        sec(0),
        dur(10_000)?,
        payload.clone(),
        None,
    )?));
    for i in 1..MAX_CLIPS_PER_TRACK {
        items.push(TrackItem::Clip(Clip::try_new(
            ClipId::try_new(&format!("s-{i}"))?,
            sec(i as i64),
            d1,
            payload.clone(),
            None,
        )?));
    }
    let snap_10k = base.replace_track_items(ov_id, items)?;
    Ok((base, snap_10k))
}

#[test]
fn index_adversarial_long_background_clip_shrink_rebuild_and_truncation() {
    let ov_id = TrackId::try_new("ov").expect("ov");
    let (base, snap_10k) = build_adversarial_10k(&ov_id).expect("10k");
    let mut index = TimelineIntervalIndex::new();
    let _ = index.sync(&snap_10k);

    let mut small_out = [ActiveItemRef::EMPTY; 1];
    let q =
        NonNegativeFlicks::try_new(5_000 * FLICKS_PER_SECOND + FLICKS_PER_SECOND / 2).expect("q");
    let trunc = index.query_frame_plan_into_slice(q, &mut small_out);
    assert_eq!(
        (trunc.written(), trunc.total_matches(), trunc.truncated()),
        (1, 2, true)
    );

    let mut buf = FramePlanBuffer::with_capacity(16);
    let cap_before = buf.capacity();
    index.query_frame_plan(q, &mut buf);
    assert_eq!(buf.capacity(), cap_before);
    assert_eq!(buf.hits().len(), 2);
    assert_eq!(hit_id(&snap_10k, buf.hits()[0]), Some("bg-long"));
    assert_eq!(hit_id(&snap_10k, buf.hits()[1]), Some("s-5000"));

    // Shrink track from 10,000 -> 10 clips: stale padded tree leaves must be cleared cleanly.
    let small_items: Vec<TrackItem> = (0..10)
        .map(|i| TrackItem::Clip(make_clip(&format!("tiny-{i}"), i, 1).expect("c")))
        .collect();
    let snap_10 = base.replace_track_items(&ov_id, small_items).expect("10");
    let _ = index.sync(&snap_10);
    index.query_frame_plan(q, &mut buf);
    assert!(buf.hits().is_empty());
}

#[test]
fn index_range_queries_empty_tracks_and_inverted_ranges() {
    let main_id = TrackId::try_new("main").expect("main");
    let empty_id = TrackId::try_new("empty").expect("empty");
    let snap = TimelineSnapshot::new(test_config())
        .add_track(main_id.clone(), TrackKind::Main, "Main")
        .expect("main")
        .add_track(empty_id, TrackKind::Audio, "Empty")
        .expect("empty")
        .insert_clip(&main_id, make_clip("m0", 0, 2).expect("m0"))
        .expect("m0")
        .insert_clip(&main_id, make_clip("m1", 2, 3).expect("m1"))
        .expect("m1")
        .insert_clip(&main_id, make_clip("m2", 5, 4).expect("m2"))
        .expect("m2");

    let mut index = TimelineIntervalIndex::new();
    let _ = index.sync(&snap);

    let mut buf = FramePlanBuffer::with_capacity(16);
    // Inverted / empty ranges return 0 hits cleanly.
    index.query_range(sec(5), sec(5), &mut buf);
    assert!(buf.hits().is_empty());
    index.query_range(sec(6), sec(2), &mut buf);
    assert!(buf.hits().is_empty());

    // Range [2, 6) overlaps m1 [2, 5) and m2 [5, 9), excluding m0 [0, 2).
    index.query_range(sec(2), sec(6), &mut buf);
    assert_eq!(buf.hits().len(), 2);
    assert_eq!(
        resolve_item(&snap, buf.hits()[0])
            .expect("m1")
            .1
            .item_id()
            .as_str(),
        "m1"
    );
    assert_eq!(
        resolve_item(&snap, buf.hits()[1])
            .expect("m2")
            .1
            .item_id()
            .as_str(),
        "m2"
    );
}
