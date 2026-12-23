mod common;

use muejam_kernel::anchor::{
    apply_anchored_clip_delete, apply_anchored_clip_update, apply_anchored_ripple_edit,
    compile_anchored_clip_delete_op, compile_anchored_clip_update_op, plan_anchored_clip_update,
    reconcile_anchors,
};
use muejam_kernel::hash::compute_doc_hash;
use muejam_kernel::history::{
    TimelineHistory, Transaction, TransactionActor, TransactionId, TransactionProvenance, apply_ops,
};
use muejam_kernel::ripple::RippleEdit;
use muejam_kernel::{KernelOp, OrphanAnchorPolicy, TrackKind};

use common::{
    anchor_of, anchor_to, audio_clip, base_snapshot, caption_clip, cid, dur_sec, image_clip, sec,
    start_of, tid, vid_item, video_clip,
};

fn commit_op(
    history: &mut TimelineHistory,
    id: &str,
    op: KernelOp,
) -> Result<Vec<KernelOp>, muejam_kernel::HistoryError> {
    let prov = TransactionProvenance::try_new(TransactionActor::Human, id, None, None)?;
    let tx = Transaction::try_new(
        TransactionId::try_new(id)?,
        history.committed_snapshot().snapshot_rev(),
        vec![op],
        prov,
    )?;
    let _ = history.commit_transaction(tx)?;
    let inv = history
        .committed_entry()
        .committed_tx()
        .map_or_else(Vec::new, |t| t.inverse_ops().to_vec());
    Ok(inv)
}

#[test]
fn anchor_ripple_move_insert_and_delete_preserve_exact_sync() {
    let (base, main_id, ov_id, _) = base_snapshot().expect("base");
    let c1 = video_clip("c1", sec(0), dur_sec(4), sec(0), 1.0, None).expect("c1");
    let c2 = video_clip("c2", sec(4), dur_sec(6), sec(2), 2.0, None).expect("c2");
    let o2 = image_clip(
        "o2",
        sec(7),
        dur_sec(1),
        anchor_to("c2", sec(8)).expect("a"),
    )
    .expect("o2");
    let snap = base
        .insert_clip(&main_id, c1)
        .expect("ic1")
        .insert_clip(&main_id, c2)
        .expect("ic2")
        .insert_clip(&ov_id, o2)
        .expect("io2");

    let ins = RippleEdit::InsertAt {
        track_id: main_id.clone(),
        index: 0,
        item: vid_item("c0", sec(0), dur_sec(3), sec(0), 1.0, None).expect("c0"),
    };
    let (s1, _) = apply_anchored_ripple_edit(&snap, &ins, OrphanAnchorPolicy::Detach).expect("ins");
    assert_eq!(start_of(&s1, "o2").expect("o2"), sec(10));

    let mv = RippleEdit::MoveItem {
        track_id: main_id.clone(),
        item_id: cid("c2").expect("c2"),
        target_index: 0,
    };
    let (s2, _) = apply_anchored_ripple_edit(&s1, &mv, OrphanAnchorPolicy::Detach).expect("mv");
    assert_eq!(start_of(&s2, "o2").expect("o2"), sec(3));

    let del = RippleEdit::DeleteItem {
        track_id: main_id,
        item_id: cid("c1").expect("c1"),
    };
    let (s3, _) = apply_anchored_ripple_edit(&snap, &del, OrphanAnchorPolicy::Detach).expect("del");
    assert_eq!(start_of(&s3, "o2").expect("o2"), sec(3));
}

#[test]
fn anchor_ripple_head_trim_and_slip_under_speed() {
    let (base, main_id, ov_id, _) = base_snapshot().expect("base");
    let c1 = video_clip("c1", sec(0), dur_sec(10), sec(4), 2.0, None).expect("c1");
    let o1 = image_clip(
        "o1",
        sec(3),
        dur_sec(2),
        anchor_to("c1", sec(10)).expect("a"),
    )
    .expect("o1");
    let snap = base
        .insert_clip(&main_id, c1)
        .expect("ic1")
        .insert_clip(&ov_id, o1)
        .expect("io1");

    let head = RippleEdit::TrimOrExtendItem {
        track_id: main_id.clone(),
        item_id: cid("c1").expect("c1"),
        new_duration_flicks: dur_sec(8),
        new_source_in_flicks: Some(sec(8)),
    };
    let (s1, _) = apply_anchored_ripple_edit(&snap, &head, OrphanAnchorPolicy::Detach).expect("ht");
    assert_eq!(start_of(&s1, "o1").expect("o1"), sec(1));

    let slip = RippleEdit::TrimOrExtendItem {
        track_id: main_id,
        item_id: cid("c1").expect("c1"),
        new_duration_flicks: dur_sec(8),
        new_source_in_flicks: Some(sec(6)),
    };
    let (s2, _) = apply_anchored_ripple_edit(&s1, &slip, OrphanAnchorPolicy::Detach).expect("slip");
    assert_eq!(start_of(&s2, "o1").expect("o1"), sec(2));
}

