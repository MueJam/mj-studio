use std::num::NonZeroU32;
use std::sync::Arc;
use std::time::Instant;

use muejam_kernel::hash::{canonical_snapshot_cbor, compute_cbor_blake3, compute_doc_hash};
use muejam_kernel::history::{
    HistoryError, KernelOp, MAX_UNDO_STEPS, TimelineHistory, Transaction, TransactionActor,
    TransactionId, TransactionProvenance, apply_ops,
};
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

fn make_tx(id: &str, base_rev: u64, ops: Vec<KernelOp>) -> Result<Transaction, HistoryError> {
    let prov = TransactionProvenance::try_new(TransactionActor::Human, "edit", None, None)?;
    Transaction::try_new(TransactionId::try_new(id)?, base_rev, ops, prov)
}

fn make_overlay_clip(id: &str, start_s: i64) -> Result<Clip, StoreError> {
    Clip::try_new(
        ClipId::try_new(id)?,
        sec(start_s),
        dur(2)?,
        img_payload()?,
        None,
    )
}

#[test]
fn history_ring_200_step_eviction_and_redo_truncation() {
    let ov_id = TrackId::try_new("ov").expect("ov");
    let init = TimelineSnapshot::new(test_config())
        .add_track(ov_id.clone(), TrackKind::Overlay, "Ov")
        .expect("track");
    let mut history = TimelineHistory::try_new(init).expect("history");
    let mut hashes = vec![history.committed_doc_hash()];

    // Commit 205 edits -> ring keeps newest 201 entries (200 undo steps), evicting oldest 5.
    for i in 0..205usize {
        let clip = make_overlay_clip(&format!("c-{i}"), i as i64).expect("clip");
        let tx = make_tx(
            &format!("tx-{i}"),
            history.committed_snapshot().snapshot_rev(),
            vec![KernelOp::InsertClip {
                track_id: ov_id.clone(),
                clip,
            }],
        )
        .expect("tx");
        let env = history.commit_transaction(tx).expect("commit");
        assert_eq!(env.doc_hash(), history.committed_doc_hash());
        hashes.push(env.doc_hash());
    }

    assert_eq!(history.undo_depth(), MAX_UNDO_STEPS);
    assert_eq!(history.redo_depth(), 0);
    for step in 0..MAX_UNDO_STEPS {
        let entry = history.undo().expect("undo");
        assert_eq!(entry.doc_hash(), hashes[205 - 1 - step]);
    }
    assert!(history.undo().is_none());
    assert_eq!(history.redo_depth(), MAX_UNDO_STEPS);

    // Redo 10 steps then commit a new edit -> redo tail truncated cleanly.
    for _ in 0..10 {
        assert!(history.redo().is_some());
    }
    let branch_tx = make_tx(
        "tx-branch",
        history.committed_snapshot().snapshot_rev(),
        vec![KernelOp::SetTrackState {
            track_id: ov_id,
            muted: Some(true),
            locked: None,
            hidden: None,
        }],
    )
    .expect("tx");
    history.commit_transaction(branch_tx).expect("branch");
    assert!(!history.can_redo());
    assert_eq!(history.undo_depth(), 11);
}

