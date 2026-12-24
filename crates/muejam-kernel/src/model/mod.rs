pub mod creative;
pub mod error;
pub mod generator;
pub mod ids;
pub mod item;
pub mod media;
pub mod media_payload;
pub mod transform;

pub use creative::{
    ClipCreativeMeta, ClipEffect, ClipKeyframe, ClipTransition, KeyframeEasing, KeyframeProperty,
    MAX_CLIP_EFFECTS, MAX_CLIP_KEYFRAMES, TransitionKind,
};
pub use error::StoreError;
pub use generator::{
    AudioGeneratorPayload, CaptionGeneratorPayload, GeneratorPayload, VisualGeneratorPayload,
};
pub use ids::{
    AssetSha256, ClipId, GainLinear, MAX_CAPTION_TEXT_BYTES, MAX_GAIN_LINEAR, MAX_ID_LEN_BYTES,
    MAX_NAME_LEN_BYTES, MAX_SPEED_MULTIPLIER, MIN_SPEED_MULTIPLIER, SpeedMultiplier, TrackId,
};
pub use item::{Clip, Gap, Track, TrackItem};
pub use media::{
    AudioPayload, AudioStemRole, CaptionPayload, ColorSpaceId, FitMode, ImagePayload, MediaKind,
    OrphanAnchorPolicy, TrackKind, VectorPayload, VideoPayload, VideoPayloadSpec,
};
pub use media_payload::MediaPayload;
pub use transform::{ContentAnchor, SpatialTransform, SpatialTransformSpec, TimelineConfig};

/// Maximum tracks permitted in a single timeline (`crates/AGENTS.md` Rule 3).
pub const MAX_TRACKS: usize = 64;

/// Maximum items (clips + gaps) permitted on a single track (matches `T-003`/`T-004` `N = 10,000` SLA).
pub const MAX_CLIPS_PER_TRACK: usize = 10_000;

/// Maximum total items (clips + gaps) across all tracks in a timeline.
pub const MAX_TOTAL_CLIPS: usize = 50_000;

/// Maximum iterative hops allowed in a `ContentAnchor` chain (`A -> B` is depth `1`, zero recursion).
pub const MAX_ANCHOR_DEPTH: usize = 4;
