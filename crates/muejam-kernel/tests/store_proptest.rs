use std::collections::HashSet;
use std::num::NonZeroU32;
use std::sync::Arc;

use muejam_kernel::model::{
    AssetSha256, Clip, ClipId, ColorSpaceId, ContentAnchor, Gap, ImagePayload, MediaPayload,
    SpatialTransform, TimelineConfig, TrackId, TrackItem, TrackKind,
};
use muejam_kernel::store::TimelineSnapshot;
use muejam_kernel::{
    DurationFlicks, FLICKS_PER_SECOND, NonNegativeFlicks, RationalRate, StoreError,
};
use proptest::prelude::*;

const VALID_SHA: &str = "1111111111111111111111111111111111111111111111111111111111111111";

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
enum Op {
    AppendMainClip(u16),
    AppendMainGap(u16),
    InsertOverlayClip {
        start_s: u16,
        dur_s: u16,
        anchor_last_main: bool,
    },
    RemoveMainTail,
    ReplaceMainClipWithGap(usize),
}

fn op_strategy() -> impl Strategy<Value = Op> {
    prop_oneof![
        (1u16..20).prop_map(Op::AppendMainClip),
        (1u16..10).prop_map(Op::AppendMainGap),
        (0u16..80, 1u16..20, any::<bool>()).prop_map(|(start_s, dur_s, anchor_last_main)| {
            Op::InsertOverlayClip {
                start_s,
                dur_s,
                anchor_last_main,
            }
        }),
        Just(Op::RemoveMainTail),
        (0usize..8).prop_map(Op::ReplaceMainClipWithGap),
    ]
}

fn assert_snapshot_invariants(snap: &TimelineSnapshot) -> Result<(), String> {
    let mut seen_ids = HashSet::new();
    let mut counted = 0usize;
    let mut max_end = NonNegativeFlicks::ZERO;

    for track in snap.tracks() {
        counted += track.len();
        let mut expected_main_start = NonNegativeFlicks::ZERO;
        let mut computed_end = NonNegativeFlicks::ZERO;
        for (idx, item) in track.items().iter().enumerate() {
            if !seen_ids.insert(item.item_id().as_str()) {
                return Err(format!("duplicate id {}", item.item_id()));
            }
            if item.end_flicks() > computed_end {
                computed_end = item.end_flicks();
            }
            if track.kind() == TrackKind::Main {
                if item.start_flicks() != expected_main_start {
                    return Err("main track not contiguous".to_owned());
                }
                expected_main_start = item.end_flicks();
            } else if idx > 0 {
                let prev = &track.items()[idx - 1];
                let ordered = (prev.start_flicks(), prev.item_id().as_str())
                    <= (item.start_flicks(), item.item_id().as_str());
                if !ordered {
                    return Err("non-main track not canonically sorted".to_owned());
                }
            }
        }
        if track.end_flicks() != computed_end {
            return Err("cached track end_flicks mismatch".to_owned());
        }
        if computed_end > max_end {
            max_end = computed_end;
        }
    }
    if counted != snap.total_item_count() {
        return Err("total_item_count mismatch".to_owned());
    }
    if snap.duration_flicks() != max_end {
        return Err("snapshot duration_flicks mismatch".to_owned());
    }
    Ok(())
}

fn insert_overlay_step(
    snap: &TimelineSnapshot,
    ov_id: &TrackId,
    seq: usize,
    start_s: u16,
    dur_s: u16,
    anchor_last_main: bool,
    payload: &MediaPayload,
) -> Result<TimelineSnapshot, StoreError> {
    let start = NonNegativeFlicks::try_new(i64::from(start_s) * FLICKS_PER_SECOND)
        .map_err(|_| StoreError::TimeOverflow)?;
    let dur = DurationFlicks::try_new(i64::from(dur_s) * FLICKS_PER_SECOND)
        .map_err(|_| StoreError::TimeOverflow)?;
    let anchor = if anchor_last_main {
        snap.main_track()
            .and_then(|t| t.items().iter().rev().find_map(TrackItem::as_clip))
            .map(|c| ContentAnchor::new(c.clip_id().clone(), NonNegativeFlicks::ZERO))
    } else {
        None
    };
    let clip = Clip::try_new(
        ClipId::try_new(&format!("o-{seq}"))?,
        start,
        dur,
        payload.clone(),
        anchor,
    )?;
    snap.insert_clip(ov_id, clip)
}