#[test]
fn history_10k_clip_o1_undo_redo_under_0_2_ms_sla() {
    let ov_id = TrackId::try_new("ov").expect("ov");
    let init = TimelineSnapshot::new(test_config())
        .add_track(ov_id.clone(), TrackKind::Overlay, "Ov")
        .expect("track");
    let payload = img_payload().expect("img");
    let d1 = dur(1).expect("dur");
    let mut items = Vec::with_capacity(MAX_CLIPS_PER_TRACK);
    for i in 0..MAX_CLIPS_PER_TRACK {
        items.push(TrackItem::Clip(
            Clip::try_new(
                ClipId::try_new(&format!("k-{i}")).expect("id"),
                sec(i as i64),
                d1,
                payload.clone(),
                None,
            )
            .expect("clip"),
        ));
    }
    let big_snap = init.replace_track_items(&ov_id, items).expect("10k clips");
    let mut history = TimelineHistory::try_new(big_snap).expect("history");

    for step in 0..5usize {
        let tx = make_tx(
            &format!("toggle-{step}"),
            history.committed_snapshot().snapshot_rev(),
            vec![KernelOp::SetTrackState {
                track_id: ov_id.clone(),
                muted: Some(step % 2 == 0),
                locked: None,
                hidden: None,
            }],
        )
        .expect("tx");
        history.commit_transaction(tx).expect("commit");
    }

    let hashes_before = history.hash_computations();
    // Scope timing strictly to the 400 O(1) undo/redo pointer steps (40 cycles * 5 steps * 2).
    let start = Instant::now();
    for _ in 0..40 {
        for _ in 0..5 {
            assert!(history.undo().is_some());
        }
        for _ in 0..5 {
            assert!(history.redo().is_some());
        }
    }
    let elapsed_us = start.elapsed().as_micros();
    assert_eq!(history.hash_computations(), hashes_before);
    assert!(
        elapsed_us / 400 <= 200,
        "average undo/redo step exceeded 0.2 ms SLA: {elapsed_us} us / 400 ops"
    );
}

#[test]
fn history_live_drag_draft_skips_hashing_and_wal_until_commit() {
    let ov_id = TrackId::try_new("ov").expect("ov");
    let init = TimelineSnapshot::new(test_config())
        .add_track(ov_id.clone(), TrackKind::Overlay, "Ov")
        .expect("track")
        .insert_clip(&ov_id, make_overlay_clip("c1", 0).expect("c1"))
        .expect("insert");
    let mut history = TimelineHistory::try_new(init).expect("history");
    let base_hashes = history.hash_computations();
    let base_wal = history.wal_commits();

    // Simulate 100 pointermove frames updating draft clip position -> 0 hashes, 0 WAL writes.
    for frame in 1..=100i64 {
        let moved = make_overlay_clip("c1", frame).expect("moved");
        let draft = history
            .preview_draft_ops(&[KernelOp::UpdateClip {
                track_id: ov_id.clone(),
                clip: moved,
            }])
            .expect("draft");
        assert_eq!(draft.duration_flicks(), sec(frame + 2));
    }
    assert!(history.has_active_draft());
    assert_eq!(history.hash_computations(), base_hashes);
    assert_eq!(history.wal_commits(), base_wal);

    // Discard restores committed snapshot in O(1) with 0 hashes.
    history.discard_draft();
    assert!(!history.has_active_draft());
    assert_eq!(history.active_snapshot().duration_flicks(), sec(2));
    assert_eq!(history.hash_computations(), base_hashes);

    // Pointerup commit computes exactly 1 hash and 1 WAL envelope.
    let final_tx = make_tx(
        "tx-drop",
        history.committed_snapshot().snapshot_rev(),
        vec![KernelOp::UpdateClip {
            track_id: ov_id,
            clip: make_overlay_clip("c1", 50).expect("c1"),
        }],
    )
    .expect("tx");
    let env = history.commit_transaction(final_tx).expect("commit");
    assert_eq!(history.hash_computations(), base_hashes + 1);
    assert_eq!(history.wal_commits(), base_wal + 1);
    assert_eq!(env.next_rev(), history.committed_snapshot().snapshot_rev());
}

