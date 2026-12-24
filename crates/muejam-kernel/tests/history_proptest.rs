use std::num::NonZeroU32;
use std::sync::Arc;

use muejam_kernel::hash::compute_doc_hash;
use muejam_kernel::history::{
    KernelOp, TimelineHistory, Transaction, TransactionActor, TransactionId, TransactionProvenance,
    apply_ops,
};
use muejam_kernel::model::{
    AssetSha256, Clip, ClipId, ColorSpaceId, Gap, ImagePayload, MediaPayload, SpatialTransform,
    TimelineConfig, TrackId, TrackItem, TrackKind,
};
use muejam_kernel::store::TimelineSnapshot;
use muejam_kernel::{
    DurationFlicks, FLICKS_PER_SECOND, NonNegativeFlicks, RationalRate, StoreError,
};
use proptest::prelude::*;

const VALID_SHA: &str = "2222222222222222222222222222222222222222222222222222222222222222";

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

fn img_payload() -> Result<MediaPayload, StoreError> {
    Ok(MediaPayload::Image(ImagePayload::new(
        AssetSha256::try_new(VALID_SHA)?,
        nz(1920),
        nz(1080),
        ColorSpaceId::Rec709,
        SpatialTransform::identity(),
    )))
}

#[derive(Clone, Debug)]
enum PropAction {
    AppendMainClip(u16),
    AppendMainGap(u16),
    InsertOverlay { start_s: u16, dur_s: u16 },
    ToggleOverlayMute(bool),
    RemoveMainTail,
    SwapMainWithGap(usize),
}

fn action_strategy() -> impl Strategy<Value = PropAction> {
    prop_oneof![
        (1u16..15).prop_map(PropAction::AppendMainClip),
        (1u16..8).prop_map(PropAction::AppendMainGap),
        (0u16..50, 1u16..15)
            .prop_map(|(start_s, dur_s)| PropAction::InsertOverlay { start_s, dur_s }),
        any::<bool>().prop_map(PropAction::ToggleOverlayMute),
        Just(PropAction::RemoveMainTail),
        (0usize..6).prop_map(PropAction::SwapMainWithGap),
    ]
}

fn build_clip_op(
    track_id: &TrackId,
    prefix: &str,
    seq: usize,
    start: NonNegativeFlicks,
    dur_s: u16,
    payload: &MediaPayload,
) -> Option<KernelOp> {
    let dur = DurationFlicks::try_new(i64::from(dur_s) * FLICKS_PER_SECOND).ok()?;
    let clip = Clip::try_new(
        ClipId::try_new(&format!("{prefix}-{seq}")).ok()?,
        start,
        dur,
        payload.clone(),
        None,
    )
    .ok()?;
    Some(KernelOp::InsertClip {
        track_id: track_id.clone(),
        clip,
    })
}

fn build_op(
    snap: &TimelineSnapshot,
    action: &PropAction,
    seq: usize,
    main_id: &TrackId,
    ov_id: &TrackId,
    payload: &MediaPayload,
) -> Option<KernelOp> {
    let main_end = snap
        .track(main_id)
        .map_or(NonNegativeFlicks::ZERO, |t| t.end_flicks());
    match *action {
        PropAction::AppendMainClip(d) => build_clip_op(main_id, "m", seq, main_end, d, payload),
        PropAction::AppendMainGap(d) => {
            let dur = DurationFlicks::try_new(i64::from(d) * FLICKS_PER_SECOND).ok()?;
            let gap =
                Gap::try_new(ClipId::try_new(&format!("g-{seq}")).ok()?, main_end, dur).ok()?;
            Some(KernelOp::InsertGap {
                track_id: main_id.clone(),
                gap,
            })
        }
        PropAction::InsertOverlay { start_s, dur_s } => {
            let start = NonNegativeFlicks::try_new(i64::from(start_s) * FLICKS_PER_SECOND).ok()?;
            build_clip_op(ov_id, "o", seq, start, dur_s, payload)
        }
        PropAction::ToggleOverlayMute(muted) => Some(KernelOp::SetTrackState {
            track_id: ov_id.clone(),
            muted: Some(muted),
            locked: None,
            hidden: None,
        }),
        PropAction::RemoveMainTail => Some(KernelOp::RemoveItem {
            track_id: main_id.clone(),
            item_id: snap.main_track()?.items().last()?.item_id().clone(),
        }),
        PropAction::SwapMainWithGap(idx) => {
            let TrackItem::Clip(c) = snap.main_track()?.items().get(idx)? else {
                return None;
            };
            Some(KernelOp::ReplaceItemWithGap {
                track_id: main_id.clone(),
                clip_id: c.clip_id().clone(),
                gap_id: ClipId::try_new(&format!("sg-{seq}")).ok()?,
            })
        }
    }
}

proptest! {
    #[test]
    fn history_proptest_apply_inverse_and_undo_redo_hash_equality(
        actions in prop::collection::vec(action_strategy(), 1..25)
    ) {
        let main_id = TrackId::try_new("main").expect("main");
        let ov_id = TrackId::try_new("ov").expect("ov");
        let payload = img_payload().expect("img");
        let init = TimelineSnapshot::new(test_config())
            .add_track(main_id.clone(), TrackKind::Main, "Main")
            .expect("main")
            .add_track(ov_id.clone(), TrackKind::Overlay, "Ov")
            .expect("ov");
        let mut history = TimelineHistory::try_new(init).expect("history");
        let mut expected_hashes = vec![history.committed_doc_hash()];

        for (seq, action) in actions.iter().enumerate() {
            let base = history.committed_snapshot().clone();
            let base_hash = history.committed_doc_hash();
            let Some(op) = build_op(&base, action, seq, &main_id, &ov_id, &payload) else {
                continue;
            };
            if let Ok((after, inv)) = apply_ops(&base, std::slice::from_ref(&op)) {
                let (reverted, _) = apply_ops(&after, &inv).expect("inverse applies");
                prop_assert_eq!(compute_doc_hash(&reverted).expect("rev"), base_hash);

                let prov = TransactionProvenance::try_new(
                    TransactionActor::Human,
                    "prop",
                    None,
                    None,
                )
                .expect("prov");
                let tx = Transaction::try_new(
                    TransactionId::try_new(&format!("tx-{seq}")).expect("tid"),
                    base.snapshot_rev(),
                    vec![op],
                    prov,
                )
                .expect("tx");
                let env = history.commit_transaction(tx).expect("commit");
                expected_hashes.push(env.doc_hash());
            }
        }

        for &expected in expected_hashes.iter().rev().skip(1) {
            let entry = history.undo().expect("undo");
            prop_assert_eq!(entry.doc_hash(), expected);
        }
        for &expected in expected_hashes.iter().skip(1) {
            let entry = history.redo().expect("redo");
            prop_assert_eq!(entry.doc_hash(), expected);
        }
        let _ = Arc::clone(history.committed_snapshot().track(&main_id).expect("main"));
    }
}
