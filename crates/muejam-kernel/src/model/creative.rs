use std::sync::Arc;

use crate::time::{DurationFlicks, NonNegativeFlicks};

use super::error::StoreError;
use super::ids::{canonicalize_finite_f64, validate_optional_id};
use super::item::Clip;

/// Maximum effects attached to a single clip (`T-046`).
pub const MAX_CLIP_EFFECTS: usize = 16;

/// Maximum keyframes attached to a single clip (`T-046`).
pub const MAX_CLIP_KEYFRAMES: usize = 128;

/// Built-in clip transition kinds aligned with `@muejam/sdk` transitions registry.
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub enum TransitionKind {
    CrossDissolve,
    SlideLeft,
    SlideRight,
    ZoomIn,
    WipeLeft,
    GlitchCut,
}

impl TransitionKind {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::CrossDissolve => "cross_dissolve",
            Self::SlideLeft => "slide_left",
            Self::SlideRight => "slide_right",
            Self::ZoomIn => "zoom_in",
            Self::WipeLeft => "wipe_left",
            Self::GlitchCut => "glitch_cut",
        }
    }

    #[must_use]
    pub fn from_str_id(raw: &str) -> Option<Self> {
        match raw {
            "cross_dissolve" => Some(Self::CrossDissolve),
            "slide_left" => Some(Self::SlideLeft),
            "slide_right" => Some(Self::SlideRight),
            "zoom_in" => Some(Self::ZoomIn),
            "wipe_left" => Some(Self::WipeLeft),
            "glitch_cut" => Some(Self::GlitchCut),
            _ => None,
        }
    }

    #[must_use]
    pub const fn from_code(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::CrossDissolve),
            1 => Some(Self::SlideLeft),
            2 => Some(Self::SlideRight),
            3 => Some(Self::ZoomIn),
            4 => Some(Self::WipeLeft),
            5 => Some(Self::GlitchCut),
            _ => None,
        }
    }
}

/// Validated clip edge transition (`transition_in` or `transition_out`).
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub struct ClipTransition {
    kind: TransitionKind,
    duration_flicks: DurationFlicks,
}

impl ClipTransition {
    #[must_use]
    pub const fn new(kind: TransitionKind, duration_flicks: DurationFlicks) -> Self {
        Self {
            kind,
            duration_flicks,
        }
    }

    #[must_use]
    pub const fn kind(self) -> TransitionKind {
        self.kind
    }

    #[must_use]
    pub const fn duration_flicks(self) -> DurationFlicks {
        self.duration_flicks
    }
}

/// Validated effect/filter instance attached to a clip (`intensity_norm` in `[0.0, 1.0]`).
#[derive(Clone, Debug, PartialEq)]
pub struct ClipEffect {
    effect_id: Arc<str>,
    intensity_norm: f64,
}

impl ClipEffect {
    pub fn try_new(effect_id: &str, intensity_norm: f64) -> Result<Self, StoreError> {
        let id = validate_optional_id(Some(effect_id), "effect_id")?
            .ok_or(StoreError::InvalidId { field: "effect_id" })?;
        let intensity = canonicalize_finite_f64(intensity_norm, "intensity_norm")?;
        if !(0.0..=1.0).contains(&intensity) {
            return Err(StoreError::OutOfRange {
                field: "intensity_norm",
            });
        }
        Ok(Self {
            effect_id: id,
            intensity_norm: intensity,
        })
    }

    #[must_use]
    pub fn effect_id(&self) -> &str {
        &self.effect_id
    }

    #[must_use]
    pub const fn intensity_norm(&self) -> f64 {
        self.intensity_norm
    }
}

/// Animatable clip property targeted by a `ClipKeyframe`.
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub enum KeyframeProperty {
    Opacity,
    ScaleX,
    ScaleY,
    PositionX,
    PositionY,
    RotationRad,
    GainLinear,
}

