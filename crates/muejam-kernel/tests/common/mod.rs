#![allow(dead_code)]

use std::num::NonZeroU32;

use muejam_kernel::model::{
    AssetSha256, AudioPayload, AudioStemRole, CaptionPayload, Clip, ClipId, ColorSpaceId,
    ContentAnchor, FitMode, GainLinear, Gap, GeneratorPayload, ImagePayload, MediaPayload,
    SpatialTransform, SpatialTransformSpec, SpeedMultiplier, StoreError, TimelineConfig, TrackId,
    TrackItem, TrackKind, VideoPayload, VideoPayloadSpec, VisualGeneratorPayload,
};
use muejam_kernel::store::TimelineSnapshot;
use muejam_kernel::{DurationFlicks, FLICKS_PER_SECOND, NonNegativeFlicks, RationalRate};

pub const VALID_SHA: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

pub fn nz(v: u32) -> NonZeroU32 {
    NonZeroU32::new(v).unwrap_or(NonZeroU32::MIN)
}

pub fn sec(n: i64) -> NonNegativeFlicks {
    NonNegativeFlicks::try_new(n * FLICKS_PER_SECOND).unwrap_or(NonNegativeFlicks::ZERO)
}

pub fn flicks(n: i64) -> NonNegativeFlicks {
    NonNegativeFlicks::try_new(n).unwrap_or(NonNegativeFlicks::ZERO)
}

pub fn dur_sec(n: i64) -> DurationFlicks {
    DurationFlicks::try_new(n * FLICKS_PER_SECOND).unwrap_or(DurationFlicks::MIN)
}

pub fn dur_flicks(n: i64) -> DurationFlicks {
    DurationFlicks::try_new(n).unwrap_or(DurationFlicks::MIN)
}

pub fn cid(raw: &str) -> Result<ClipId, StoreError> {
    ClipId::try_new(raw)
}

pub fn tid(raw: &str) -> Result<TrackId, StoreError> {
    TrackId::try_new(raw)
}

pub fn anchor_to(
    parent_id: &str,
    source_pts: NonNegativeFlicks,
) -> Result<Option<ContentAnchor>, StoreError> {
    Ok(Some(ContentAnchor::new(cid(parent_id)?, source_pts)))
}

pub fn start_of(snap: &TimelineSnapshot, id: &str) -> Result<NonNegativeFlicks, StoreError> {
    let (_, item) = snap.find_item(&cid(id)?).ok_or(StoreError::ItemNotFound)?;
    Ok(item.start_flicks())
}

pub fn anchor_of(snap: &TimelineSnapshot, id: &str) -> Result<Option<ContentAnchor>, StoreError> {
    let (_, item) = snap.find_item(&cid(id)?).ok_or(StoreError::ItemNotFound)?;
    let clip = item.as_clip().ok_or(StoreError::ExpectedClipFoundGap)?;
    Ok(clip.anchor().cloned())
}

pub fn vid_item(
    id: &str,
    start: NonNegativeFlicks,
    dur: DurationFlicks,
    src_in: NonNegativeFlicks,
    speed: f64,
    anchor: Option<ContentAnchor>,
) -> Result<TrackItem, StoreError> {
    Ok(TrackItem::Clip(video_clip(
        id, start, dur, src_in, speed, anchor,
    )?))
}

pub fn img_item(
    id: &str,
    start: NonNegativeFlicks,
    dur: DurationFlicks,
    anchor: Option<ContentAnchor>,
) -> Result<TrackItem, StoreError> {
    Ok(TrackItem::Clip(image_clip(id, start, dur, anchor)?))
}

