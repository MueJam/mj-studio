mod common;

use std::time::Instant;

use proptest::prelude::*;

use muejam_kernel::anchor::{build_content_anchor, compile_anchored_ripple_op};
use muejam_kernel::hash::compute_doc_hash;
use muejam_kernel::history::{
    KernelOp, TimelineHistory, Transaction, TransactionActor, TransactionId, TransactionProvenance,
    apply_ops,
};
use muejam_kernel::index::{FramePlanBuffer, TimelineIntervalIndex};
use muejam_kernel::model::{ClipId, OrphanAnchorPolicy, StoreError, TrackId, TrackItem};
use muejam_kernel::ripple::RippleEdit;
use muejam_kernel::verifier::{Stage1VerifyConfig, Stage1VerifyInput, verify_stage1_with_index};
use muejam_kernel::{FLICKS_PER_SECOND, NonNegativeFlicks, TimelineSnapshot};

use common::{
    base_snapshot, caption_clip, cid, dur_sec, flicks, image_clip, sec, vid_item, video_clip,
};

const SPEEDS: [f64; 5] = [0.25, 0.5, 1.0, 1.5, 2.0];

#[derive(Copy, Clone, Debug)]
enum FuzzOp {
    Delete(usize, OrphanAnchorPolicy),
    Trim(usize, i64, Option<i64>, OrphanAnchorPolicy),
    Move(usize, usize, OrphanAnchorPolicy),
    Insert(usize, i64, usize, OrphanAnchorPolicy),
    Split(usize, OrphanAnchorPolicy),
    ReplaceWithGap(usize, OrphanAnchorPolicy),
    ConflictRebase(usize, usize, i64, OrphanAnchorPolicy),
}

fn policy_strat() -> impl Strategy<Value = OrphanAnchorPolicy> {
    prop_oneof![
        Just(OrphanAnchorPolicy::Detach),
        Just(OrphanAnchorPolicy::CascadeDelete),
    ]
}

fn fuzz_op_strat() -> impl Strategy<Value = FuzzOp> {
    prop_oneof![
        (0usize..6, policy_strat()).prop_map(|(i, p)| FuzzOp::Delete(i, p)),
        (
            0usize..6,
            1i64..=6,
            prop::option::of(0i64..=2),
            policy_strat()
        )
            .prop_map(|(i, d, s, p)| FuzzOp::Trim(i, d, s, p)),
        (0usize..6, 0usize..6, policy_strat()).prop_map(|(a, b, p)| FuzzOp::Move(a, b, p)),
        (0usize..6, 1i64..=4, 0usize..5, policy_strat())
            .prop_map(|(i, d, s, p)| FuzzOp::Insert(i, d, s, p)),
        (0usize..6, policy_strat()).prop_map(|(i, p)| FuzzOp::Split(i, p)),
        (0usize..6, policy_strat()).prop_map(|(i, p)| FuzzOp::ReplaceWithGap(i, p)),
        (0usize..6, 0usize..6, 1i64..=5, policy_strat())
            .prop_map(|(r, l, d, p)| FuzzOp::ConflictRebase(r, l, d, p)),
    ]
}

