mod common;

use std::sync::Arc;

use muejam_kernel::anchor::{AnchorError, AnchorResolutionAction, plan_anchor_reconciliation};
use muejam_kernel::{
    ContentAnchor, OrphanAnchorPolicy, StoreError, TimelineSnapshot, TrackId, TrackItem, TrackKind,
};

use common::{
    anchor_of, anchor_to, base_config, base_snapshot, caption_clip, cid, dur_sec, image_clip,
    img_item, sec, start_of, tid, vid_item, video_clip,
};

fn build_reverse_chain() -> Result<(TimelineSnapshot, TrackId, TrackId, TrackId), StoreError> {
    let (cap_id, ov_id, main_id) = (tid("t_cap")?, tid("t_ov")?, tid("t_main")?);
    let c1 = video_clip("c1", sec(0), dur_sec(10), sec(0), 1.0, None)?;
    let c2 = video_clip(
        "c2",
        sec(2),
        dur_sec(6),
        sec(0),
        1.0,
        anchor_to("c1", sec(2))?,
    )?;
    let c3 = caption_clip("c3", sec(4), dur_sec(2), anchor_to("c2", sec(2))?)?;
    let snap = TimelineSnapshot::new(base_config())
        .add_track(cap_id.clone(), TrackKind::Caption, "Cap")?
        .add_track(ov_id.clone(), TrackKind::Overlay, "Ov")?
        .add_track(main_id.clone(), TrackKind::Main, "Main")?
        .insert_clip(&main_id, c1)?
        .insert_clip(&ov_id, c2)?
        .insert_clip(&cap_id, c3)?;
    Ok((snap, main_id, ov_id, cap_id))
}

fn build_depth4_reverse() -> Result<(TimelineSnapshot, TrackId, TrackId, TrackId), StoreError> {
    let (t4, t3, t2, t1, tm) = (tid("t4")?, tid("t3")?, tid("t2")?, tid("t1")?, tid("tm")?);
    let m0 = video_clip("m0", sec(0), dur_sec(10), sec(0), 1.0, None)?;
    let d1 = video_clip(
        "d1",
        sec(1),
        dur_sec(8),
        sec(0),
        1.0,
        anchor_to("m0", sec(1))?,
    )?;
    let d2 = video_clip(
        "d2",
        sec(2),
        dur_sec(6),
        sec(0),
        1.0,
        anchor_to("d1", sec(1))?,
    )?;
    let d3 = video_clip(
        "d3",
        sec(3),
        dur_sec(4),
        sec(0),
        1.0,
        anchor_to("d2", sec(1))?,
    )?;
    let d4 = caption_clip("d4", sec(4), dur_sec(2), anchor_to("d3", sec(1))?)?;
    let snap = TimelineSnapshot::new(base_config())
        .add_track(t4.clone(), TrackKind::Caption, "T4")?
        .add_track(t3.clone(), TrackKind::Overlay, "T3")?
        .add_track(t2.clone(), TrackKind::Overlay, "T2")?
        .add_track(t1.clone(), TrackKind::Overlay, "T1")?
        .add_track(tm.clone(), TrackKind::Main, "Main")?
        .insert_clip(&tm, m0)?
        .insert_clip(&t1, d1)?
        .insert_clip(&t2, d2)?
        .insert_clip(&t3, d3)?
        .insert_clip(&t4, d4)?;
    Ok((snap, tm, t1, t4))
}

fn shifted_main(pre_s: i64, c_id: &str, dur_s: i64) -> Result<Arc<[TrackItem]>, StoreError> {
    let pre = vid_item("pre", sec(0), dur_sec(pre_s), sec(0), 1.0, None)?;
    let clip = vid_item(c_id, sec(pre_s), dur_sec(dur_s), sec(0), 1.0, None)?;
    Ok(Arc::from([pre, clip]))
}

