mod common;

use std::sync::Arc;

use muejam_kernel::anchor::{
    AnchorError, apply_anchored_clip_update, apply_anchored_ripple_edit,
    compile_anchored_ripple_op, plan_anchored_clip_update,
};
use muejam_kernel::hash::compute_doc_hash;
use muejam_kernel::history::{
    TimelineHistory, Transaction, TransactionActor, TransactionId, TransactionProvenance, apply_ops,
};
use muejam_kernel::index::{FramePlanBuffer, TimelineIntervalIndex, resolve_item};
use muejam_kernel::ripple::RippleEdit;
use muejam_kernel::{
    KernelOp, OrphanAnchorPolicy, StoreError, TimelineSnapshot, TrackId, TrackKind,
};

use common::{
    anchor_of, anchor_to, audio_clip, base_snapshot, caption_clip, cid, dur_flicks, dur_sec,
    flicks, image_clip, sec, start_of, tid, video_clip,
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
    Ok(history
        .committed_entry()
        .committed_tx()
        .map_or_else(Vec::new, |t| t.inverse_ops().to_vec()))
}

fn split_fixture() -> Result<(TimelineSnapshot, TrackId), StoreError> {
    let (base, main_id, ov_id, _) = base_snapshot()?;
    let c1 = video_clip("c1", sec(0), dur_sec(10), sec(2), 2.0, None)?;
    let o_l = image_clip("o_l", sec(2), dur_sec(1), anchor_to("c1", sec(6))?)?;
    let o_e = image_clip("o_e", sec(5), dur_sec(1), anchor_to("c1", sec(12))?)?;
    let o_r = image_clip("o_r", sec(8), dur_sec(1), anchor_to("c1", sec(18))?)?;
    let snap = base
        .insert_clip(&main_id, c1)?
        .insert_clip(&ov_id, o_l)?
        .insert_clip(&ov_id, o_e)?
        .insert_clip(&ov_id, o_r)?;
    Ok((snap, main_id))
}

fn depth4_with_d5_fixture() -> Result<(TimelineSnapshot, TrackId), StoreError> {
    let (base, main_id, ov_id, cap_id) = base_snapshot()?;
    let m0 = video_clip("m0", sec(0), dur_sec(10), sec(0), 1.0, None)?;
    let d1 = video_clip(
        "d1",
        sec(0),
        dur_sec(5),
        sec(0),
        1.0,
        anchor_to("m0", sec(0))?,
    )?;
    let d2 = video_clip(
        "d2",
        sec(0),
        dur_sec(5),
        sec(0),
        1.0,
        anchor_to("d1", sec(0))?,
    )?;
    let d3 = video_clip(
        "d3",
        sec(0),
        dur_sec(5),
        sec(0),
        1.0,
        anchor_to("d2", sec(0))?,
    )?;
    let d4 = video_clip(
        "d4",
        sec(0),
        dur_sec(5),
        sec(0),
        1.0,
        anchor_to("d3", sec(0))?,
    )?;
    let d5 = caption_clip("d5", sec(0), dur_sec(2), None)?;
    let snap = base
        .insert_clip(&main_id, m0)?
        .insert_clip(&ov_id, d1)?
        .insert_clip(&ov_id, d2)?
        .insert_clip(&ov_id, d3)?
        .insert_clip(&ov_id, d4)?
        .insert_clip(&cap_id, d5)?;
    Ok((snap, cap_id))
}

fn gap_index_fixture() -> Result<(TimelineSnapshot, TrackId, TrackId), StoreError> {
    let (base, main_id, ov_id, _) = base_snapshot()?;
    let aud_id = tid("t_aud")?;
    let c1 = video_clip("c1", sec(0), dur_sec(4), sec(0), 1.0, None)?;
    let c2 = video_clip("c2", sec(4), dur_sec(4), sec(0), 1.0, None)?;
    let o1 = image_clip("o1", sec(1), dur_sec(2), anchor_to("c1", sec(1))?)?;
    let o2 = image_clip("o2", sec(5), dur_sec(2), anchor_to("c2", sec(1))?)?;
    let a1 = audio_clip("a1", sec(0), dur_sec(8), sec(0), 1.0, None)?;
    let snap = base
        .add_track(aud_id.clone(), TrackKind::Audio, "Audio")?
        .insert_clip(&main_id, c1)?
        .insert_clip(&main_id, c2)?
        .insert_clip(&ov_id, o1)?
        .insert_clip(&ov_id, o2)?
        .insert_clip(&aud_id, a1)?;
    Ok((snap, main_id, aud_id))
}

