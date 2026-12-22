#![forbid(unsafe_code)]
#![cfg_attr(not(test), deny(clippy::panic))]

pub mod model;
pub mod spatial;
pub mod store;
pub mod time;

pub use model::{
    AssetSha256, AudioGeneratorPayload, AudioPayload, AudioStemRole, CaptionGeneratorPayload,
    CaptionPayload, Clip, ClipId, ColorSpaceId, ContentAnchor, FitMode, GainLinear, Gap,
    GeneratorPayload, ImagePayload, MAX_ANCHOR_DEPTH, MAX_CAPTION_TEXT_BYTES, MAX_CLIPS_PER_TRACK,
    MAX_GAIN_LINEAR, MAX_ID_LEN_BYTES, MAX_NAME_LEN_BYTES, MAX_SPEED_MULTIPLIER, MAX_TOTAL_CLIPS,
    MAX_TRACKS, MIN_SPEED_MULTIPLIER, MediaKind, MediaPayload, OrphanAnchorPolicy,
    SpatialTransform, SpatialTransformSpec, SpeedMultiplier, StoreError, TimelineConfig, Track,
    TrackId, TrackItem, TrackKind, VectorPayload, VideoPayload, VideoPayloadSpec,
    VisualGeneratorPayload,
};
pub use spatial::{
    AffineMat3, CanvasDimensions, CanvasRect, EvaluatedSpatialPlan, MasterDimensions,
    OrthogonalRotation, PixelAspectRatio, Point2D, SpatialError, bake_master_dimensions,
    compute_fit_scale, evaluate_clip_spatial, evaluate_clip_spatial_with_caption_box,
    evaluate_spatial_plan,
};
pub use store::TimelineSnapshot;
pub use time::{
    DurationFlicks, FLICKS_PER_MILLISECOND, FLICKS_PER_SECOND, Flicks, MAX_JS_INT53, MIN_JS_INT53,
    NonNegativeFlicks, RationalRate, TimeError, Timecode,
};
