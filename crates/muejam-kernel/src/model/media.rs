use std::num::NonZeroU32;
use std::sync::Arc;

use crate::time::NonNegativeFlicks;

use super::error::StoreError;
use super::ids::{
    AssetSha256, GainLinear, SpeedMultiplier, canonicalize_finite_f32, validate_bounded_name,
    validate_caption_text,
};
use super::transform::SpatialTransform;

/// Timeline track role (`SRS §3.2`).
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub enum TrackKind {
    Main,
    Overlay,
    Audio,
    Caption,
}

/// Coarse discriminated media kind (`REQ-TIM-06`).
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub enum MediaKind {
    Video,
    Image,
    Audio,
    Vector,
    Caption,
    Generator,
}

impl MediaKind {
    /// Coarse track compatibility check (see `MediaPayload::is_allowed_on_track` for channel-exact generator checks).
    #[must_use]
    pub const fn is_allowed_on_track(self, track_kind: TrackKind) -> bool {
        matches!(
            (track_kind, self),
            (
                TrackKind::Main | TrackKind::Overlay,
                Self::Video | Self::Image | Self::Vector | Self::Generator,
            ) | (TrackKind::Audio, Self::Audio | Self::Generator)
                | (TrackKind::Caption, Self::Caption | Self::Generator)
        )
    }
}

/// Proxy-invariant fit policy (`Eq. 2`).
#[derive(Copy, Clone, Debug, Default, Eq, PartialEq, Hash)]
pub enum FitMode {
    #[default]
    Contain,
    Cover,
    Native,
}

/// Working color space identifier (`REQ-DATA-03`).
#[derive(Copy, Clone, Debug, Default, Eq, PartialEq, Hash)]
pub enum ColorSpaceId {
    #[default]
    Rec709,
    Bt2020Pq,
    Bt2020Hlg,
}

/// Orphan-anchor behavior when parent clip is deleted or trimmed past `source_pts_flicks` (`Eq. 3`).
#[derive(Copy, Clone, Debug, Default, Eq, PartialEq, Hash)]
pub enum OrphanAnchorPolicy {
    #[default]
    Detach,
    CascadeDelete,
}

/// Audio stem role aligned with `T-015` Eq. (4) soft-knee ducking.
#[derive(Copy, Clone, Debug, Default, Eq, PartialEq, Hash)]
pub enum AudioStemRole {
    Voice,
    Music,
    #[default]
    Other,
}

/// Plain construction descriptor for `VideoPayload` (keeps `VideoPayload` fields private without >7 args).
#[derive(Clone, Debug, PartialEq)]
pub struct VideoPayloadSpec {
    pub asset_sha256: AssetSha256,
    pub master_width_px: NonZeroU32,
    pub master_height_px: NonZeroU32,
    pub color_space: ColorSpaceId,
    pub source_in_flicks: NonNegativeFlicks,
    pub speed: SpeedMultiplier,
    pub transform: SpatialTransform,
    pub has_embedded_audio: bool,
    pub gain_linear: GainLinear,
    pub audio_muted: bool,
}

/// Validated video clip payload.
#[derive(Clone, Debug, PartialEq)]
pub struct VideoPayload {
    asset_sha256: AssetSha256,
    master_width_px: NonZeroU32,
    master_height_px: NonZeroU32,
    color_space: ColorSpaceId,
    source_in_flicks: NonNegativeFlicks,
    speed: SpeedMultiplier,
    transform: SpatialTransform,
    has_embedded_audio: bool,
    gain_linear: GainLinear,
    audio_muted: bool,
}

impl VideoPayload {
    #[must_use]
    pub fn new(spec: VideoPayloadSpec) -> Self {
        Self {
            asset_sha256: spec.asset_sha256,
            master_width_px: spec.master_width_px,
            master_height_px: spec.master_height_px,
            color_space: spec.color_space,
            source_in_flicks: spec.source_in_flicks,
            speed: spec.speed,
            transform: spec.transform,
            has_embedded_audio: spec.has_embedded_audio,
            gain_linear: spec.gain_linear,
            audio_muted: spec.audio_muted,
        }
    }

    #[must_use]
    pub fn asset_sha256(&self) -> &AssetSha256 {
        &self.asset_sha256
    }

    #[must_use]
    pub const fn master_width_px(&self) -> NonZeroU32 {
        self.master_width_px
    }

    #[must_use]
    pub const fn master_height_px(&self) -> NonZeroU32 {
        self.master_height_px
    }

    #[must_use]
    pub const fn color_space(&self) -> ColorSpaceId {
        self.color_space
    }

    #[must_use]
    pub const fn source_in_flicks(&self) -> NonNegativeFlicks {
        self.source_in_flicks
    }

    #[must_use]
    pub const fn speed(&self) -> SpeedMultiplier {
        self.speed
    }

    #[must_use]
    pub const fn transform(&self) -> &SpatialTransform {
        &self.transform
    }

    #[must_use]
    pub const fn has_embedded_audio(&self) -> bool {
        self.has_embedded_audio
    }

    #[must_use]
    pub const fn gain_linear(&self) -> GainLinear {
        self.gain_linear
    }

    #[must_use]
    pub const fn audio_muted(&self) -> bool {
        self.audio_muted
    }
}