fn step_op(
    snap: &TimelineSnapshot,
    op: &Op,
    seq: usize,
    main_id: &TrackId,
    ov_id: &TrackId,
    payload: &MediaPayload,
) -> Result<TimelineSnapshot, StoreError> {
    let main_end = snap
        .track(main_id)
        .map_or(NonNegativeFlicks::ZERO, |t| t.end_flicks());
    match *op {
        Op::AppendMainClip(d) => {
            let dur = DurationFlicks::try_new(i64::from(d) * FLICKS_PER_SECOND)
                .map_err(|_| StoreError::TimeOverflow)?;
            let clip = Clip::try_new(
                ClipId::try_new(&format!("m-{seq}"))?,
                main_end,
                dur,
                payload.clone(),
                None,
            )?;
            snap.insert_clip(main_id, clip)
        }
        Op::AppendMainGap(d) => {
            let dur = DurationFlicks::try_new(i64::from(d) * FLICKS_PER_SECOND)
                .map_err(|_| StoreError::TimeOverflow)?;
            let gap = Gap::try_new(ClipId::try_new(&format!("g-{seq}"))?, main_end, dur)?;
            snap.insert_gap(main_id, gap)
        }
        Op::InsertOverlayClip {
            start_s,
            dur_s,
            anchor_last_main,
        } => insert_overlay_step(snap, ov_id, seq, start_s, dur_s, anchor_last_main, payload),
        Op::RemoveMainTail => {
            let last_id = snap
                .main_track()
                .and_then(|t| t.items().last())
                .map(|item| item.item_id().clone())
                .ok_or(StoreError::ItemNotFound)?;
            snap.remove_item(main_id, &last_id)
        }
        Op::ReplaceMainClipWithGap(idx) => {
            let target_id = snap
                .main_track()
                .and_then(|t| t.items().get(idx))
                .map(|item| item.item_id().clone())
                .ok_or(StoreError::ItemNotFound)?;
            snap.replace_item_with_gap(main_id, &target_id, ClipId::try_new(&format!("rg-{seq}"))?)
        }
    }
}

proptest! {
    #[test]
    fn store_proptest_randomized_mutations_preserve_invariants_and_sharing(
        ops in prop::collection::vec(op_strategy(), 1..40)
    ) {
        let main_id = TrackId::try_new("main").expect("main");
        let ov_id = TrackId::try_new("ov").expect("ov");
        let audio_id = TrackId::try_new("aud").expect("aud");
        let payload = img_payload().expect("img");

        let mut snap = TimelineSnapshot::new(test_config())
            .add_track(main_id.clone(), TrackKind::Main, "Main")
            .expect("main")
            .add_track(ov_id.clone(), TrackKind::Overlay, "Ov")
            .expect("ov")
            .add_track(audio_id.clone(), TrackKind::Audio, "Aud")
            .expect("aud");
        let untouched_audio = Arc::clone(snap.track(&audio_id).expect("aud"));

        for (seq, op) in ops.iter().enumerate() {
            if let Ok(next) = step_op(&snap, op, seq, &main_id, &ov_id, &payload) {
                snap = next;
            }
            prop_assert!(assert_snapshot_invariants(&snap).is_ok());
            prop_assert!(Arc::ptr_eq(&untouched_audio, snap.track(&audio_id).expect("aud")));
        }
    }
}
