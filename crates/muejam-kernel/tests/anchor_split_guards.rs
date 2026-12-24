mod common;

use std::sync::Arc;

use muejam_kernel::anchor::{AnchorError, plan_anchor_reconciliation};
use muejam_kernel::ripple::SplitRecord;
use muejam_kernel::{NonNegativeFlicks, OrphanAnchorPolicy, StoreError, TrackItem};

use common::{
    anchor_of, anchor_to, base_snapshot, cid, dur_flicks, dur_sec, flicks, image_clip, img_item,
    sec, start_of, tid, vid_item, video_clip,
};

#[test]
fn anchor_reconcile_split_handoff_slow_speed_no_teleport() {
    let (base, main_id, ov_id, _) = base_snapshot().expect("base");
    let c1 = video_clip("c1", flicks(0), dur_flicks(20), flicks(0), 0.0625, None).expect("c1");
    let oh = image_clip(
        "o_head",
        flicks(0),
        dur_flicks(2),
        anchor_to("c1", flicks(0)).expect("a0"),
    )
    .expect("oh");
    let os = image_clip(
        "o_stale",
        flicks(0),
        dur_flicks(2),
        anchor_to("c1", flicks(1)).expect("a1"),
    )
    .expect("os");
    let snap = base
        .insert_clip(&main_id, c1)
        .expect("ic1")
        .insert_clip(&ov_id, oh)
        .expect("ioh")
        .insert_clip(&ov_id, os)
        .expect("ios");
    let split: Arc<[TrackItem]> = Arc::from([
        vid_item("c1", flicks(0), dur_flicks(5), flicks(0), 0.0625, None).expect("l"),
        vid_item("c1_r", flicks(5), dur_flicks(15), flicks(0), 0.0625, None).expect("r"),
    ]);
    let sr = SplitRecord {
        original_clip_id: cid("c1").expect("c1"),
        right_clip_id: cid("c1_r").expect("c1_r"),
        split_at_flicks: flicks(5),
        right_source_in_flicks: Some(flicks(0)),
    };
    let next = plan_anchor_reconciliation(
        &snap,
        &[(main_id, split)],
        Some(&sr),
        OrphanAnchorPolicy::CascadeDelete,
    )
    .expect("split")
    .apply(&snap)
    .expect("apply");
    assert_eq!(
        anchor_of(&next, "o_head").expect("a"),
        anchor_to("c1", flicks(0)).expect("e")
    );
    assert_eq!(start_of(&next, "o_head").expect("s"), flicks(0));
    assert_eq!(
        anchor_of(&next, "o_stale").expect("a"),
        anchor_to("c1_r", flicks(1)).expect("e")
    );
}

#[test]
fn anchor_reconcile_split_handoff_non_additive_no_false_orphan() {
    let (base, main_id, ov_id, _) = base_snapshot().expect("base");
    let p = video_clip("p", flicks(0), dur_flicks(2), flicks(0), 0.4, None).expect("p");
    let ov = image_clip(
        "ov",
        flicks(2),
        dur_flicks(1),
        anchor_to("p", flicks(1)).expect("a"),
    )
    .expect("ov");
    let snap = base
        .insert_clip(&main_id, p)
        .expect("ip")
        .insert_clip(&ov_id, ov)
        .expect("iov");
    let split: Arc<[TrackItem]> = Arc::from([
        vid_item("p", flicks(0), dur_flicks(1), flicks(0), 0.4, None).expect("l"),
        vid_item("p_r", flicks(1), dur_flicks(1), flicks(0), 0.4, None).expect("r"),
    ]);
    let sr = SplitRecord {
        original_clip_id: cid("p").expect("p"),
        right_clip_id: cid("p_r").expect("p_r"),
        split_at_flicks: flicks(1),
        right_source_in_flicks: Some(flicks(0)),
    };
    for policy in [
        OrphanAnchorPolicy::Detach,
        OrphanAnchorPolicy::CascadeDelete,
    ] {
        let res = plan_anchor_reconciliation(
            &snap,
            &[(main_id.clone(), Arc::clone(&split))],
            Some(&sr),
            policy,
        )
        .expect("plan")
        .apply(&snap)
        .expect("apply");
        assert_eq!(
            anchor_of(&res, "ov").expect("a"),
            anchor_to("p_r", flicks(0)).expect("e")
        );
    }
}