fn build_initial_timeline(
    speeds: [usize; 3],
    durs: [i64; 3],
) -> Result<(TimelineSnapshot, TrackId), StoreError> {
    let (base, main_id, ov_id, cap_id) = base_snapshot()?;
    let mut cursor = 0i64;
    let mut main_clips = Vec::with_capacity(3);
    for i in 0..3 {
        let c = video_clip(
            &format!("m{i}"),
            sec(cursor),
            dur_sec(durs[i]),
            sec(0),
            SPEEDS[speeds[i]],
            None,
        )?;
        cursor += durs[i];
        main_clips.push(c);
    }
    let a0 = build_content_anchor(&main_clips[0], main_clips[0].start_flicks())
        .map_err(|_| StoreError::ItemNotFound)?;
    let mid1 = flicks(main_clips[1].start_flicks().as_i64() + FLICKS_PER_SECOND / 2);
    let a1 = build_content_anchor(&main_clips[1], mid1).map_err(|_| StoreError::ItemNotFound)?;
    let a2 = build_content_anchor(&main_clips[2], main_clips[2].start_flicks())
        .map_err(|_| StoreError::ItemNotFound)?;
    let o0 = image_clip("o0", main_clips[0].start_flicks(), dur_sec(1), Some(a0))?;
    let o1 = image_clip("o1", mid1, dur_sec(1), Some(a1))?;
    let c0 = caption_clip("c0", main_clips[2].start_flicks(), dur_sec(1), Some(a2))?;

    let main_items: Vec<TrackItem> = main_clips.into_iter().map(TrackItem::Clip).collect();
    let snap = base
        .replace_track_items(&main_id, main_items)?
        .insert_clip(&ov_id, o0)?
        .insert_clip(&ov_id, o1)?
        .insert_clip(&cap_id, c0)?;
    Ok((snap, main_id))
}

struct SeqCtx {
    history: TimelineHistory,
    main_id: TrackId,
    seq: usize,
    inv_stack: Vec<Vec<KernelOp>>,
}

impl SeqCtx {
    fn commit_op(&mut self, op: KernelOp) -> Result<(), String> {
        self.seq += 1;
        let tx_id =
            TransactionId::try_new(&format!("p_{}", self.seq)).map_err(|e| e.to_string())?;
        let prov = TransactionProvenance::try_new(TransactionActor::Agent, "prop", None, None)
            .map_err(|e| e.to_string())?;
        let base_rev = self.history.committed_snapshot().snapshot_rev();
        let tx =
            Transaction::try_new(tx_id, base_rev, vec![op], prov).map_err(|e| e.to_string())?;
        let _ = self
            .history
            .commit_transaction(tx)
            .map_err(|e| e.to_string())?;
        let inv = self
            .history
            .committed_entry()
            .committed_tx()
            .map(|ct| ct.inverse_ops().to_vec())
            .unwrap_or_default();
        self.inv_stack.push(inv);
        Ok(())
    }

    fn apply_ripple(
        &mut self,
        edit: &RippleEdit,
        policy: OrphanAnchorPolicy,
    ) -> Result<(), String> {
        let snap = self.history.committed_snapshot();
        if let Ok(Some(kop)) = compile_anchored_ripple_op(snap, edit, policy) {
            self.commit_op(kop)?;
        }
        Ok(())
    }

    fn run_conflict_rebase(
        &mut self,
        remote_idx: usize,
        local_idx: usize,
        local_dur_s: i64,
        policy: OrphanAnchorPolicy,
    ) -> Result<(), String> {
        let base = self.history.committed_snapshot().clone();
        let Some(items) = base.main_track().map(|t| t.items()) else {
            return Ok(());
        };
        if items.is_empty() {
            return Ok(());
        }
        let remote_id: ClipId = items[remote_idx % items.len()].item_id().clone();
        let local_id: ClipId = items[local_idx % items.len()].item_id().clone();
        self.apply_ripple(
            &RippleEdit::DeleteItem {
                track_id: self.main_id.clone(),
                item_id: remote_id,
            },
            policy,
        )?;
        // Stale base_rev -> 409 Conflict rebase by clip_id onto post-remote snapshot.
        if self
            .history
            .committed_snapshot()
            .find_item(&local_id)
            .is_none()
        {
            return Ok(());
        }
        self.apply_ripple(
            &RippleEdit::TrimOrExtendItem {
                track_id: self.main_id.clone(),
                item_id: local_id,
                new_duration_flicks: dur_sec(local_dur_s),
                new_source_in_flicks: None,
            },
            policy,
        )
    }

    fn apply_fuzz_op(&mut self, op: FuzzOp) -> Result<(), String> {
        if let FuzzOp::ConflictRebase(r, l, d, p) = op {
            return self.run_conflict_rebase(r, l, d, p);
        }
        let Some((edit, policy)) = self.build_ripple_edit(op) else {
            return Ok(());
        };
        self.apply_ripple(&edit, policy)
    }