/// Validated still image payload (no source_in / speed / audio fields).
#[derive(Clone, Debug, PartialEq)]
pub struct ImagePayload {
    asset_sha256: AssetSha256,
    master_width_px: NonZeroU32,
    master_height_px: NonZeroU32,
    color_space: ColorSpaceId,
    transform: SpatialTransform,
}

impl ImagePayload {
    #[must_use]
    pub fn new(
        asset_sha256: AssetSha256,
        master_width_px: NonZeroU32,
        master_height_px: NonZeroU32,
        color_space: ColorSpaceId,
        transform: SpatialTransform,
    ) -> Self {
        Self {
            asset_sha256,
            master_width_px,
            master_height_px,
            color_space,
            transform,
        }
    }

    #[must_use]
    pub fn asset_sha256(&self) -> &AssetSha256 {
        &self.asset_sha256
    }

    #[must_use]
    pub const fn master_width_px(&self) -> NonZeroU32 {
        self.master_width_px
    }

    #[must_use]
    pub const fn master_height_px(&self) -> NonZeroU32 {
        self.master_height_px
    }

    #[must_use]
    pub const fn color_space(&self) -> ColorSpaceId {
        self.color_space
    }

    #[must_use]
    pub const fn transform(&self) -> &SpatialTransform {
        &self.transform
    }
}

/// Validated audio stem payload (no visual transform fields).
#[derive(Clone, Debug, PartialEq)]
pub struct AudioPayload {
    asset_sha256: AssetSha256,
    sample_rate_hz: NonZeroU32,
    source_in_flicks: NonNegativeFlicks,
    speed: SpeedMultiplier,
    gain_linear: GainLinear,
    role: AudioStemRole,
}

impl AudioPayload {
    #[must_use]
    pub fn new(
        asset_sha256: AssetSha256,
        sample_rate_hz: NonZeroU32,
        source_in_flicks: NonNegativeFlicks,
        speed: SpeedMultiplier,
        gain_linear: GainLinear,
        role: AudioStemRole,
    ) -> Self {
        Self {
            asset_sha256,
            sample_rate_hz,
            source_in_flicks,
            speed,
            gain_linear,
            role,
        }
    }

    #[must_use]
    pub fn asset_sha256(&self) -> &AssetSha256 {
        &self.asset_sha256
    }

    #[must_use]
    pub const fn sample_rate_hz(&self) -> NonZeroU32 {
        self.sample_rate_hz
    }

    #[must_use]
    pub const fn source_in_flicks(&self) -> NonNegativeFlicks {
        self.source_in_flicks
    }

    #[must_use]
    pub const fn speed(&self) -> SpeedMultiplier {
        self.speed
    }

    #[must_use]
    pub const fn gain_linear(&self) -> GainLinear {
        self.gain_linear
    }

    #[must_use]
    pub const fn role(&self) -> AudioStemRole {
        self.role
    }
}

/// Validated vector asset payload.
#[derive(Clone, Debug, PartialEq)]
pub struct VectorPayload {
    asset_sha256: AssetSha256,
    master_width_px: NonZeroU32,
    master_height_px: NonZeroU32,
    transform: SpatialTransform,
}

impl VectorPayload {
    #[must_use]
    pub fn new(
        asset_sha256: AssetSha256,
        master_width_px: NonZeroU32,
        master_height_px: NonZeroU32,
        transform: SpatialTransform,
    ) -> Self {
        Self {
            asset_sha256,
            master_width_px,
            master_height_px,
            transform,
        }
    }

    #[must_use]
    pub fn asset_sha256(&self) -> &AssetSha256 {
        &self.asset_sha256
    }

    #[must_use]
    pub const fn master_width_px(&self) -> NonZeroU32 {
        self.master_width_px
    }

    #[must_use]
    pub const fn master_height_px(&self) -> NonZeroU32 {
        self.master_height_px
    }

    #[must_use]
    pub const fn transform(&self) -> &SpatialTransform {
        &self.transform
    }
}

/// Validated kinetic caption payload (`REQ-MED-05`).
#[derive(Clone, Debug, PartialEq)]
pub struct CaptionPayload {
    text: Arc<str>,
    font_family: Arc<str>,
    font_size_px: f32,
    transform: SpatialTransform,
}

impl CaptionPayload {
    pub fn try_new(
        text: &str,
        font_family: &str,
        font_size_px: f32,
        transform: SpatialTransform,
    ) -> Result<Self, StoreError> {
        let text = validate_caption_text(text)?;
        let font_family = validate_bounded_name(font_family)?;
        let font_size_px = canonicalize_finite_f32(font_size_px, "font_size_px")?;
        if font_size_px <= 0.0 {
            return Err(StoreError::OutOfRange {
                field: "font_size_px",
            });
        }
        Ok(Self {
            text,
            font_family,
            font_size_px,
            transform,
        })
    }

    #[must_use]
    pub fn text(&self) -> &str {
        &self.text
    }

    #[must_use]
    pub fn font_family(&self) -> &str {
        &self.font_family
    }

    #[must_use]
    pub const fn font_size_px(&self) -> f32 {
        self.font_size_px
    }

    #[must_use]
    pub const fn transform(&self) -> &SpatialTransform {
        &self.transform
    }
}
