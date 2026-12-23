mod common;

use muejam_kernel::anchor::{
    AnchorError, AnchorEval, OrphanReason, build_content_anchor, evaluate_anchor_start,
    parent_source_range, source_pts_from_timeline_start,
};
use muejam_kernel::{
    ContentAnchor, FLICKS_PER_SECOND, NonNegativeFlicks, SpeedMultiplier, StoreError,
};

use common::{cid, dur_flicks, dur_sec, flicks, image_clip, sec, video_clip, visual_gen_clip};

#[test]
fn anchor_eval_eq3_2x_boundaries_and_orphans() {
    // 2.0x speed: start=10s, dur=10s, source_in=4s -> source_out=24s.
    let p2x = video_clip("p2x", sec(10), dur_sec(10), sec(4), 2.0, None).expect("p2x");
    let r2x = parent_source_range(&p2x).expect("range 2x");
    assert_eq!(r2x.source_in_flicks, sec(4));
    assert_eq!(r2x.source_out_flicks, sec(24));
    assert_eq!(r2x.speed, SpeedMultiplier::try_new(2.0).expect("2x"));

    assert_eq!(
        evaluate_anchor_start(&p2x, sec(4)).expect("in"),
        AnchorEval::InSync {
            start_flicks: sec(10)
        }
    );
    assert_eq!(
        evaluate_anchor_start(&p2x, sec(10)).expect("mid"),
        AnchorEval::InSync {
            start_flicks: sec(13)
        }
    );
    assert_eq!(
        evaluate_anchor_start(&p2x, sec(24)).expect("out"),
        AnchorEval::InSync {
            start_flicks: sec(20)
        }
    );
    assert_eq!(
        evaluate_anchor_start(&p2x, sec(3)).expect("below"),
        AnchorEval::Orphaned {
            reason: OrphanReason::OutOfSourceRange {
                source_pts_flicks: sec(3),
                source_in_flicks: sec(4),
                source_out_flicks: sec(24),
            }
        }
    );
    assert_eq!(
        evaluate_anchor_start(&p2x, sec(25)).expect("above"),
        AnchorEval::Orphaned {
            reason: OrphanReason::OutOfSourceRange {
                source_pts_flicks: sec(25),
                source_in_flicks: sec(4),
                source_out_flicks: sec(24),
            }
        }
    );
}

#[test]
fn anchor_eval_eq3_unit_half_and_non_dyadic_speeds() {
    // 1.0x exact integer path.
    let p1x = video_clip("p1x", sec(3), dur_sec(5), sec(7), 1.0, None).expect("p1x");
    assert_eq!(
        evaluate_anchor_start(&p1x, flicks(7 * FLICKS_PER_SECOND + 123_456)).expect("1x"),
        AnchorEval::InSync {
            start_flicks: flicks(3 * FLICKS_PER_SECOND + 123_456)
        }
    );

    // 0.5x half speed: dur=6s, src_in=2s -> src_out=5s.
    let p_half = video_clip("ph", sec(1), dur_sec(6), sec(2), 0.5, None).expect("ph");
    assert_eq!(
        parent_source_range(&p_half).expect("rh").source_out_flicks,
        sec(5)
    );
    assert_eq!(
        evaluate_anchor_start(&p_half, sec(4)).expect("half mid"),
        AnchorEval::InSync {
            start_flicks: sec(5)
        }
    );

    // 1.5x non-dyadic speed: dur=4s, src_in=1s -> src_out=7s, s_pts=4s -> start + 2s.
    let p15 = video_clip("p15", sec(2), dur_sec(4), sec(1), 1.5, None).expect("p15");
    assert_eq!(
        parent_source_range(&p15).expect("r15").source_out_flicks,
        sec(7)
    );
    assert_eq!(
        evaluate_anchor_start(&p15, sec(4)).expect("1.5x mid"),
        AnchorEval::InSync {
            start_flicks: sec(4)
        }
    );
}