    fn build_insert_edit(&self, idx: usize, dur_s: i64, sp: usize) -> Option<RippleEdit> {
        let len = self.history.committed_snapshot().main_track()?.len();
        let id = format!("ins_{}", self.seq + 1);
        let item = vid_item(&id, sec(0), dur_sec(dur_s), sec(0), SPEEDS[sp], None).ok()?;
        Some(RippleEdit::InsertAt {
            track_id: self.main_id.clone(),
            index: idx % (len + 1),
            item,
        })
    }

    fn build_split_or_gap(
        tid: TrackId,
        it: &TrackItem,
        next_seq: usize,
        is_split: bool,
    ) -> Option<RippleEdit> {
        if is_split {
            let dur = it.duration_flicks().as_i64();
            return (dur >= 2).then_some(RippleEdit::SplitItem {
                track_id: tid,
                item_id: it.item_id().clone(),
                split_at_flicks: flicks(it.start_flicks().as_i64() + dur / 2),
                right_item_id: cid(&format!("spl_{next_seq}")).ok()?,
            });
        }
        matches!(it, TrackItem::Clip(_)).then_some(RippleEdit::ReplaceClipWithGap {
            track_id: tid,
            clip_id: it.item_id().clone(),
            gap_id: cid(&format!("gap_{next_seq}")).ok()?,
        })
    }

    fn build_ripple_edit(&self, op: FuzzOp) -> Option<(RippleEdit, OrphanAnchorPolicy)> {
        if let FuzzOp::Insert(idx, dur_s, sp, p) = op {
            return Some((self.build_insert_edit(idx, dur_s, sp)?, p));
        }
        let items = self.history.committed_snapshot().main_track()?.items();
        if items.is_empty() {
            return None;
        }
        let tid = self.main_id.clone();
        let n = self.seq + 1;
        let pair = match op {
            FuzzOp::Delete(i, p) => (
                RippleEdit::DeleteItem {
                    track_id: tid,
                    item_id: items[i % items.len()].item_id().clone(),
                },
                p,
            ),
            FuzzOp::Trim(i, d, s, p) => {
                let it = &items[i % items.len()];
                let src = matches!(it, TrackItem::Clip(_))
                    .then(|| s.map(sec))
                    .flatten();
                (
                    RippleEdit::TrimOrExtendItem {
                        track_id: tid,
                        item_id: it.item_id().clone(),
                        new_duration_flicks: dur_sec(d),
                        new_source_in_flicks: src,
                    },
                    p,
                )
            }
            FuzzOp::Move(a, b, p) => (
                RippleEdit::MoveItem {
                    track_id: tid,
                    item_id: items[a % items.len()].item_id().clone(),
                    target_index: b % items.len(),
                },
                p,
            ),
            FuzzOp::Split(i, p) => (
                Self::build_split_or_gap(tid, &items[i % items.len()], n, true)?,
                p,
            ),
            FuzzOp::ReplaceWithGap(i, p) => (
                Self::build_split_or_gap(tid, &items[i % items.len()], n, false)?,
                p,
            ),
            FuzzOp::Insert(..) | FuzzOp::ConflictRebase(..) => return None,
        };
        Some(pair)
    }
}

