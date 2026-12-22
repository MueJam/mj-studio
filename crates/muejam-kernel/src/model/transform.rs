use std::num::NonZeroU32;

use crate::time::{NonNegativeFlicks, RationalRate};

use super::error::StoreError;
use super::ids::{ClipId, canonicalize_finite_f64};
use super::media::{ColorSpaceId, FitMode};

/// Plain input descriptor for constructing a validated `SpatialTransform` (`Eq. 2`).
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct SpatialTransformSpec {
    pub position_x_norm: f64,
    pub position_y_norm: f64,
    pub anchor_x_norm: f64,
    pub anchor_y_norm: f64,
    pub scale_x: f64,
    pub scale_y: f64,
    pub rotation_rad: f64,
    pub fit_mode: FitMode,
    pub opacity_norm: f64,
}

impl SpatialTransformSpec {
    #[must_use]
    pub const fn identity() -> Self {
        Self {
            position_x_norm: 0.5,
            position_y_norm: 0.5,
            anchor_x_norm: 0.5,
            anchor_y_norm: 0.5,
            scale_x: 1.0,
            scale_y: 1.0,
            rotation_rad: 0.0,
            fit_mode: FitMode::Contain,
            opacity_norm: 1.0,
        }
    }
}

/// Validated screen-space transform (`Eq. 2`: `+x` right, `+y` down, CW `+rotation_rad`).
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct SpatialTransform {
    position_x_norm: f64,
    position_y_norm: f64,
    anchor_x_norm: f64,
    anchor_y_norm: f64,
    scale_x: f64,
    scale_y: f64,
    rotation_rad: f64,
    fit_mode: FitMode,
    opacity_norm: f64,
}

impl SpatialTransform {
    pub fn try_new(spec: SpatialTransformSpec) -> Result<Self, StoreError> {
        let position_x_norm = canonicalize_finite_f64(spec.position_x_norm, "position_x_norm")?;
        let position_y_norm = canonicalize_finite_f64(spec.position_y_norm, "position_y_norm")?;
        let anchor_x_norm = canonicalize_finite_f64(spec.anchor_x_norm, "anchor_x_norm")?;
        let anchor_y_norm = canonicalize_finite_f64(spec.anchor_y_norm, "anchor_y_norm")?;
        let scale_x = canonicalize_finite_f64(spec.scale_x, "scale_x")?;
        let scale_y = canonicalize_finite_f64(spec.scale_y, "scale_y")?;
        let rotation_rad = canonicalize_finite_f64(spec.rotation_rad, "rotation_rad")?;
        let opacity_norm = canonicalize_finite_f64(spec.opacity_norm, "opacity_norm")?;

        if !(0.0..=1.0).contains(&anchor_x_norm) {
            return Err(StoreError::OutOfRange {
                field: "anchor_x_norm",
            });
        }
        if !(0.0..=1.0).contains(&anchor_y_norm) {
            return Err(StoreError::OutOfRange {
                field: "anchor_y_norm",
            });
        }
        if !(0.0..=1.0).contains(&opacity_norm) {
            return Err(StoreError::OutOfRange {
                field: "opacity_norm",
            });
        }
        Ok(Self {
            position_x_norm,
            position_y_norm,
            anchor_x_norm,
            anchor_y_norm,
            scale_x,
            scale_y,
            rotation_rad,
            fit_mode: spec.fit_mode,
            opacity_norm,
        })
    }

    #[must_use]
    pub const fn identity() -> Self {
        Self {
            position_x_norm: 0.5,
            position_y_norm: 0.5,
            anchor_x_norm: 0.5,
            anchor_y_norm: 0.5,
            scale_x: 1.0,
            scale_y: 1.0,
            rotation_rad: 0.0,
            fit_mode: FitMode::Contain,
            opacity_norm: 1.0,
        }
    }

    #[must_use]
    pub const fn position_x_norm(&self) -> f64 {
        self.position_x_norm
    }

    #[must_use]
    pub const fn position_y_norm(&self) -> f64 {
        self.position_y_norm
    }

    #[must_use]
    pub const fn anchor_x_norm(&self) -> f64 {
        self.anchor_x_norm
    }

    #[must_use]
    pub const fn anchor_y_norm(&self) -> f64 {
        self.anchor_y_norm
    }

    #[must_use]
    pub const fn scale_x(&self) -> f64 {
        self.scale_x
    }

    #[must_use]
    pub const fn scale_y(&self) -> f64 {
        self.scale_y
    }

    #[must_use]
    pub const fn rotation_rad(&self) -> f64 {
        self.rotation_rad
    }

    #[must_use]
    pub const fn fit_mode(&self) -> FitMode {
        self.fit_mode
    }

    #[must_use]
    pub const fn opacity_norm(&self) -> f64 {
        self.opacity_norm
    }
}

impl Default for SpatialTransform {
    fn default() -> Self {
        Self::identity()
    }
}

/// Content-locked anchor linking a non-main clip to a parent clip's source PTS (`Eq. 3`).
#[derive(Clone, Debug, Eq, PartialEq, Hash)]
pub struct ContentAnchor {
    parent_clip_id: ClipId,
    source_pts_flicks: NonNegativeFlicks,
}

impl ContentAnchor {
    #[must_use]
    pub const fn new(parent_clip_id: ClipId, source_pts_flicks: NonNegativeFlicks) -> Self {
        Self {
            parent_clip_id,
            source_pts_flicks,
        }
    }

    #[must_use]
    pub fn parent_clip_id(&self) -> &ClipId {
        &self.parent_clip_id
    }

    #[must_use]
    pub const fn source_pts_flicks(&self) -> NonNegativeFlicks {
        self.source_pts_flicks
    }
}

/// Immutable timeline output canvas and timing configuration.
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub struct TimelineConfig {
    width_px: NonZeroU32,
    height_px: NonZeroU32,
    fps_rate: RationalRate,
    color_space: ColorSpaceId,
    audio_sample_rate_hz: NonZeroU32,
}

impl TimelineConfig {
    #[must_use]
    pub const fn new(
        width_px: NonZeroU32,
        height_px: NonZeroU32,
        fps_rate: RationalRate,
        color_space: ColorSpaceId,
        audio_sample_rate_hz: NonZeroU32,
    ) -> Self {
        Self {
            width_px,
            height_px,
            fps_rate,
            color_space,
            audio_sample_rate_hz,
        }
    }

    #[must_use]
    pub const fn width_px(&self) -> NonZeroU32 {
        self.width_px
    }

    #[must_use]
    pub const fn height_px(&self) -> NonZeroU32 {
        self.height_px
    }

    #[must_use]
    pub const fn fps_rate(&self) -> RationalRate {
        self.fps_rate
    }

    #[must_use]
    pub const fn color_space(&self) -> ColorSpaceId {
        self.color_space
    }

    #[must_use]
    pub const fn audio_sample_rate_hz(&self) -> NonZeroU32 {
        self.audio_sample_rate_hz
    }
}