#[test]
fn anchor_eval_slow_speed_boundary_clamp_and_overflow_guards() {
    // Review Focus #1: d_k=10 flicks, v_k=0.0625 -> source_span=round(0.625)=1, source_out=src_in+1.
    // Raw (1 / 0.0625) = 16 > d_k = 10; offset clamps to d_k so start_flicks == parent.end_flicks().
    let slow = video_clip(
        "slow",
        flicks(100),
        dur_flicks(10),
        flicks(50),
        0.0625,
        None,
    )
    .expect("s");
    let sr = parent_source_range(&slow).expect("sr");
    assert_eq!(sr.source_in_flicks, flicks(50));
    assert_eq!(sr.source_out_flicks, flicks(51));
    assert_eq!(
        evaluate_anchor_start(&slow, flicks(51)).expect("clamped"),
        AnchorEval::InSync {
            start_flicks: slow.end_flicks()
        }
    );

    // d_k=1 flick, v_k=0.0625 -> source_span=0 -> [50, 50], s_pts=50 -> start_flicks == start.
    let tiny = video_clip("tiny", flicks(100), dur_flicks(1), flicks(50), 0.0625, None).expect("t");
    let tr = parent_source_range(&tiny).expect("tr");
    assert_eq!(tr.source_out_flicks, flicks(50));
    assert_eq!(
        evaluate_anchor_start(&tiny, flicks(50)).expect("tiny in"),
        AnchorEval::InSync {
            start_flicks: flicks(100)
        }
    );

    // Overflow guard: dur = i64::MAX / 4, speed = 64.0 -> TimeOverflow (no f64->i64 saturation).
    let huge = video_clip(
        "huge",
        NonNegativeFlicks::ZERO,
        dur_flicks(i64::MAX / 4),
        NonNegativeFlicks::ZERO,
        64.0,
        None,
    )
    .expect("huge");
    assert_eq!(
        parent_source_range(&huge),
        Err(AnchorError::Store(StoreError::TimeOverflow))
    );
    assert_eq!(
        evaluate_anchor_start(&huge, NonNegativeFlicks::ZERO),
        Err(AnchorError::Store(StoreError::TimeOverflow))
    );

    // Extreme i64::MAX duration at 0.0625x clamps cleanly to parent.end_flicks() at source_out.
    let max_slow = video_clip(
        "max_slow",
        NonNegativeFlicks::ZERO,
        dur_flicks(i64::MAX),
        NonNegativeFlicks::ZERO,
        0.0625,
        None,
    )
    .expect("ms");
    let ms_range = parent_source_range(&max_slow).expect("msr");
    assert_eq!(
        evaluate_anchor_start(&max_slow, ms_range.source_out_flicks).expect("clamped max"),
        AnchorEval::InSync {
            start_flicks: max_slow.end_flicks()
        }
    );
}

#[test]
fn anchor_eval_non_time_based_parent_clips() {
    // Review Focus #3: Image and VisualGenerator parents default to t_in=0, t_out=dur, v=1.0.
    let img = image_clip("img1", sec(5), dur_sec(4), None).expect("img");
    let ir = parent_source_range(&img).expect("ir");
    assert_eq!(ir.source_in_flicks, NonNegativeFlicks::ZERO);
    assert_eq!(ir.source_out_flicks, sec(4));
    assert_eq!(ir.speed, SpeedMultiplier::ONE);
    assert_eq!(
        evaluate_anchor_start(&img, sec(0)).expect("img 0"),
        AnchorEval::InSync {
            start_flicks: sec(5)
        }
    );
    assert_eq!(
        evaluate_anchor_start(&img, sec(2)).expect("img 2"),
        AnchorEval::InSync {
            start_flicks: sec(7)
        }
    );
    assert_eq!(
        evaluate_anchor_start(&img, sec(4)).expect("img 4"),
        AnchorEval::InSync {
            start_flicks: sec(9)
        }
    );
    assert_eq!(
        evaluate_anchor_start(&img, sec(5)).expect("img 5"),
        AnchorEval::Orphaned {
            reason: OrphanReason::OutOfSourceRange {
                source_pts_flicks: sec(5),
                source_in_flicks: NonNegativeFlicks::ZERO,
                source_out_flicks: sec(4),
            }
        }
    );

    let gen_clip = visual_gen_clip("gen1", sec(2), dur_sec(3), None).expect("gen");
    assert_eq!(
        evaluate_anchor_start(&gen_clip, sec(1)).expect("gen 1"),
        AnchorEval::InSync {
            start_flicks: sec(3)
        }
    );
}

#[test]
fn anchor_source_pts_inverse_and_builder() {
    // start=10s, dur=6s, src_in=3s, speed=2.0 -> end=16s, src_out=15s.
    let parent = video_clip("p", sec(10), dur_sec(6), sec(3), 2.0, None).expect("p");
    let mid_tl = flicks(12 * FLICKS_PER_SECOND + FLICKS_PER_SECOND / 2); // 12.5s
    let s_pts = source_pts_from_timeline_start(&parent, mid_tl).expect("s_pts");
    assert_eq!(s_pts, sec(8));

    let anchor = build_content_anchor(&parent, mid_tl).expect("anchor");
    assert_eq!(anchor, ContentAnchor::new(cid("p").expect("id"), sec(8)));
    assert_eq!(
        evaluate_anchor_start(&parent, anchor.source_pts_flicks()).expect("roundtrip"),
        AnchorEval::InSync {
            start_flicks: mid_tl
        }
    );

    // Out-of-bounds timeline timestamps rejected.
    assert_eq!(
        source_pts_from_timeline_start(&parent, sec(9)),
        Err(AnchorError::TimelinePointOutsideParent)
    );
    assert_eq!(
        source_pts_from_timeline_start(&parent, sec(17)),
        Err(AnchorError::TimelinePointOutsideParent)
    );
}