#[test]
fn anchor_reconcile_multihop_reverse_order_move_detach_cascade() {
    let (snap, main_id, ov_id, cap_id) = build_reverse_chain().expect("chain");
    let shifted = shifted_main(5, "c1", 10).expect("shift");
    let moved = plan_anchor_reconciliation(
        &snap,
        &[(main_id.clone(), shifted)],
        None,
        OrphanAnchorPolicy::Detach,
    )
    .expect("move")
    .apply(&snap)
    .expect("apply");
    assert_eq!(start_of(&moved, "c2").expect("s2"), sec(7));
    assert_eq!(start_of(&moved, "c3").expect("s3"), sec(9));

    let empty: Arc<[TrackItem]> = Arc::from([]);
    let det = plan_anchor_reconciliation(
        &snap,
        &[(main_id.clone(), Arc::clone(&empty))],
        None,
        OrphanAnchorPolicy::Detach,
    )
    .expect("det")
    .apply(&snap)
    .expect("apply det");
    assert_eq!(anchor_of(&det, "c2").expect("a2"), None);
    assert_eq!(start_of(&det, "c2").expect("s2"), sec(2));
    let expected_a3 = Some(ContentAnchor::new(cid("c2").expect("id"), sec(2)));
    assert_eq!(anchor_of(&det, "c3").expect("a3"), expected_a3);
    assert_eq!(start_of(&det, "c3").expect("s3"), sec(4));

    let p_cas = plan_anchor_reconciliation(
        &snap,
        &[(main_id, empty)],
        None,
        OrphanAnchorPolicy::CascadeDelete,
    )
    .expect("cas");
    assert_eq!(p_cas.actions().len(), 2);
    let cas = p_cas.apply(&snap).expect("apply cas");
    assert!(cas.track(&ov_id).expect("ov").is_empty());
    assert!(cas.track(&cap_id).expect("cap").is_empty());
}

#[test]
fn anchor_reconcile_depth4_reverse_order_convergence() {
    let (snap, tm, t1, t4) = build_depth4_reverse().expect("d4");
    let shifted = shifted_main(3, "m0", 10).expect("shift");
    let moved = plan_anchor_reconciliation(
        &snap,
        &[(tm.clone(), shifted)],
        None,
        OrphanAnchorPolicy::Detach,
    )
    .expect("move4")
    .apply(&snap)
    .expect("apply4");
    assert_eq!(start_of(&moved, "d4").expect("d4"), sec(7));

    let cas = plan_anchor_reconciliation(
        &snap,
        &[(tm, Arc::from([]))],
        None,
        OrphanAnchorPolicy::CascadeDelete,
    )
    .expect("cas4")
    .apply(&snap)
    .expect("apply cas4");
    assert!(cas.track(&t1).expect("t1").is_empty());
    assert!(cas.track(&t4).expect("t4").is_empty());
}

#[test]
fn anchor_reconcile_action_baseline_excludes_primary_edits() {
    let (base, main_id, ov_id, _) = base_snapshot().expect("base");
    let c1 = video_clip("c1", sec(0), dur_sec(10), sec(0), 1.0, None).expect("c1");
    let a1 = anchor_to("c1", sec(2)).expect("a1");
    let o1 = image_clip("o1", sec(2), dur_sec(2), a1.clone()).expect("o1");
    let o2 = image_clip("o2", sec(5), dur_sec(2), None).expect("o2");
    let snap = base
        .insert_clip(&main_id, c1)
        .expect("ic1")
        .insert_clip(&ov_id, o1)
        .expect("io1")
        .insert_clip(&ov_id, o2)
        .expect("io2");

    let only_o2: Arc<[TrackItem]> =
        Arc::from([img_item("o2", sec(5), dur_sec(2), None).expect("o2")]);
    let p1 = plan_anchor_reconciliation(
        &snap,
        &[(ov_id.clone(), only_o2)],
        None,
        OrphanAnchorPolicy::CascadeDelete,
    )
    .expect("p1");
    assert!(p1.actions().is_empty());

    let ov_upd: Arc<[TrackItem]> = Arc::from([
        img_item("o1", sec(2), dur_sec(2), a1).expect("o1"),
        img_item("o2", sec(8), dur_sec(2), None).expect("o2"),
    ]);
    let upd = [
        (main_id, shifted_main(3, "c1", 10).expect("s")),
        (ov_id.clone(), ov_upd),
    ];
    let p2 = plan_anchor_reconciliation(&snap, &upd, None, OrphanAnchorPolicy::Detach).expect("p2");
    assert_eq!(
        p2.actions(),
        &[AnchorResolutionAction::Synced {
            track_id: ov_id,
            clip_id: cid("o1").expect("o1"),
            old_start_flicks: sec(2),
            new_start_flicks: sec(5),
        }]
    );
}

