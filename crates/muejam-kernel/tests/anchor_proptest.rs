mod common;

use muejam_kernel::anchor::{
    AnchorEval, apply_anchored_ripple_edit, build_content_anchor, compile_anchored_ripple_op,
    evaluate_anchor_start, parent_source_range,
};
use muejam_kernel::hash::compute_doc_hash;
use muejam_kernel::history::{
    TimelineHistory, Transaction, TransactionActor, TransactionId, TransactionProvenance, apply_ops,
};
use muejam_kernel::ripple::RippleEdit;
use muejam_kernel::{
    DurationFlicks, FLICKS_PER_SECOND, NonNegativeFlicks, OrphanAnchorPolicy, StoreError,
    TimelineSnapshot, TrackId, TrackItem,
};
use proptest::prelude::*;

use common::{
    anchor_of, anchor_to, base_snapshot, caption_clip, cid, dur_sec, flicks, image_clip, sec,
    start_of, vid_item, video_clip,
};

fn arb_speed() -> impl Strategy<Value = f64> {
    prop_oneof![
        (1u32..=1024).prop_map(|k| f64::from(k) / 16.0),
        (625u32..=640_000).prop_map(|k| f64::from(k) / 10_000.0),
        prop::sample::select(vec![
            1.0 / 3.0,
            2.0 / 3.0,
            0.3,
            0.4,
            1.2,
            1.0 / 7.0,
            3.0 / 7.0
        ]),
    ]
}

#[derive(Clone, Debug)]
enum RandomStep {
    Move {
        from_seed: usize,
        to_seed: usize,
    },
    Insert {
        idx_seed: usize,
        dur_s: i64,
        speed_idx: usize,
    },
    HeadTrim {
        item_seed: usize,
        trim_s: i64,
    },
    TailTrim {
        item_seed: usize,
        new_dur_s: i64,
    },
    Split {
        item_seed: usize,
        frac_pct: i64,
    },
    Delete {
        item_seed: usize,
    },
    ReplaceWithGap {
        item_seed: usize,
    },
}

fn arb_step() -> impl Strategy<Value = (RandomStep, bool)> {
    let step = prop_oneof![
        (0usize..8, 0usize..8).prop_map(|(f, t)| RandomStep::Move {
            from_seed: f,
            to_seed: t,
        }),
        (0usize..8, 1i64..6, 0usize..6).prop_map(|(i, d, s)| RandomStep::Insert {
            idx_seed: i,
            dur_s: d,
            speed_idx: s,
        }),
        (0usize..8, 1i64..4).prop_map(|(i, t)| RandomStep::HeadTrim {
            item_seed: i,
            trim_s: t,
        }),
        (0usize..8, 1i64..6).prop_map(|(i, d)| RandomStep::TailTrim {
            item_seed: i,
            new_dur_s: d,
        }),
        (0usize..8, 15i64..85).prop_map(|(i, p)| RandomStep::Split {
            item_seed: i,
            frac_pct: p,
        }),
        (0usize..8).prop_map(|i| RandomStep::Delete { item_seed: i }),
        (0usize..8).prop_map(|i| RandomStep::ReplaceWithGap { item_seed: i }),
    ];
    (step, any::<bool>())
}