#[test]
fn anchor_ripple_out_of_range_head_and_tail_trim_orphan_policies() {
    let (base, main_id, ov_id, _) = base_snapshot().expect("base");
    let c1 = video_clip("c1", sec(0), dur_sec(8), sec(6), 2.0, None).expect("c1");
    let o1 = image_clip(
        "o1",
        sec(2),
        dur_sec(2),
        anchor_to("c1", sec(10)).expect("a"),
    )
    .expect("o1");
    let snap = base
        .insert_clip(&main_id, c1)
        .expect("ic1")
        .insert_clip(&ov_id, o1)
        .expect("io1");

    let past_head = RippleEdit::TrimOrExtendItem {
        track_id: main_id.clone(),
        item_id: cid("c1").expect("c1"),
        new_duration_flicks: dur_sec(4),
        new_source_in_flicks: Some(sec(12)),
    };
    let (dh, _) =
        apply_anchored_ripple_edit(&snap, &past_head, OrphanAnchorPolicy::Detach).expect("dh");
    assert_eq!(anchor_of(&dh, "o1").expect("a"), None);
    assert_eq!(start_of(&dh, "o1").expect("s"), sec(2));
    let (ch, _) = apply_anchored_ripple_edit(&snap, &past_head, OrphanAnchorPolicy::CascadeDelete)
        .expect("ch");
    assert!(ch.find_item(&cid("o1").expect("id")).is_none());

    let past_tail = RippleEdit::TrimOrExtendItem {
        track_id: main_id,
        item_id: cid("c1").expect("c1"),
        new_duration_flicks: dur_sec(1),
        new_source_in_flicks: None,
    };
    let (dt, _) =
        apply_anchored_ripple_edit(&snap, &past_tail, OrphanAnchorPolicy::Detach).expect("dt");
    assert_eq!(anchor_of(&dt, "o1").expect("a"), None);
    assert_eq!(start_of(&dt, "o1").expect("s"), sec(2));
    let (ct, _) = apply_anchored_ripple_edit(&snap, &past_tail, OrphanAnchorPolicy::CascadeDelete)
        .expect("ct");
    assert!(ct.find_item(&cid("o1").expect("id")).is_none());
}

#[test]
fn anchor_non_main_parent_compile_update_and_delete_undo() {
    let (base, _, _, cap_id) = base_snapshot().expect("base");
    let aud_id = tid("t_aud").expect("aud");
    let v1 = audio_clip("v1", sec(2), dur_sec(8), sec(0), 1.5, None).expect("v1");
    let cap1 = caption_clip(
        "cap1",
        sec(6),
        dur_sec(2),
        anchor_to("v1", sec(6)).expect("a"),
    )
    .expect("c1");
    let snap = base
        .add_track(aud_id.clone(), TrackKind::Audio, "VO")
        .expect("add")
        .insert_clip(&aud_id, v1)
        .expect("iv1")
        .insert_clip(&cap_id, cap1)
        .expect("icap1");
    let h0 = compute_doc_hash(&snap).expect("h0");

    let mut history = TimelineHistory::try_new(snap.clone()).expect("hist");
    let v1_upd = audio_clip("v1", sec(5), dur_sec(8), sec(0), 2.0, None).expect("v1u");
    let op = compile_anchored_clip_update_op(&snap, &aud_id, v1_upd, OrphanAnchorPolicy::Detach)
        .expect("op")
        .expect("some");
    let inv = commit_op(&mut history, "tx-upd", op).expect("commit");
    assert_eq!(
        start_of(history.committed_snapshot(), "cap1").expect("c"),
        sec(8)
    );
    let (restored, _) = apply_ops(history.committed_snapshot(), &inv).expect("inv");
    assert_eq!(compute_doc_hash(&restored).expect("h"), h0);

    let h1 = history.committed_doc_hash();
    let del_op = compile_anchored_clip_delete_op(
        history.committed_snapshot(),
        &aud_id,
        &cid("v1").expect("v1"),
        OrphanAnchorPolicy::CascadeDelete,
    )
    .expect("del")
    .expect("some");
    let inv_del = commit_op(&mut history, "tx-del", del_op).expect("cdel");
    assert!(
        history
            .committed_snapshot()
            .track(&cap_id)
            .expect("cap")
            .is_empty()
    );
    let (rest1, _) = apply_ops(history.committed_snapshot(), &inv_del).expect("invd");
    assert_eq!(compute_doc_hash(&rest1).expect("hd"), h1);
}