impl KeyframeProperty {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Opacity => "opacity",
            Self::ScaleX => "scale_x",
            Self::ScaleY => "scale_y",
            Self::PositionX => "position_x",
            Self::PositionY => "position_y",
            Self::RotationRad => "rotation_rad",
            Self::GainLinear => "gain_linear",
        }
    }

    #[must_use]
    pub fn from_str_id(raw: &str) -> Option<Self> {
        match raw {
            "opacity" => Some(Self::Opacity),
            "scale_x" => Some(Self::ScaleX),
            "scale_y" => Some(Self::ScaleY),
            "position_x" => Some(Self::PositionX),
            "position_y" => Some(Self::PositionY),
            "rotation_rad" => Some(Self::RotationRad),
            "gain_linear" => Some(Self::GainLinear),
            _ => None,
        }
    }

    #[must_use]
    pub const fn from_code(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::Opacity),
            1 => Some(Self::ScaleX),
            2 => Some(Self::ScaleY),
            3 => Some(Self::PositionX),
            4 => Some(Self::PositionY),
            5 => Some(Self::RotationRad),
            6 => Some(Self::GainLinear),
            _ => None,
        }
    }
}

/// Interpolation easing curve for a `ClipKeyframe`.
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub enum KeyframeEasing {
    Linear,
    EaseIn,
    EaseOut,
    EaseInOut,
    Step,
}

impl KeyframeEasing {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Linear => "linear",
            Self::EaseIn => "ease_in",
            Self::EaseOut => "ease_out",
            Self::EaseInOut => "ease_in_out",
            Self::Step => "step",
        }
    }

    #[must_use]
    pub fn from_str_id(raw: &str) -> Option<Self> {
        match raw {
            "linear" => Some(Self::Linear),
            "ease_in" => Some(Self::EaseIn),
            "ease_out" => Some(Self::EaseOut),
            "ease_in_out" => Some(Self::EaseInOut),
            "step" => Some(Self::Step),
            _ => None,
        }
    }

    #[must_use]
    pub const fn from_code(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::Linear),
            1 => Some(Self::EaseIn),
            2 => Some(Self::EaseOut),
            3 => Some(Self::EaseInOut),
            4 => Some(Self::Step),
            _ => None,
        }
    }
}

/// Validated clip keyframe entry with clip-relative `offset_flicks` and finite canonical `value`.
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct ClipKeyframe {
    offset_flicks: NonNegativeFlicks,
    property: KeyframeProperty,
    value: f64,
    easing: KeyframeEasing,
}

impl ClipKeyframe {
    pub fn try_new(
        offset_flicks: NonNegativeFlicks,
        property: KeyframeProperty,
        value: f64,
        easing: KeyframeEasing,
    ) -> Result<Self, StoreError> {
        let canonical = canonicalize_finite_f64(value, "keyframe.value")?;
        Ok(Self {
            offset_flicks,
            property,
            value: canonical,
            easing,
        })
    }

    #[must_use]
    pub const fn offset_flicks(self) -> NonNegativeFlicks {
        self.offset_flicks
    }

    #[must_use]
    pub const fn property(self) -> KeyframeProperty {
        self.property
    }

    #[must_use]
    pub const fn value(self) -> f64 {
        self.value
    }

    #[must_use]
    pub const fn easing(self) -> KeyframeEasing {
        self.easing
    }
}

/// Optional additive creative metadata on a `Clip` (omitted from CBOR when empty/default).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ClipCreativeMeta {
    fade_in_flicks: NonNegativeFlicks,
    fade_out_flicks: NonNegativeFlicks,
    transition_in: Option<ClipTransition>,
    transition_out: Option<ClipTransition>,
    effects: Vec<ClipEffect>,
    keyframes: Vec<ClipKeyframe>,
    component_id: Option<String>,
}

impl ClipCreativeMeta {
    #[must_use]
    pub const fn empty() -> Self {
        Self {
            fade_in_flicks: NonNegativeFlicks::ZERO,
            fade_out_flicks: NonNegativeFlicks::ZERO,
            transition_in: None,
            transition_out: None,
            effects: Vec::new(),
            keyframes: Vec::new(),
            component_id: None,
        }
    }