fn build_initial_prop_timeline() -> Result<(TimelineSnapshot, TrackId), StoreError> {
    let (base, main_id, ov_id, cap_id) = base_snapshot()?;
    let c0 = video_clip("m0", sec(0), dur_sec(6), sec(2), 0.4, None)?;
    let c1 = video_clip("m1", sec(6), dur_sec(8), sec(4), 1.5, None)?;
    let c2 = video_clip("m2", sec(14), dur_sec(6), sec(0), 2.0, None)?;
    let a0 = build_content_anchor(&c0, sec(3)).map_err(|_| StoreError::TimeOverflow)?;
    let a1 = build_content_anchor(&c1, sec(10)).map_err(|_| StoreError::TimeOverflow)?;
    let a2 = build_content_anchor(&c2, sec(17)).map_err(|_| StoreError::TimeOverflow)?;
    let o0 = video_clip("o0", sec(3), dur_sec(4), sec(0), 1.0, Some(a0))?;
    let o1 = video_clip("o1", sec(10), dur_sec(4), sec(0), 1.0, Some(a1))?;
    let o2 = image_clip("o2", sec(17), dur_sec(2), Some(a2))?;
    let cap0 = caption_clip("cap0", sec(4), dur_sec(2), anchor_to("o0", sec(1))?)?;
    let cap1 = caption_clip("cap1", sec(11), dur_sec(2), anchor_to("o1", sec(1))?)?;
    let snap = base
        .insert_clip(&main_id, c0)?
        .insert_clip(&main_id, c1)?
        .insert_clip(&main_id, c2)?
        .insert_clip(&ov_id, o0)?
        .insert_clip(&ov_id, o1)?
        .insert_clip(&ov_id, o2)?
        .insert_clip(&cap_id, cap0)?
        .insert_clip(&cap_id, cap1)?;
    Ok((snap, main_id))
}

fn assert_all_anchors_exact_eq3(snap: &TimelineSnapshot) -> Result<(), String> {
    for track in snap.tracks() {
        for item in track.items() {
            let TrackItem::Clip(clip) = item else {
                continue;
            };
            let Some(anchor) = clip.anchor() else {
                continue;
            };
            let (_, parent_item) = snap
                .find_item(anchor.parent_clip_id())
                .ok_or_else(|| format!("dangling anchor on {}", clip.clip_id()))?;
            let parent = parent_item
                .as_clip()
                .ok_or_else(|| format!("gap parent on {}", clip.clip_id()))?;
            let eval = evaluate_anchor_start(parent, anchor.source_pts_flicks())
                .map_err(|e| e.to_string())?;
            let expected = AnchorEval::InSync {
                start_flicks: clip.start_flicks(),
            };
            if eval != expected {
                return Err(format!(
                    "clip {} out of Eq. 3 sync: {eval:?}",
                    clip.clip_id()
                ));
            }
        }
    }
    Ok(())
}

fn compile_head_trim(
    main_id: &TrackId,
    items: &[TrackItem],
    item_seed: usize,
    trim_s: i64,
) -> Option<RippleEdit> {
    let clip = items.get(item_seed % items.len().max(1))?.as_clip()?;
    let dur_s = clip.duration_flicks().as_i64() / FLICKS_PER_SECOND;
    let new_dur = (dur_s - trim_s).max(1);
    let delta_src = ((trim_s * FLICKS_PER_SECOND) as f64 * clip.speed().map_or(1.0, |s| s.as_f64()))
        .round() as i64;
    let src_in = clip.source_in_flicks()?.as_i64().checked_add(delta_src)?;
    Some(RippleEdit::TrimOrExtendItem {
        track_id: main_id.clone(),
        item_id: clip.clip_id().clone(),
        new_duration_flicks: dur_sec(new_dur),
        new_source_in_flicks: NonNegativeFlicks::try_new(src_in).ok(),
    })
}

fn compile_split(
    main_id: &TrackId,
    items: &[TrackItem],
    item_seed: usize,
    frac_pct: i64,
    seq: usize,
) -> Option<RippleEdit> {
    let item = items.get(item_seed % items.len().max(1))?;
    let off = (item.duration_flicks().as_i64() * frac_pct) / 100;
    if off <= 0 || off >= item.duration_flicks().as_i64() {
        return None;
    }
    let split_at = NonNegativeFlicks::try_new(item.start_flicks().as_i64() + off).ok()?;
    Some(RippleEdit::SplitItem {
        track_id: main_id.clone(),
        item_id: item.item_id().clone(),
        split_at_flicks: split_at,
        right_item_id: cid(&format!("spl_{seq}")).ok()?,
    })
}