#[test]
fn anchor_reconcile_primary_batch_and_main_anchor_guards() {
    let (base, main_id, ov_id, _) = base_snapshot().expect("base");
    let c1 = video_clip("c1", sec(0), dur_sec(4), sec(0), 1.0, None).expect("c1");
    let snap = base.insert_clip(&main_id, c1).expect("ic1");
    let empty: Arc<[TrackItem]> = Arc::from([]);

    let dup_tid = [
        (main_id.clone(), Arc::clone(&empty)),
        (main_id.clone(), Arc::clone(&empty)),
    ];
    assert_eq!(
        plan_anchor_reconciliation(&snap, &dup_tid, None, OrphanAnchorPolicy::Detach),
        Err(AnchorError::Store(StoreError::DuplicateBatchTrackId))
    );
    let missing_tid = [(tid("nope").expect("n"), Arc::clone(&empty))];
    assert_eq!(
        plan_anchor_reconciliation(&snap, &missing_tid, None, OrphanAnchorPolicy::Detach),
        Err(AnchorError::Store(StoreError::TrackNotFound))
    );
    let locked = snap
        .set_track_state(&main_id, None, Some(true), None)
        .expect("lock");
    assert_eq!(
        plan_anchor_reconciliation(
            &locked,
            &[(main_id.clone(), empty)],
            None,
            OrphanAnchorPolicy::Detach
        ),
        Err(AnchorError::Store(StoreError::TrackLocked))
    );
    let dup_ov: Arc<[TrackItem]> =
        Arc::from([img_item("c1", sec(0), dur_sec(1), None).expect("d")]);
    assert_eq!(
        plan_anchor_reconciliation(&snap, &[(ov_id, dup_ov)], None, OrphanAnchorPolicy::Detach),
        Err(AnchorError::Store(StoreError::DuplicateItemId))
    );
    let bad = vid_item(
        "c1",
        sec(0),
        dur_sec(4),
        sec(0),
        1.0,
        anchor_to("missing", sec(0)).expect("a"),
    )
    .expect("b");
    assert_eq!(
        plan_anchor_reconciliation(
            &snap,
            &[(main_id, Arc::from([bad]))],
            None,
            OrphanAnchorPolicy::Detach
        ),
        Err(AnchorError::Store(StoreError::AnchorNotAllowedOnMainTrack))
    );
}

#[test]
fn anchor_reconcile_child_end_time_overflow_guard() {
    let (base, main_id, ov_id, _) = base_snapshot().expect("base");
    let c1 = video_clip("c1", sec(0), dur_sec(4), sec(0), 1.0, None).expect("c1");
    let o1 = image_clip(
        "o1",
        sec(1),
        dur_sec(10),
        anchor_to("c1", sec(1)).expect("a"),
    )
    .expect("o1");
    let snap = base
        .insert_clip(&main_id, c1)
        .expect("ic1")
        .insert_clip(&ov_id, o1)
        .expect("io1");

    let pre_dur = dur_flicks(i64::MAX - 4 * 705_600_000 - 5);
    let pre = vid_item(
        "pre",
        NonNegativeFlicks::ZERO,
        pre_dur,
        NonNegativeFlicks::ZERO,
        1.0,
        None,
    )
    .expect("p");
    let shifted = vid_item("c1", pre.end_flicks(), dur_sec(4), sec(0), 1.0, None).expect("s");
    let res = plan_anchor_reconciliation(
        &snap,
        &[(main_id, Arc::from([pre, shifted]))],
        None,
        OrphanAnchorPolicy::Detach,
    );
    assert_eq!(res, Err(AnchorError::Store(StoreError::TimeOverflow)));
}