#[test]
fn history_multi_op_inverse_lock_unlock_and_streaming_hash_parity() {
    let main_id = TrackId::try_new("main").expect("main");
    let ov_id = TrackId::try_new("ov").expect("ov");
    let base = TimelineSnapshot::new(test_config())
        .add_track(main_id.clone(), TrackKind::Main, "Main")
        .expect("main")
        .insert_clip(&main_id, make_overlay_clip("m1", 0).expect("m1"))
        .expect("m1");
    let base_hash = compute_doc_hash(&base).expect("hash");
    assert_eq!(
        base_hash,
        compute_cbor_blake3(&canonical_snapshot_cbor(&base).expect("cbor"))
    );

    // Multi-op transaction: add track, insert clip, swap main clip to gap, lock overlay.
    let ops = vec![
        KernelOp::AddTrack {
            track_id: ov_id.clone(),
            kind: TrackKind::Overlay,
            name: Arc::from("Overlay"),
        },
        KernelOp::InsertClip {
            track_id: ov_id.clone(),
            clip: make_overlay_clip("o1", 3).expect("o1"),
        },
        KernelOp::ReplaceItemWithGap {
            track_id: main_id.clone(),
            clip_id: ClipId::try_new("m1").expect("m1"),
            gap_id: ClipId::try_new("g1").expect("g1"),
        },
        KernelOp::InsertGap {
            track_id: main_id.clone(),
            gap: Gap::try_new(
                ClipId::try_new("g2").expect("g2"),
                sec(2),
                dur(3).expect("dur"),
            )
            .expect("gap"),
        },
        KernelOp::SetTrackState {
            track_id: ov_id,
            muted: Some(true),
            locked: Some(true),
            hidden: None,
        },
    ];

    let (after, inverse) = apply_ops(&base, &ops).expect("apply");
    assert_eq!(inverse.len(), ops.len());
    let (reverted, _) = apply_ops(&after, &inverse).expect("apply inverse");
    assert_ne!(after.snapshot_rev(), base.snapshot_rev());
    assert_ne!(reverted.snapshot_rev(), base.snapshot_rev());
    assert_eq!(compute_doc_hash(&reverted).expect("rev hash"), base_hash);
}

#[test]
fn history_remove_track_batch_inverse_update_draft_and_rev_mismatch() {
    let main_id = TrackId::try_new("main").expect("main");
    let ov_id = TrackId::try_new("ov").expect("ov");
    let base = TimelineSnapshot::new(test_config())
        .add_track(main_id.clone(), TrackKind::Main, "Main")
        .expect("main")
        .add_track(ov_id.clone(), TrackKind::Overlay, "Ov")
        .expect("ov")
        .insert_clip(&ov_id, make_overlay_clip("o1", 2).expect("o1"))
        .expect("o1")
        .set_track_state(&ov_id, Some(true), None, None)
        .expect("mute");
    let base_hash = compute_doc_hash(&base).expect("hash");

    // RemoveTrack on non-empty muted track synthesizes 1:1 RestoreTrack inverse.
    let rem_ops = vec![KernelOp::RemoveTrack {
        track_id: ov_id.clone(),
    }];
    let (removed, inv_rem) = apply_ops(&base, &rem_ops).expect("remove");
    assert_eq!(inv_rem.len(), 1);
    let (restored, _) = apply_ops(&removed, &inv_rem).expect("restore");
    assert_eq!(compute_doc_hash(&restored).expect("restored"), base_hash);

    // ReplaceTracksBatch round-trip restores identical hash.
    let batch_ops = vec![KernelOp::ReplaceTracksBatch {
        updates: vec![(ov_id.clone(), Arc::from([]))],
    }];
    let (batched, inv_batch) = apply_ops(&base, &batch_ops).expect("batch");
    let (unbatched, _) = apply_ops(&batched, &inv_batch).expect("unbatch");
    assert_eq!(compute_doc_hash(&unbatched).expect("unbatch"), base_hash);

    // Chained update_draft_ops skips hashing & WAL; stale base_rev fails RevisionMismatch.
    let mut history = TimelineHistory::try_new(base).expect("history");
    let h0 = history.hash_computations();
    let _ = history
        .update_draft_ops(&[KernelOp::InsertClip {
            track_id: ov_id.clone(),
            clip: make_overlay_clip("o2", 5).expect("o2"),
        }])
        .expect("d1");
    let d2 = history
        .update_draft_ops(&[KernelOp::InsertClip {
            track_id: ov_id.clone(),
            clip: make_overlay_clip("o3", 8).expect("o3"),
        }])
        .expect("d2");
    assert_eq!(d2.total_item_count(), 3);
    assert_eq!(history.hash_computations(), h0);
    assert_eq!(history.wal_commits(), 0);

    let stale_tx = make_tx(
        "stale",
        999,
        vec![KernelOp::SetTrackState {
            track_id: ov_id,
            muted: Some(false),
            locked: None,
            hidden: None,
        }],
    )
    .expect("tx");
    assert!(matches!(
        history.commit_transaction(stale_tx).unwrap_err(),
        HistoryError::RevisionMismatch { expected: 999, .. }
    ));
}
