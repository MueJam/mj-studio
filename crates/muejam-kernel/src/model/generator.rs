use std::num::NonZeroU32;
use std::sync::Arc;

use super::error::StoreError;
use super::ids::{GainLinear, validate_bounded_name, validate_caption_text, validate_optional_id};
use super::media::AudioStemRole;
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