fn assert_index_oracle_parity(snap: &TimelineSnapshot, index: &mut TimelineIntervalIndex) {
    let _ = index.sync(snap);
    let mut buf = FramePlanBuffer::with_capacity(64);
    let mut probes: Vec<NonNegativeFlicks> = vec![NonNegativeFlicks::ZERO, snap.duration_flicks()];
    if let Some(m) = snap.main_track() {
        for it in m.items() {
            probes.push(flicks(
                it.start_flicks().as_i64() + it.duration_flicks().as_i64() / 2,
            ));
        }
    }
    for ph in probes {
        index.query_frame_plan(ph, &mut buf);
        let mut expected = Vec::new();
        for (t_idx, trk) in snap.tracks().iter().enumerate() {
            for (i_idx, it) in trk.items().iter().enumerate() {
                if it.start_flicks() <= ph && ph < it.end_flicks() {
                    expected.push((t_idx as u16, i_idx as u32));
                }
            }
        }
        let actual: Vec<(u16, u32)> = buf
            .hits()
            .iter()
            .map(|h| (h.track_index(), h.item_index()))
            .collect();
        assert_eq!(actual, expected, "index mismatch at {ph:?}");
    }
}

fn verify_sequence_invariants(
    ctx: &mut SeqCtx,
    h_before: muejam_kernel::DocHash,
) -> Result<(), TestCaseError> {
    let after = ctx.history.committed_snapshot().clone();
    let h_after = ctx.history.committed_doc_hash();

    let mut index = TimelineIntervalIndex::new();
    let report = verify_stage1_with_index(
        &after,
        &mut index,
        &Stage1VerifyConfig::default(),
        &Stage1VerifyInput::default(),
    );
    prop_assert!(report.passed(), "stage1 failed: {:?}", report.findings());
    assert_index_oracle_parity(&after, &mut index);

    let mut cur = after;
    for inv_ops in ctx.inv_stack.iter().rev() {
        let (prev, _) = apply_ops(&cur, inv_ops).map_err(|e| TestCaseError::fail(e.to_string()))?;
        cur = prev;
    }
    let h_restored = compute_doc_hash(&cur).map_err(|e| TestCaseError::fail(e.to_string()))?;
    prop_assert_eq!(h_restored, h_before);

    let steps = ctx.history.undo_depth();
    for _ in 0..steps {
        prop_assert!(ctx.history.undo().is_some());
    }
    prop_assert_eq!(ctx.history.committed_doc_hash(), h_before);
    for _ in 0..steps {
        prop_assert!(ctx.history.redo().is_some());
    }
    prop_assert_eq!(ctx.history.committed_doc_hash(), h_after);
    Ok(())
}

fn configured_case_count() -> u32 {
    if let Ok(raw) = std::env::var("MUEJAM_100K_CASES")
        && let Ok(parsed) = raw.parse::<u32>()
        && parsed > 0
    {
        return parsed;
    }
    if cfg!(debug_assertions) { 256 } else { 100_000 }
}

#[test]
fn kernel_proptest_100k_edit_sequences_rebase_sync_and_blake3_undo() {
    let cases = configured_case_count();
    let start = Instant::now();
    let mut runner = proptest::test_runner::TestRunner::new(ProptestConfig {
        cases,
        max_shrink_iters: 128,
        ..ProptestConfig::default()
    });
    let strat = (
        [0usize..5, 0usize..5, 0usize..5],
        [2i64..=5, 2i64..=5, 2i64..=5],
        prop::collection::vec(fuzz_op_strat(), 4..=6),
    );
    let res = runner.run(&strat, |(speeds, durs, ops)| {
        let (init, main_id) = build_initial_timeline(speeds, durs)
            .map_err(|e| TestCaseError::fail(format!("init: {e}")))?;
        let h_before = compute_doc_hash(&init).map_err(|e| TestCaseError::fail(e.to_string()))?;
        let history =
            TimelineHistory::try_new(init).map_err(|e| TestCaseError::fail(e.to_string()))?;
        let mut ctx = SeqCtx {
            history,
            main_id,
            seq: 0,
            inv_stack: Vec::with_capacity(ops.len() * 2),
        };
        for op in ops {
            ctx.apply_fuzz_op(op).map_err(TestCaseError::fail)?;
        }
        verify_sequence_invariants(&mut ctx, h_before)
    });
    assert!(res.is_ok(), "proptest failed: {res:?}");
    println!(
        "kernel_proptest_100k: {cases} cases passed in {:.2?}",
        start.elapsed()
    );
}
