use std::num::NonZeroU32;
use std::sync::Arc;

use crate::time::NonNegativeFlicks;

use super::error::StoreError;
use super::ids::{
    GainLinear, SpeedMultiplier, validate_bounded_name, validate_caption_text, validate_optional_id,
};
use super::media::{
    AudioPayload, AudioStemRole, CaptionPayload, ImagePayload, MediaKind, TrackKind, VectorPayload,
    VideoPayload, VideoPayloadSpec,
};
use super::transform::SpatialTransform;

/// Validated visual generator placeholder payload (binds strictly to `Main` or `Overlay`).
#[derive(Clone, Debug, PartialEq)]
pub struct VisualGeneratorPayload {
    intent_id: Option<Arc<str>>,
    label: Arc<str>,
    master_width_px: NonZeroU32,
    master_height_px: NonZeroU32,
    transform: SpatialTransform,
}

impl VisualGeneratorPayload {
    pub fn try_new(
        intent_id: Option<&str>,
        label: &str,
        master_width_px: NonZeroU32,
        master_height_px: NonZeroU32,
        transform: SpatialTransform,
    ) -> Result<Self, StoreError> {
        Ok(Self {
            intent_id: validate_optional_id(intent_id, "intent_id")?,
            label: validate_bounded_name(label)?,
            master_width_px,
            master_height_px,
            transform,
        })
    }

    #[must_use]
    pub fn intent_id(&self) -> Option<&str> {
        self.intent_id.as_deref()
    }