fn compile_step(
    snap: &TimelineSnapshot,
    main_id: &TrackId,
    step: &RandomStep,
    seq: usize,
) -> Option<RippleEdit> {
    let speeds = [0.25, 0.4, 0.5, 1.0, 1.5, 2.0];
    let items = snap.track(main_id)?.items();
    match *step {
        RandomStep::Insert {
            idx_seed,
            dur_s,
            speed_idx,
        } => {
            let id = format!("ins_{seq}");
            let item =
                vid_item(&id, sec(0), dur_sec(dur_s), sec(0), speeds[speed_idx], None).ok()?;
            Some(RippleEdit::InsertAt {
                track_id: main_id.clone(),
                index: idx_seed % (items.len() + 1),
                item,
            })
        }
        RandomStep::Move { from_seed, to_seed } if items.len() >= 2 => Some(RippleEdit::MoveItem {
            track_id: main_id.clone(),
            item_id: items[from_seed % items.len()].item_id().clone(),
            target_index: to_seed % items.len(),
        }),
        RandomStep::Move { .. } => None,
        RandomStep::HeadTrim { item_seed, trim_s } => {
            compile_head_trim(main_id, items, item_seed, trim_s)
        }
        RandomStep::TailTrim {
            item_seed,
            new_dur_s,
        } => Some(RippleEdit::TrimOrExtendItem {
            track_id: main_id.clone(),
            item_id: items.get(item_seed % items.len().max(1))?.item_id().clone(),
            new_duration_flicks: dur_sec(new_dur_s),
            new_source_in_flicks: None,
        }),
        RandomStep::Split {
            item_seed,
            frac_pct,
        } => compile_split(main_id, items, item_seed, frac_pct, seq),
        RandomStep::Delete { item_seed } => Some(RippleEdit::DeleteItem {
            track_id: main_id.clone(),
            item_id: items.get(item_seed % items.len().max(1))?.item_id().clone(),
        }),
        RandomStep::ReplaceWithGap { item_seed } => {
            let clip = items.get(item_seed % items.len().max(1))?.as_clip()?;
            Some(RippleEdit::ReplaceClipWithGap {
                track_id: main_id.clone(),
                clip_id: clip.clip_id().clone(),
                gap_id: cid(&format!("gap_{seq}")).ok()?,
            })
        }
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(128))]

    #[test]
    fn anchor_proptest_eq3_roundtrip_across_all_speeds(
        start_s in 0i64..1_000,
        dur_s in 1i64..600,
        src_in_s in 0i64..1_000,
        speed in arb_speed(),
        offset_permille in 0i64..=1000,
    ) {
        let parent = video_clip("p", sec(start_s), dur_sec(dur_s), sec(src_in_s), speed, None)
            .expect("parent");
        let off = (parent.duration_flicks().as_i64() * offset_permille) / 1000;
        let tl = flicks(parent.start_flicks().as_i64() + off);
        let anchor = build_content_anchor(&parent, tl).expect("anchor");
        let eval = evaluate_anchor_start(&parent, anchor.source_pts_flicks()).expect("eval");
        let AnchorEval::InSync { start_flicks } = eval else {
            prop_assert!(false, "expected InSync, got {eval:?}");
            unreachable!();
        };
        let err = (start_flicks.as_i64() - tl.as_i64()).abs();
        if speed.to_bits() == 1.0_f64.to_bits() || speed >= 1.001 {
            prop_assert_eq!(err, 0);
        } else if speed > 1.0 {
            prop_assert!(err <= 1, "err={err} at speed={speed}");
        } else {
            let max_err = (0.5 / speed).ceil() as i64;
            prop_assert!(err <= max_err, "err={err} > max={max_err} at speed={speed}");
        }
    }

    #[test]
    fn anchor_proptest_out_of_range_trim_always_obeys_orphan_policy(
        dur_s in 6i64..30,
        src_in_s in 0i64..50,
        speed in arb_speed(),
        trim_head in any::<bool>(),
    ) {
        let (base, main_id, ov_id, _) = base_snapshot().expect("base");
        let p = video_clip("p", sec(0), dur_sec(dur_s), sec(src_in_s), speed, None).expect("p");
        let mid_tl = flicks(p.duration_flicks().as_i64() / 2);
        let anchor = build_content_anchor(&p, mid_tl).expect("a");
        let eval_init = evaluate_anchor_start(&p, anchor.source_pts_flicks()).expect("e");
        let AnchorEval::InSync { start_flicks: init_start } = eval_init else {
            prop_assert!(false, "expected initial InSync");
            unreachable!();
        };
        let ov = image_clip("ov", init_start, dur_sec(1), Some(anchor.clone())).expect("ov");
        let snap = base.insert_clip(&main_id, p.clone()).expect("ip").insert_clip(&ov_id, ov).expect("io");

        let range = parent_source_range(&p).expect("range");
        let edit = if trim_head {
            let new_in = flicks(anchor.source_pts_flicks().as_i64() + 1);
            RippleEdit::TrimOrExtendItem {
                track_id: main_id,
                item_id: cid("p").expect("p"),
                new_duration_flicks: dur_sec(1),
                new_source_in_flicks: Some(new_in),
            }
        } else {
            // Trim duration so new_source_out < anchor.source_pts_flicks.
            let target_pts = anchor.source_pts_flicks().as_i64();
            if target_pts <= range.source_in_flicks.as_i64() {
                return Ok(());
            }
            let max_dur_for_out = (((target_pts - range.source_in_flicks.as_i64() - 1) as f64)
                / speed)
                .floor() as i64;
            if max_dur_for_out < 1 {
                return Ok(());
            }
            RippleEdit::TrimOrExtendItem {
                track_id: main_id,
                item_id: cid("p").expect("p"),
                new_duration_flicks: DurationFlicks::try_new(max_dur_for_out).expect("d"),
                new_source_in_flicks: None,
            }
        };

        let (det, _) = apply_anchored_ripple_edit(&snap, &edit, OrphanAnchorPolicy::Detach).expect("det");
        prop_assert_eq!(anchor_of(&det, "ov").expect("a"), None);
        prop_assert_eq!(start_of(&det, "ov").expect("s"), init_start);

        let (cas, _) = apply_anchored_ripple_edit(&snap, &edit, OrphanAnchorPolicy::CascadeDelete).expect("cas");
        prop_assert!(cas.find_item(&cid("ov").expect("id")).is_none());
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(96))]

    #[test]
    fn anchor_proptest_random_edit_sequences_preserve_sync_and_blake3_undo(
        steps in prop::collection::vec(arb_step(), 4..10),
    ) {
        let (init, main_id) = build_initial_prop_timeline().expect("init");
        let mut hist = TimelineHistory::try_new(init).expect("hist");
        for (seq, (step, cascade)) in steps.iter().enumerate() {
            let policy = if *cascade {
                OrphanAnchorPolicy::CascadeDelete
            } else {
                OrphanAnchorPolicy::Detach
            };
            let Some(edit) = compile_step(hist.committed_snapshot(), &main_id, step, seq) else {
                continue;
            };
            let Ok(Some(op)) = compile_anchored_ripple_op(hist.committed_snapshot(), &edit, policy) else {
                continue;
            };
            let h_before = hist.committed_doc_hash();
            let tx_id = TransactionId::try_new(&format!("ptx-{seq}")).expect("tid");
            let prov = TransactionProvenance::try_new(TransactionActor::Human, "prop", None, None).expect("p");
            let tx = Transaction::try_new(tx_id, hist.committed_snapshot().snapshot_rev(), vec![op], prov).expect("tx");
            let _ = hist.commit_transaction(tx).expect("commit");
            let check = assert_all_anchors_exact_eq3(hist.committed_snapshot());
            prop_assert!(check.is_ok(), "sync check failed: {check:?}");

            let inv = hist.committed_entry().committed_tx().expect("tx").inverse_ops().to_vec();
            let (restored, _) = apply_ops(hist.committed_snapshot(), &inv).expect("inv");
            prop_assert_eq!(compute_doc_hash(&restored).expect("h"), h_before);
            prop_assert!(hist.undo().is_some());
            prop_assert_eq!(hist.committed_doc_hash(), h_before);
            prop_assert!(hist.redo().is_some());
        }
    }
}