fn commit_ripple(
    hist: &mut TimelineHistory,
    id: &str,
    edit: &RippleEdit,
    policy: OrphanAnchorPolicy,
) -> Result<Vec<KernelOp>, AnchorError> {
    let op = compile_anchored_ripple_op(hist.committed_snapshot(), edit, policy)?
        .ok_or(AnchorError::Store(StoreError::ItemNotFound))?;
    commit_op(hist, id, op).map_err(|_| AnchorError::Store(StoreError::TimeOverflow))
}

#[test]
fn anchor_ripple_split_handoff_boundary_and_history_undo_hash() {
    let (snap, main_id) = split_fixture().expect("fx");
    let mut hist = TimelineHistory::try_new(snap).expect("hist");
    let h0 = hist.committed_doc_hash();

    let split = RippleEdit::SplitItem {
        track_id: main_id.clone(),
        item_id: cid("c1").expect("c1"),
        split_at_flicks: sec(5),
        right_item_id: cid("c1_r").expect("r"),
    };
    let inv_s =
        commit_ripple(&mut hist, "tx-split", &split, OrphanAnchorPolicy::Detach).expect("s");
    let s1 = hist.committed_snapshot();
    assert_eq!(
        anchor_of(s1, "o_l").expect("a"),
        anchor_to("c1", sec(6)).expect("e")
    );
    assert_eq!(
        anchor_of(s1, "o_e").expect("a"),
        anchor_to("c1_r", sec(12)).expect("e")
    );
    assert_eq!(
        anchor_of(s1, "o_r").expect("a"),
        anchor_to("c1_r", sec(18)).expect("e")
    );
    assert_eq!(start_of(s1, "o_e").expect("se"), sec(5));
    assert_eq!(start_of(s1, "o_r").expect("sr"), sec(8));

    let h1 = hist.committed_doc_hash();
    let del_r = RippleEdit::DeleteItem {
        track_id: main_id,
        item_id: cid("c1_r").expect("r"),
    };
    let inv_d = commit_ripple(
        &mut hist,
        "tx-del",
        &del_r,
        OrphanAnchorPolicy::CascadeDelete,
    )
    .expect("d");
    let s2 = hist.committed_snapshot();
    assert!(s2.find_item(&cid("o_l").expect("id")).is_some());
    assert!(s2.find_item(&cid("o_e").expect("id")).is_none());
    assert!(s2.find_item(&cid("o_r").expect("id")).is_none());

    let (r1, _) = apply_ops(s2, &inv_d).expect("inv1");
    let (r0, _) = apply_ops(&r1, &inv_s).expect("inv0");
    assert_eq!(compute_doc_hash(&r1).expect("h1"), h1);
    assert_eq!(compute_doc_hash(&r0).expect("h0"), h0);
    assert!(hist.undo().is_some() && hist.undo().is_some());
    assert_eq!(hist.committed_doc_hash(), h0);
}

#[test]
fn anchor_split_non_time_based_and_slow_speed_ripple_end_to_end() {
    let (base, main_id, ov_id, _) = base_snapshot().expect("base");
    let img = image_clip("img", sec(0), dur_sec(10), None).expect("img");
    let ov = image_clip(
        "ov",
        sec(7),
        dur_sec(1),
        anchor_to("img", sec(7)).expect("a"),
    )
    .expect("o");
    let snap = base
        .insert_clip(&main_id, img)
        .expect("i")
        .insert_clip(&ov_id, ov)
        .expect("o");
    let split = RippleEdit::SplitItem {
        track_id: main_id,
        item_id: cid("img").expect("img"),
        split_at_flicks: sec(4),
        right_item_id: cid("img_r").expect("r"),
    };
    let (next, _) =
        apply_anchored_ripple_edit(&snap, &split, OrphanAnchorPolicy::CascadeDelete).expect("s");
    assert_eq!(
        anchor_of(&next, "ov").expect("a"),
        anchor_to("img_r", sec(3)).expect("e")
    );
    assert_eq!(start_of(&next, "ov").expect("s"), sec(7));

    let (base2, m2, o2, _) = base_snapshot().expect("b2");
    let p = video_clip("p", flicks(0), dur_flicks(2), flicks(0), 0.4, None).expect("p");
    let ov2 = image_clip(
        "ov2",
        flicks(2),
        dur_flicks(1),
        anchor_to("p", flicks(1)).expect("a"),
    )
    .expect("o");
    let snap2 = base2
        .insert_clip(&m2, p)
        .expect("ip")
        .insert_clip(&o2, ov2)
        .expect("io");
    let split2 = RippleEdit::SplitItem {
        track_id: m2,
        item_id: cid("p").expect("p"),
        split_at_flicks: flicks(1),
        right_item_id: cid("p_r").expect("pr"),
    };
    let (next2, _) =
        apply_anchored_ripple_edit(&snap2, &split2, OrphanAnchorPolicy::CascadeDelete).expect("s2");
    assert_eq!(
        anchor_of(&next2, "ov2").expect("a"),
        anchor_to("p_r", flicks(0)).expect("e")
    );
}

