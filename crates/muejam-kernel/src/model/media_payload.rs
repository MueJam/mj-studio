use crate::time::NonNegativeFlicks;

use super::error::StoreError;
use super::generator::{
    AudioGeneratorPayload, CaptionGeneratorPayload, GeneratorPayload, VisualGeneratorPayload,
};
use super::ids::{GainLinear, SpeedMultiplier};
use super::media::{
    AudioPayload, CaptionPayload, ImagePayload, MediaKind, TrackKind, VectorPayload, VideoPayload,
    VideoPayloadSpec,
};
use super::transform::SpatialTransform;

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

    /// Returns a cloned payload with updated spatial transform where supported.
    #[must_use]
    pub fn with_transform(&self, transform: SpatialTransform) -> Option<Self> {
        match self {
            Self::Video(v) => Some(Self::Video(VideoPayload::new(VideoPayloadSpec {
                asset_sha256: v.asset_sha256().clone(),
                master_width_px: v.master_width_px(),
                master_height_px: v.master_height_px(),
                color_space: v.color_space(),
                source_in_flicks: v.source_in_flicks(),
                speed: v.speed(),
                transform,
                has_embedded_audio: v.has_embedded_audio(),
                gain_linear: v.gain_linear(),
                audio_muted: v.audio_muted(),
            }))),
            Self::Image(i) => Some(Self::Image(ImagePayload::new(
                i.asset_sha256().clone(),
                i.master_width_px(),
                i.master_height_px(),
                i.color_space(),
                transform,
            ))),
            Self::Vector(v) => Some(Self::Vector(VectorPayload::new(
                v.asset_sha256().clone(),
                v.master_width_px(),
                v.master_height_px(),
                transform,
            ))),
            Self::Caption(c) => {
                CaptionPayload::try_new(c.text(), c.font_family(), c.font_size_px(), transform)
                    .ok()
                    .map(Self::Caption)
            }
            Self::Generator(GeneratorPayload::Visual(g)) => VisualGeneratorPayload::try_new(
                g.intent_id(),
                g.label(),
                g.master_width_px(),
                g.master_height_px(),
                transform,
            )
            .ok()
            .map(|p| Self::Generator(GeneratorPayload::Visual(p))),
            Self::Generator(GeneratorPayload::Caption(g)) => {
                CaptionGeneratorPayload::try_new(g.intent_id(), g.label(), g.text(), transform)
                    .ok()
                    .map(|p| Self::Generator(GeneratorPayload::Caption(p)))
            }
            Self::Audio(_) | Self::Generator(GeneratorPayload::Audio(_)) => None,
        }
    }

    /// Returns a cloned payload with updated speed for time-based clips.
    #[must_use]
    pub fn with_speed(&self, speed: SpeedMultiplier) -> Option<Self> {
        match self {
            Self::Video(v) => Some(Self::Video(VideoPayload::new(VideoPayloadSpec {
                asset_sha256: v.asset_sha256().clone(),
                master_width_px: v.master_width_px(),
                master_height_px: v.master_height_px(),
                color_space: v.color_space(),
                source_in_flicks: v.source_in_flicks(),
                speed,
                transform: *v.transform(),
                has_embedded_audio: v.has_embedded_audio(),
                gain_linear: v.gain_linear(),
                audio_muted: v.audio_muted(),
            }))),
            Self::Audio(a) => Some(Self::Audio(AudioPayload::new(
                a.asset_sha256().clone(),
                a.sample_rate_hz(),
                a.source_in_flicks(),
                speed,
                a.gain_linear(),
                a.role(),
            ))),
            Self::Image(_) | Self::Vector(_) | Self::Caption(_) | Self::Generator(_) => None,
        }
    }

    /// Returns a cloned payload with updated linear gain and optional embedded-audio mute.
    #[must_use]
    pub fn with_gain(&self, gain_linear: GainLinear, audio_muted: Option<bool>) -> Option<Self> {
        match self {
            Self::Video(v) => Some(Self::Video(VideoPayload::new(VideoPayloadSpec {
                asset_sha256: v.asset_sha256().clone(),
                master_width_px: v.master_width_px(),
                master_height_px: v.master_height_px(),
                color_space: v.color_space(),
                source_in_flicks: v.source_in_flicks(),
                speed: v.speed(),
                transform: *v.transform(),
                has_embedded_audio: v.has_embedded_audio(),
                gain_linear,
                audio_muted: audio_muted.unwrap_or(v.audio_muted()),
            }))),
            Self::Audio(a) => Some(Self::Audio(AudioPayload::new(
                a.asset_sha256().clone(),
                a.sample_rate_hz(),
                a.source_in_flicks(),
                a.speed(),
                gain_linear,
                a.role(),
            ))),
            Self::Generator(GeneratorPayload::Audio(g)) => {
                AudioGeneratorPayload::try_new(g.intent_id(), g.label(), gain_linear, g.role())
                    .ok()
                    .map(|p| Self::Generator(GeneratorPayload::Audio(p)))
            }
            Self::Image(_)
            | Self::Vector(_)
            | Self::Caption(_)
            | Self::Generator(GeneratorPayload::Visual(_))
            | Self::Generator(GeneratorPayload::Caption(_)) => None,
        }
    }

    /// Returns a cloned caption payload with updated text.
    pub fn with_caption_text(&self, text: &str) -> Result<Option<Self>, StoreError> {
        match self {
            Self::Caption(c) => Ok(Some(Self::Caption(CaptionPayload::try_new(
                text,
                c.font_family(),
                c.font_size_px(),
                *c.transform(),
            )?))),
            Self::Generator(GeneratorPayload::Caption(g)) => Ok(Some(Self::Generator(
                GeneratorPayload::Caption(CaptionGeneratorPayload::try_new(
                    g.intent_id(),
                    g.label(),
                    text,
                    *g.transform(),
                )?),
            ))),
            _ => Ok(None),
        }
    }

    /// Returns a cloned caption payload with updated font family and size.
    pub fn with_caption_style(
        &self,
        font_family: &str,
        font_size_px: f32,
    ) -> Result<Option<Self>, StoreError> {
        match self {
            Self::Caption(c) => Ok(Some(Self::Caption(CaptionPayload::try_new(
                c.text(),
                font_family,
                font_size_px,
                *c.transform(),
            )?))),
            _ => Ok(None),
        }
    }
}