#[test]
fn anchor_reconcile_locked_dependent_track_atomicity() {
    let (base, main_id, ov_id, _) = base_snapshot().expect("base");
    let c1 = video_clip("c1", sec(0), dur_sec(4), sec(0), 1.0, None).expect("c1");
    let c2 = video_clip("c2", sec(4), dur_sec(4), sec(0), 1.0, None).expect("c2");
    let o1 = image_clip(
        "o1",
        sec(1),
        dur_sec(2),
        anchor_to("c1", sec(1)).expect("a"),
    )
    .expect("o1");
    let snap = base
        .insert_clip(&main_id, c1.clone())
        .expect("ic1")
        .insert_clip(&main_id, c2)
        .expect("ic2")
        .insert_clip(&ov_id, o1)
        .expect("io1")
        .set_track_state(&ov_id, None, Some(true), None)
        .expect("lock");
    let ov_before = Arc::clone(snap.track(&ov_id).expect("ov"));

    let only_c2: Arc<[TrackItem]> =
        Arc::from([vid_item("c2", sec(0), dur_sec(4), sec(0), 1.0, None).expect("c2")]);
    for policy in [
        OrphanAnchorPolicy::Detach,
        OrphanAnchorPolicy::CascadeDelete,
    ] {
        let res = plan_anchor_reconciliation(
            &snap,
            &[(main_id.clone(), Arc::clone(&only_c2))],
            None,
            policy,
        );
        assert_eq!(res, Err(AnchorError::Store(StoreError::TrackLocked)));
    }

    let only_c1: Arc<[TrackItem]> = Arc::from([TrackItem::Clip(c1)]);
    let next = plan_anchor_reconciliation(
        &snap,
        &[(main_id, only_c1)],
        None,
        OrphanAnchorPolicy::Detach,
    )
    .expect("ok")
    .apply(&snap)
    .expect("apply");
    assert!(Arc::ptr_eq(&ov_before, next.track(&ov_id).expect("ov2")));
}

#[test]
fn anchor_reconcile_untouched_tracks_preserve_arc_and_canonical_sort() {
    let (base, main_id, ov_id, cap_id) = base_snapshot().expect("base");
    let c1 = video_clip("c1", sec(0), dur_sec(4), sec(0), 1.0, None).expect("c1");
    let oa = image_clip(
        "o_anc",
        sec(1),
        dur_sec(2),
        anchor_to("c1", sec(1)).expect("a"),
    )
    .expect("oa");
    let of = image_clip("o_fix", sec(5), dur_sec(2), None).expect("of");
    let cu = caption_clip("cap_u", sec(3), dur_sec(2), None).expect("cu");
    let snap = base
        .insert_clip(&main_id, c1)
        .expect("ic1")
        .insert_clip(&ov_id, oa)
        .expect("ioa")
        .insert_clip(&ov_id, of)
        .expect("iof")
        .insert_clip(&cap_id, cu)
        .expect("icu");
    let cap_before = Arc::clone(snap.track(&cap_id).expect("cap"));

    let upd = [(main_id, shifted_main(8, "c1", 4).expect("s"))];
    let next = plan_anchor_reconciliation(&snap, &upd, None, OrphanAnchorPolicy::Detach)
        .expect("plan")
        .apply(&snap)
        .expect("apply");
    let ov_items = next.track(&ov_id).expect("ov").items();
    assert_eq!(ov_items[0].item_id(), &cid("o_fix").expect("of"));
    assert_eq!(ov_items[1].item_id(), &cid("o_anc").expect("oa"));
    assert_eq!(ov_items[1].start_flicks(), sec(9));
    assert!(Arc::ptr_eq(&cap_before, next.track(&cap_id).expect("cap2")));
}