#[test]
fn anchor_update_cycle_self_and_main_anchor_guards() {
    let (base, main_id, ov_id, _) = base_snapshot().expect("base");
    let m0 = video_clip("m0", sec(0), dur_sec(10), sec(0), 1.0, None).expect("m0");
    let o1 = image_clip("o1", sec(5), dur_sec(2), None).expect("o1");
    let o2 = image_clip(
        "o2",
        sec(5),
        dur_sec(2),
        anchor_to("o1", sec(0)).expect("a"),
    )
    .expect("o2");
    let snap = base
        .insert_clip(&main_id, m0)
        .expect("im0")
        .insert_clip(&ov_id, o1)
        .expect("io1")
        .insert_clip(&ov_id, o2)
        .expect("io2");

    for pts in [sec(0), sec(99)] {
        let self_a =
            image_clip("o1", sec(5), dur_sec(2), anchor_to("o1", pts).expect("a")).expect("s");
        assert_eq!(
            plan_anchored_clip_update(&snap, &ov_id, self_a, OrphanAnchorPolicy::Detach),
            Err(AnchorError::Store(StoreError::SelfAnchor))
        );
        let cyc =
            image_clip("o1", sec(5), dur_sec(2), anchor_to("o2", pts).expect("a")).expect("c");
        assert_eq!(
            apply_anchored_clip_update(&snap, &ov_id, cyc, OrphanAnchorPolicy::Detach),
            Err(AnchorError::Store(StoreError::AnchorCycleOrDepthExceeded {
                max_depth: 4
            }))
        );
    }

    let bad_m = video_clip(
        "m0",
        sec(0),
        dur_sec(10),
        sec(0),
        1.0,
        anchor_to("o1", sec(99)).expect("a"),
    )
    .expect("bm");
    assert_eq!(
        plan_anchored_clip_update(&snap, &main_id, bad_m, OrphanAnchorPolicy::Detach),
        Err(AnchorError::Store(StoreError::AnchorNotAllowedOnMainTrack))
    );
}

#[test]
fn anchor_update_depth5_chain_guard() {
    let (chain, cap_id) = depth4_with_d5_fixture().expect("fx");
    let d5_bad = caption_clip(
        "d5",
        sec(0),
        dur_sec(2),
        anchor_to("d4", sec(0)).expect("a"),
    )
    .expect("b5");
    assert_eq!(
        apply_anchored_clip_update(&chain, &cap_id, d5_bad, OrphanAnchorPolicy::Detach),
        Err(AnchorError::Store(StoreError::AnchorCycleOrDepthExceeded {
            max_depth: 4,
        }))
    );
}

#[test]
fn anchor_replace_with_gap_and_interval_index_sync_parity() {
    let (snap, main_id, aud_id) = gap_index_fixture().expect("fx");
    let aud_before = Arc::clone(snap.track(&aud_id).expect("aud"));
    let mut index = TimelineIntervalIndex::new();
    let _ = index.sync(&snap);

    let rep = RippleEdit::ReplaceClipWithGap {
        track_id: main_id,
        clip_id: cid("c1").expect("c1"),
        gap_id: cid("g1").expect("g1"),
    };
    let (det, _) =
        apply_anchored_ripple_edit(&snap, &rep, OrphanAnchorPolicy::Detach).expect("det");
    assert_eq!(
        (
            anchor_of(&det, "o1").expect("a"),
            start_of(&det, "o1").expect("s")
        ),
        (None, sec(1))
    );
    assert_eq!(start_of(&det, "o2").expect("s2"), sec(5));

    let (cas, _) =
        apply_anchored_ripple_edit(&snap, &rep, OrphanAnchorPolicy::CascadeDelete).expect("cas");
    assert!(cas.find_item(&cid("o1").expect("id")).is_none());
    assert!(Arc::ptr_eq(&aud_before, cas.track(&aud_id).expect("aud2")));
    let stats = index.sync(&cas);
    assert_eq!(stats.rebuilt_tracks(), 2);
    let mut buf = FramePlanBuffer::with_capacity(8);
    index.query_frame_plan(sec(5), &mut buf);
    assert!(buf.hits().iter().any(|r| {
        resolve_item(&cas, *r).is_some_and(|(_, i)| i.item_id() == &cid("o2").expect("o2"))
    }));
}