#[test]
fn anchor_main_delete_delegate_and_standalone_reconcile() {
    let (base, main_id, _, cap_id) = base_snapshot().expect("base");
    let aud_id = tid("t_aud").expect("aud");
    let m1 = video_clip("m1", sec(0), dur_sec(4), sec(0), 1.0, None).expect("m1");
    let v1 = audio_clip("v1", sec(2), dur_sec(8), sec(0), 1.5, None).expect("v1");
    let stale = caption_clip(
        "cap1",
        sec(99),
        dur_sec(2),
        anchor_to("v1", sec(6)).expect("a"),
    )
    .expect("s");
    let snap = base
        .add_track(aud_id.clone(), TrackKind::Audio, "VO")
        .expect("add")
        .insert_clip(&main_id, m1)
        .expect("im1")
        .insert_clip(&aud_id, v1)
        .expect("iv1")
        .insert_clip(&cap_id, stale)
        .expect("icap1");

    let (after_m, _) = apply_anchored_clip_delete(
        &snap,
        &main_id,
        &cid("m1").expect("m1"),
        OrphanAnchorPolicy::Detach,
    )
    .expect("del main");
    assert!(after_m.track(&main_id).expect("m").is_empty());

    let (fixed, _) = reconcile_anchors(&snap, OrphanAnchorPolicy::Detach).expect("rec");
    assert_eq!(start_of(&fixed, "cap1").expect("f"), sec(6));
}

#[test]
fn anchor_update_anchored_clip_start_snaps_back_to_eq3() {
    let (base, main_id, ov_id, _) = base_snapshot().expect("base");
    let c1 = video_clip("c1", sec(0), dur_sec(10), sec(0), 1.0, None).expect("c1");
    let o1 = image_clip(
        "o1",
        sec(3),
        dur_sec(2),
        anchor_to("c1", sec(3)).expect("a"),
    )
    .expect("o1");
    let snap = base
        .insert_clip(&main_id, c1)
        .expect("ic1")
        .insert_clip(&ov_id, o1)
        .expect("io1");

    let still_anchored = image_clip(
        "o1",
        sec(9),
        dur_sec(2),
        anchor_to("c1", sec(3)).expect("a"),
    )
    .expect("m");
    let plan = plan_anchored_clip_update(&snap, &ov_id, still_anchored, OrphanAnchorPolicy::Detach)
        .expect("plan");
    assert!(!plan.is_changed());
    assert!(plan.actions().is_empty());

    // Deleting an explicit Gap via plan_anchored_clip_delete rejects with ExpectedClipFoundGap.
    let with_gap = base
        .insert_gap(
            &main_id,
            muejam_kernel::Gap::try_new(cid("g0").expect("g0"), sec(0), dur_sec(2)).expect("g"),
        )
        .expect("ig");
    assert_eq!(
        apply_anchored_clip_delete(
            &with_gap,
            &main_id,
            &cid("g0").expect("g0"),
            OrphanAnchorPolicy::Detach,
        ),
        Err(muejam_kernel::anchor::AnchorError::Store(
            muejam_kernel::StoreError::ExpectedClipFoundGap
        ))
    );

    let detached = image_clip("o1", sec(9), dur_sec(2), None).expect("dm");
    let (next, _) = apply_anchored_clip_update(&snap, &ov_id, detached, OrphanAnchorPolicy::Detach)
        .expect("apply");
    assert_eq!(start_of(&next, "o1").expect("o1"), sec(9));
    assert_eq!(anchor_of(&next, "o1").expect("a"), None);
}
