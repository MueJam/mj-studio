use std::num::NonZeroU32;
use std::sync::Arc;

use muejam_kernel::hash::compute_doc_hash;
use muejam_kernel::history::{
    TimelineHistory, Transaction, TransactionActor, TransactionId, TransactionProvenance,
};
use muejam_kernel::index::{FramePlanBuffer, TimelineIntervalIndex, resolve_item};
use muejam_kernel::model::{
    AssetSha256, Clip, ClipId, ColorSpaceId, GainLinear, Gap, MediaPayload, SpatialTransform,
    SpeedMultiplier, TimelineConfig, TrackId, TrackItem, TrackKind, VideoPayload, VideoPayloadSpec,
};
use muejam_kernel::ripple::{RippleEdit, apply_ripple_edit, compile_ripple_op};
use muejam_kernel::store::TimelineSnapshot;
use muejam_kernel::{
    DurationFlicks, FLICKS_PER_SECOND, NonNegativeFlicks, RationalRate, StoreError,
};
use proptest::prelude::*;

const VALID_SHA: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

fn nz(v: u32) -> NonZeroU32 {
    NonZeroU32::new(v).unwrap_or(NonZeroU32::MIN)
}

fn sec(n: i64) -> NonNegativeFlicks {
    NonNegativeFlicks::try_new(n * FLICKS_PER_SECOND).unwrap_or(NonNegativeFlicks::ZERO)
}

fn dur_sec(n: i64) -> DurationFlicks {
    DurationFlicks::try_new(n * FLICKS_PER_SECOND).unwrap_or(DurationFlicks::MIN)
}

fn make_video(id: &str, dur_s: i64, src_in_s: i64, speed: f64) -> Result<TrackItem, StoreError> {
    let payload = MediaPayload::Video(VideoPayload::new(VideoPayloadSpec {
        asset_sha256: AssetSha256::try_new(VALID_SHA)?,
        master_width_px: nz(1920),
        master_height_px: nz(1080),
        color_space: ColorSpaceId::Rec709,
        source_in_flicks: sec(src_in_s),
        speed: SpeedMultiplier::try_new(speed)?,
        transform: SpatialTransform::identity(),
        has_embedded_audio: true,
        gain_linear: GainLinear::UNITY,
        audio_muted: false,
    }));
    Ok(TrackItem::Clip(Clip::try_new(
        ClipId::try_new(id)?,
        NonNegativeFlicks::ZERO,
        dur_sec(dur_s),
        payload,
        None,
    )?))
}

#[derive(Clone, Debug)]
enum Step {
    InsertClip {
        idx_seed: usize,
        dur_s: i64,
        speed_half: bool,
    },
    InsertGap {
        idx_seed: usize,
        dur_s: i64,
    },
    Delete {
        idx_seed: usize,
    },
    Trim {
        idx_seed: usize,
        dur_s: i64,
        slip_src_in: Option<i64>,
    },
    Move {
        from_seed: usize,
        to_seed: usize,
    },
    Split {
        idx_seed: usize,
        offset_s: i64,
    },
    LiftToGap {
        idx_seed: usize,
    },
}

fn step_strategy() -> impl Strategy<Value = Step> {
    prop_oneof![
        (0usize..16, 1i64..=8, any::<bool>()).prop_map(|(idx_seed, dur_s, speed_half)| {
            Step::InsertClip {
                idx_seed,
                dur_s,
                speed_half,
            }
        }),
        (0usize..16, 1i64..=6).prop_map(|(idx_seed, dur_s)| Step::InsertGap { idx_seed, dur_s }),
        (0usize..16).prop_map(|idx_seed| Step::Delete { idx_seed }),
        (0usize..16, 1i64..=9, prop::option::of(0i64..=12)).prop_map(
            |(idx_seed, dur_s, slip_src_in)| Step::Trim {
                idx_seed,
                dur_s,
                slip_src_in
            },
        ),
        (0usize..16, 0usize..16).prop_map(|(from_seed, to_seed)| Step::Move { from_seed, to_seed }),
        (0usize..16, 1i64..=7).prop_map(|(idx_seed, offset_s)| Step::Split { idx_seed, offset_s }),
        (0usize..16).prop_map(|idx_seed| Step::LiftToGap { idx_seed }),
    ]
}