    #[must_use]
    pub fn label(&self) -> &str {
        &self.label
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

/// Validated audio generator placeholder payload (binds strictly to `Audio`).
#[derive(Clone, Debug, PartialEq)]
pub struct AudioGeneratorPayload {
    intent_id: Option<Arc<str>>,
    label: Arc<str>,
    gain_linear: GainLinear,
    role: AudioStemRole,
}

impl AudioGeneratorPayload {
    pub fn try_new(
        intent_id: Option<&str>,
        label: &str,
        gain_linear: GainLinear,
        role: AudioStemRole,
    ) -> Result<Self, StoreError> {
        Ok(Self {
            intent_id: validate_optional_id(intent_id, "intent_id")?,
            label: validate_bounded_name(label)?,
            gain_linear,
            role,
        })
    }

    #[must_use]
    pub fn intent_id(&self) -> Option<&str> {
        self.intent_id.as_deref()
    }

    #[must_use]
    pub fn label(&self) -> &str {
        &self.label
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

/// Validated caption generator placeholder payload (binds strictly to `Caption`).
#[derive(Clone, Debug, PartialEq)]
pub struct CaptionGeneratorPayload {
    intent_id: Option<Arc<str>>,
    label: Arc<str>,
    text: Arc<str>,
    transform: SpatialTransform,
}

impl CaptionGeneratorPayload {
    pub fn try_new(
        intent_id: Option<&str>,
        label: &str,
        text: &str,
        transform: SpatialTransform,
    ) -> Result<Self, StoreError> {
        Ok(Self {
            intent_id: validate_optional_id(intent_id, "intent_id")?,
            label: validate_bounded_name(label)?,
            text: validate_caption_text(text)?,
            transform,
        })
    }

    #[must_use]
    pub fn intent_id(&self) -> Option<&str> {
        self.intent_id.as_deref()
    }

    #[must_use]
    pub fn label(&self) -> &str {
        &self.label
    }

    #[must_use]
    pub fn text(&self) -> &str {
        &self.text
    }

    #[must_use]
    pub const fn transform(&self) -> &SpatialTransform {
        &self.transform
    }
}

/// Channel-typed generator payload preventing cross-role generator misbindings.
#[derive(Clone, Debug, PartialEq)]
pub enum GeneratorPayload {
    Visual(VisualGeneratorPayload),
    Audio(AudioGeneratorPayload),
    Caption(CaptionGeneratorPayload),
}

/// Discriminated media payload union (`REQ-TIM-06`).
#[derive(Clone, Debug, PartialEq)]
pub enum MediaPayload {
    Video(VideoPayload),
    Image(ImagePayload),
    Audio(AudioPayload),
    Vector(VectorPayload),
    Caption(CaptionPayload),
    Generator(GeneratorPayload),
}

impl MediaPayload {
    #[must_use]
    pub const fn media_kind(&self) -> MediaKind {
        match self {
            Self::Video(_) => MediaKind::Video,
            Self::Image(_) => MediaKind::Image,
            Self::Audio(_) => MediaKind::Audio,
            Self::Vector(_) => MediaKind::Vector,
            Self::Caption(_) => MediaKind::Caption,
            Self::Generator(_) => MediaKind::Generator,
        }
    }

    /// Channel-exact `TrackKind × MediaPayload` binding check.
    #[must_use]
    pub const fn is_allowed_on_track(&self, track_kind: TrackKind) -> bool {
        matches!(
            (track_kind, self),
            (
                TrackKind::Main | TrackKind::Overlay,
                Self::Video(_)
                    | Self::Image(_)
                    | Self::Vector(_)
                    | Self::Generator(GeneratorPayload::Visual(_)),
            ) | (
                TrackKind::Audio,
                Self::Audio(_) | Self::Generator(GeneratorPayload::Audio(_)),
            ) | (
                TrackKind::Caption,
                Self::Caption(_) | Self::Generator(GeneratorPayload::Caption(_)),
            )
        )
    }

    #[must_use]
    pub const fn source_in_flicks(&self) -> Option<NonNegativeFlicks> {
        match self {
            Self::Video(v) => Some(v.source_in_flicks()),
            Self::Audio(a) => Some(a.source_in_flicks()),
            Self::Image(_) | Self::Vector(_) | Self::Caption(_) | Self::Generator(_) => None,
        }
    }

    /// Returns a cloned payload with updated `source_in_flicks` for time-based media (`Video`/`Audio`).
    #[must_use]
    pub fn with_source_in_flicks(&self, source_in_flicks: NonNegativeFlicks) -> Option<Self> {
        match self {
            Self::Video(v) => Some(Self::Video(VideoPayload::new(VideoPayloadSpec {
                asset_sha256: v.asset_sha256().clone(),
                master_width_px: v.master_width_px(),
                master_height_px: v.master_height_px(),
                color_space: v.color_space(),
                source_in_flicks,
                speed: v.speed(),
                transform: *v.transform(),
                has_embedded_audio: v.has_embedded_audio(),
                gain_linear: v.gain_linear(),
                audio_muted: v.audio_muted(),
            }))),
            Self::Audio(a) => Some(Self::Audio(AudioPayload::new(
                a.asset_sha256().clone(),
                a.sample_rate_hz(),
                source_in_flicks,
                a.speed(),
                a.gain_linear(),
                a.role(),
            ))),
            Self::Image(_) | Self::Vector(_) | Self::Caption(_) | Self::Generator(_) => None,
        }
    }

    #[must_use]
    pub const fn speed(&self) -> Option<SpeedMultiplier> {
        match self {
            Self::Video(v) => Some(v.speed()),
            Self::Audio(a) => Some(a.speed()),
            Self::Image(_) | Self::Vector(_) | Self::Caption(_) | Self::Generator(_) => None,
        }
    }

    #[must_use]
    pub const fn transform(&self) -> Option<&SpatialTransform> {
        match self {
            Self::Video(v) => Some(v.transform()),
            Self::Image(i) => Some(i.transform()),
            Self::Vector(v) => Some(v.transform()),
            Self::Caption(c) => Some(c.transform()),
            Self::Generator(GeneratorPayload::Visual(g)) => Some(g.transform()),
            Self::Generator(GeneratorPayload::Caption(g)) => Some(g.transform()),
            Self::Audio(_) | Self::Generator(GeneratorPayload::Audio(_)) => None,
        }
    }
}