pub fn video_clip(
    id: &str,
    start: NonNegativeFlicks,
    dur: DurationFlicks,
    src_in: NonNegativeFlicks,
    speed: f64,
    anchor: Option<ContentAnchor>,
) -> Result<Clip, StoreError> {
    let payload = MediaPayload::Video(VideoPayload::new(VideoPayloadSpec {
        asset_sha256: AssetSha256::try_new(VALID_SHA)?,
        master_width_px: nz(1920),
        master_height_px: nz(1080),
        color_space: ColorSpaceId::Rec709,
        source_in_flicks: src_in,
        speed: SpeedMultiplier::try_new(speed)?,
        transform: SpatialTransform::identity(),
        has_embedded_audio: true,
        gain_linear: GainLinear::UNITY,
        audio_muted: false,
    }));
    Clip::try_new(cid(id)?, start, dur, payload, anchor)
}

pub fn image_clip(
    id: &str,
    start: NonNegativeFlicks,
    dur: DurationFlicks,
    anchor: Option<ContentAnchor>,
) -> Result<Clip, StoreError> {
    let payload = MediaPayload::Image(ImagePayload::new(
        AssetSha256::try_new(VALID_SHA)?,
        nz(1920),
        nz(1080),
        ColorSpaceId::Rec709,
        SpatialTransform::identity(),
    ));
    Clip::try_new(cid(id)?, start, dur, payload, anchor)
}

pub fn visual_gen_clip(
    id: &str,
    start: NonNegativeFlicks,
    dur: DurationFlicks,
    anchor: Option<ContentAnchor>,
) -> Result<Clip, StoreError> {
    let payload =
        MediaPayload::Generator(GeneratorPayload::Visual(VisualGeneratorPayload::try_new(
            Some("gen:tx1:0"),
            "b-roll placeholder",
            nz(1920),
            nz(1080),
            SpatialTransform::identity(),
        )?));
    Clip::try_new(cid(id)?, start, dur, payload, anchor)
}

pub fn audio_clip(
    id: &str,
    start: NonNegativeFlicks,
    dur: DurationFlicks,
    src_in: NonNegativeFlicks,
    speed: f64,
    anchor: Option<ContentAnchor>,
) -> Result<Clip, StoreError> {
    let payload = MediaPayload::Audio(AudioPayload::new(
        AssetSha256::try_new(VALID_SHA)?,
        nz(48_000),
        src_in,
        SpeedMultiplier::try_new(speed)?,
        GainLinear::UNITY,
        AudioStemRole::Voice,
    ));
    Clip::try_new(cid(id)?, start, dur, payload, anchor)
}

pub fn caption_clip(
    id: &str,
    start: NonNegativeFlicks,
    dur: DurationFlicks,
    anchor: Option<ContentAnchor>,
) -> Result<Clip, StoreError> {
    let tf = SpatialTransform::try_new(SpatialTransformSpec {
        fit_mode: FitMode::Native,
        ..SpatialTransformSpec::identity()
    })?;
    let payload = MediaPayload::Caption(CaptionPayload::try_new("hello world", "Inter", 48.0, tf)?);
    Clip::try_new(cid(id)?, start, dur, payload, anchor)
}

pub fn gap_item(
    id: &str,
    start: NonNegativeFlicks,
    dur: DurationFlicks,
) -> Result<TrackItem, StoreError> {
    Ok(TrackItem::Gap(Gap::try_new(cid(id)?, start, dur)?))
}

pub fn base_config() -> TimelineConfig {
    TimelineConfig::new(
        nz(1920),
        nz(1080),
        RationalRate::FPS_30,
        ColorSpaceId::Rec709,
        nz(48_000),
    )
}

pub fn base_snapshot() -> Result<(TimelineSnapshot, TrackId, TrackId, TrackId), StoreError> {
    let main_id = tid("t_main")?;
    let ov_id = tid("t_ov")?;
    let cap_id = tid("t_cap")?;
    let snap = TimelineSnapshot::new(base_config())
        .add_track(main_id.clone(), TrackKind::Main, "Main")?
        .add_track(ov_id.clone(), TrackKind::Overlay, "Overlay")?
        .add_track(cap_id.clone(), TrackKind::Caption, "Captions")?;
    Ok((snap, main_id, ov_id, cap_id))
}