fn build_insert_or_delete_edit(
    items: &[TrackItem],
    main_id: &TrackId,
    step: &Step,
    seq: usize,
) -> Option<RippleEdit> {
    let len = items.len();
    match *step {
        Step::InsertClip {
            idx_seed,
            dur_s,
            speed_half,
        } => {
            let speed = if speed_half { 0.5 } else { 2.0 };
            let item = make_video(&format!("c_{seq}"), dur_s, 0, speed).ok()?;
            Some(RippleEdit::InsertAt {
                track_id: main_id.clone(),
                index: idx_seed % (len + 1),
                item,
            })
        }
        Step::InsertGap { idx_seed, dur_s } => {
            let gap = Gap::try_new(
                ClipId::try_new(&format!("g_{seq}")).ok()?,
                NonNegativeFlicks::ZERO,
                dur_sec(dur_s),
            )
            .ok()?;
            Some(RippleEdit::InsertAt {
                track_id: main_id.clone(),
                index: idx_seed % (len + 1),
                item: TrackItem::Gap(gap),
            })
        }
        Step::Delete { idx_seed } if len > 0 => Some(RippleEdit::DeleteItem {
            track_id: main_id.clone(),
            item_id: items[idx_seed % len].item_id().clone(),
        }),
        _ => None,
    }
}

fn build_modify_edit(
    items: &[TrackItem],
    main_id: &TrackId,
    step: &Step,
    seq: usize,
) -> Option<RippleEdit> {
    let len = items.len();
    if len == 0 {
        return None;
    }
    match *step {
        Step::Trim {
            idx_seed,
            dur_s,
            slip_src_in,
        } => {
            let item = &items[idx_seed % len];
            let new_source_in_flicks = if item.is_gap() {
                None
            } else {
                slip_src_in.map(sec)
            };
            Some(RippleEdit::TrimOrExtendItem {
                track_id: main_id.clone(),
                item_id: item.item_id().clone(),
                new_duration_flicks: dur_sec(dur_s),
                new_source_in_flicks,
            })
        }
        Step::Move { from_seed, to_seed } => Some(RippleEdit::MoveItem {
            track_id: main_id.clone(),
            item_id: items[from_seed % len].item_id().clone(),
            target_index: to_seed % len,
        }),
        Step::Split { idx_seed, offset_s } => {
            let item = &items[idx_seed % len];
            let dur_s = item.duration_flicks().as_i64() / FLICKS_PER_SECOND;
            if dur_s <= 1 {
                return None;
            }
            let cut = item.start_flicks().as_i64()
                + (1 + (offset_s - 1) % (dur_s - 1)) * FLICKS_PER_SECOND;
            Some(RippleEdit::SplitItem {
                track_id: main_id.clone(),
                item_id: item.item_id().clone(),
                split_at_flicks: NonNegativeFlicks::try_new(cut).ok()?,
                right_item_id: ClipId::try_new(&format!("sp_{seq}")).ok()?,
            })
        }
        Step::LiftToGap { idx_seed } => {
            let item = &items[idx_seed % len];
            if item.is_gap() {
                return None;
            }
            Some(RippleEdit::ReplaceClipWithGap {
                track_id: main_id.clone(),
                clip_id: item.item_id().clone(),
                gap_id: ClipId::try_new(&format!("lg_{seq}")).ok()?,
            })
        }
        _ => None,
    }
}

fn build_edit(
    snap: &TimelineSnapshot,
    main_id: &TrackId,
    step: &Step,
    seq: usize,
) -> Option<RippleEdit> {
    let items = snap.track(main_id)?.items();
    build_insert_or_delete_edit(items, main_id, step, seq)
        .or_else(|| build_modify_edit(items, main_id, step, seq))
}