    pub fn try_new(
        fade_in_flicks: NonNegativeFlicks,
        fade_out_flicks: NonNegativeFlicks,
        transition_in: Option<ClipTransition>,
        transition_out: Option<ClipTransition>,
        effects: Vec<ClipEffect>,
        keyframes: Vec<ClipKeyframe>,
        component_id: Option<&str>,
    ) -> Result<Self, StoreError> {
        if effects.len() > MAX_CLIP_EFFECTS {
            return Err(StoreError::OutOfRange { field: "effects" });
        }
        if keyframes.len() > MAX_CLIP_KEYFRAMES {
            return Err(StoreError::OutOfRange { field: "keyframes" });
        }
        let comp = validate_optional_id(component_id, "component_id")?.map(|s| s.to_string());
        Ok(Self {
            fade_in_flicks,
            fade_out_flicks,
            transition_in,
            transition_out,
            effects,
            keyframes,
            component_id: comp,
        })
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.fade_in_flicks == NonNegativeFlicks::ZERO
            && self.fade_out_flicks == NonNegativeFlicks::ZERO
            && self.transition_in.is_none()
            && self.transition_out.is_none()
            && self.effects.is_empty()
            && self.keyframes.is_empty()
            && self.component_id.is_none()
    }

    #[must_use]
    pub const fn fade_in_flicks(&self) -> NonNegativeFlicks {
        self.fade_in_flicks
    }

    #[must_use]
    pub const fn fade_out_flicks(&self) -> NonNegativeFlicks {
        self.fade_out_flicks
    }

    #[must_use]
    pub const fn transition_in(&self) -> Option<ClipTransition> {
        self.transition_in
    }

    #[must_use]
    pub const fn transition_out(&self) -> Option<ClipTransition> {
        self.transition_out
    }

    #[must_use]
    pub fn effects(&self) -> &[ClipEffect] {
        &self.effects
    }

    #[must_use]
    pub fn keyframes(&self) -> &[ClipKeyframe] {
        &self.keyframes
    }

    #[must_use]
    pub fn component_id(&self) -> Option<&str> {
        self.component_id.as_deref()
    }

    #[must_use]
    pub fn with_fades(
        &self,
        fade_in_flicks: NonNegativeFlicks,
        fade_out_flicks: NonNegativeFlicks,
    ) -> Self {
        let mut next = self.clone();
        next.fade_in_flicks = fade_in_flicks;
        next.fade_out_flicks = fade_out_flicks;
        next
    }

    #[must_use]
    pub fn with_transition_in(&self, transition_in: Option<ClipTransition>) -> Self {
        let mut next = self.clone();
        next.transition_in = transition_in;
        next
    }

    #[must_use]
    pub fn with_transition_out(&self, transition_out: Option<ClipTransition>) -> Self {
        let mut next = self.clone();
        next.transition_out = transition_out;
        next
    }

    pub fn with_effects(&self, effects: Vec<ClipEffect>) -> Result<Self, StoreError> {
        if effects.len() > MAX_CLIP_EFFECTS {
            return Err(StoreError::OutOfRange { field: "effects" });
        }
        let mut next = self.clone();
        next.effects = effects;
        Ok(next)
    }

    pub fn with_keyframes(&self, keyframes: Vec<ClipKeyframe>) -> Result<Self, StoreError> {
        if keyframes.len() > MAX_CLIP_KEYFRAMES {
            return Err(StoreError::OutOfRange { field: "keyframes" });
        }
        let mut next = self.clone();
        next.keyframes = keyframes;
        Ok(next)
    }

    pub fn with_component_id(&self, component_id: Option<&str>) -> Result<Self, StoreError> {
        let comp = validate_optional_id(component_id, "component_id")?.map(|s| s.to_string());
        let mut next = self.clone();
        next.component_id = comp;
        Ok(next)
    }
}

static EMPTY_CREATIVE_META: ClipCreativeMeta = ClipCreativeMeta::empty();

impl Clip {
    #[must_use]
    pub fn creative(&self) -> &ClipCreativeMeta {
        self.creative.as_deref().unwrap_or(&EMPTY_CREATIVE_META)
    }

    #[must_use]
    pub fn with_creative(&self, creative: ClipCreativeMeta) -> Self {
        let mut next = self.clone();
        next.creative = if creative.is_empty() {
            None
        } else {
            Some(Arc::new(creative))
        };
        next
    }
}