fn assert_contiguity_and_index(
    snap: &TimelineSnapshot,
    main_id: &TrackId,
    index: &mut TimelineIntervalIndex,
) -> Result<(), TestCaseError> {
    let items = snap.track(main_id).map(|t| t.items()).unwrap_or(&[]);
    let mut cursor = 0i64;
    for item in items {
        prop_assert_eq!(item.start_flicks().as_i64(), cursor);
        cursor += item.duration_flicks().as_i64();
        prop_assert_eq!(item.end_flicks().as_i64(), cursor);
    }
    index.sync(snap);
    let mut buf = FramePlanBuffer::with_capacity(16);
    for probe_s in [0i64, 1, 5, cursor / FLICKS_PER_SECOND] {
        let t = sec(probe_s);
        index.query_frame_plan(t, &mut buf);
        let actual: Vec<&str> = buf
            .hits()
            .iter()
            .filter_map(|r| resolve_item(snap, *r).map(|(_, it)| it.item_id().as_str()))
            .collect();
        let expected: Vec<&str> = snap
            .tracks()
            .iter()
            .flat_map(|tr| tr.items().iter())
            .filter(|it| it.start_flicks() <= t && t < it.end_flicks())
            .map(|it| it.item_id().as_str())
            .collect();
        prop_assert_eq!(actual, expected);
    }
    Ok(())
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(48))]

    #[test]
    fn ripple_proptest_random_sequences_preserve_contiguity_overlays_index_and_undo_hash(
        steps in prop::collection::vec(step_strategy(), 1..=32)
    ) {
        let cfg = TimelineConfig::new(nz(1920), nz(1080), RationalRate::FPS_30, ColorSpaceId::Rec709, nz(48_000));
        let main_id = TrackId::try_new("t_main").expect("m");
        let ov_id = TrackId::try_new("t_ov").expect("ov");
        let ov_clip = match make_video("ov0", 4, 0, 1.0).expect("ov0") {
            TrackItem::Clip(c) => c.with_timing(sec(3), dur_sec(4)).expect("timing"),
            TrackItem::Gap(_) => unreachable!(),
        };
        let root = TimelineSnapshot::new(cfg)
            .add_track(main_id.clone(), TrackKind::Main, "Main").expect("m")
            .add_track(ov_id.clone(), TrackKind::Overlay, "Overlay").expect("ov")
            .insert_clip(&ov_id, ov_clip).expect("ins ov");
        let pre_ov = Arc::clone(root.track(&ov_id).expect("ov"));
        let root_hash = compute_doc_hash(&root).expect("hash");

        let mut history = TimelineHistory::try_new(root).expect("hist");
        let mut index = TimelineIntervalIndex::new();
        let mut committed = 0usize;

        for (seq, step) in steps.iter().enumerate() {
            let cur = history.committed_snapshot().clone();
            let Some(edit) = build_edit(&cur, &main_id, step, seq) else { continue; };
            let pre_items = cur.track(&main_id).expect("m").items();
            let pre_end = cur.track(&main_id).expect("m").end_flicks().as_i64();
            let (next, plan) = apply_ripple_edit(&cur, &edit).expect("apply");
            let post_items = next.track(&main_id).expect("m").items();
            let post_end = next.track(&main_id).expect("m").end_flicks().as_i64();

            prop_assert_eq!(plan.net_duration_delta_flicks(), post_end - pre_end);
            prop_assert_eq!(&pre_items[..plan.first_changed_index()], &post_items[..plan.first_changed_index()]);
            prop_assert!(Arc::ptr_eq(&pre_ov, next.track(&ov_id).expect("ov")));
            assert_contiguity_and_index(&next, &main_id, &mut index)?;

            if let Some(op) = compile_ripple_op(&cur, &edit).expect("compile") {
                let tx = Transaction::try_new(
                    TransactionId::try_new(&format!("tx_{seq}")).expect("tid"),
                    cur.snapshot_rev(),
                    vec![op],
                    TransactionProvenance::try_new(TransactionActor::Agent, "prop", None, None).expect("p"),
                ).expect("tx");
                history.commit_transaction(tx).expect("commit");
                committed += 1;
            }
        }

        let tip_hash = compute_doc_hash(history.committed_snapshot()).expect("tip");
        for _ in 0..committed {
            history.undo().expect("undo");
        }
        prop_assert_eq!(compute_doc_hash(history.committed_snapshot()).expect("root2"), root_hash);
        for _ in 0..committed {
            history.redo().expect("redo");
        }
        prop_assert_eq!(compute_doc_hash(history.committed_snapshot()).expect("tip2"), tip_hash);
    }
}
