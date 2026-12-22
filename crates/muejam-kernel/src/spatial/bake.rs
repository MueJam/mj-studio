use std::fmt;
use std::num::NonZeroU32;

use crate::model::FitMode;

/// Typed errors returned by `muejam-kernel` spatial math and `tkhd`/PAR baking.
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub enum SpatialError {
    NonOrthogonalRotation,
    InvalidPixelAspectRatio,
    InvalidBakedDimension,
    NonFiniteOutput,
}

impl fmt::Display for SpatialError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match *self {
            Self::NonOrthogonalRotation => {
                write!(
                    f,
                    "tkhd rotation must be an orthogonal multiple of 90 degrees"
                )
            }
            Self::InvalidPixelAspectRatio => {
                write!(
                    f,
                    "pixel aspect ratio numerator and denominator must be non-zero"
                )
            }
            Self::InvalidBakedDimension => {
                write!(f, "baked master display dimension must fit in 1..=u32::MAX")
            }
            Self::NonFiniteOutput => {
                write!(
                    f,
                    "spatial matrix or coordinate evaluation produced non-finite value"
                )
            }
        }
    }
}

impl std::error::Error for SpatialError {}

/// Orthogonal clockwise `tkhd` display rotation baked on ingest (`REQ-TIM-05`).
#[derive(Copy, Clone, Debug, Default, Eq, PartialEq, Hash)]
pub enum OrthogonalRotation {
    #[default]
    Deg0,
    Deg90,
    Deg180,
    Deg270,
}

impl OrthogonalRotation {
    /// Normalizes exact integer multiples of 90 degrees (`-90 -> Deg270`, `360 -> Deg0`).
    pub fn try_from_degrees(degrees: i32) -> Result<Self, SpatialError> {
        match degrees.rem_euclid(360) {
            0 => Ok(Self::Deg0),
            90 => Ok(Self::Deg90),
            180 => Ok(Self::Deg180),
            270 => Ok(Self::Deg270),
            _ => Err(SpatialError::NonOrthogonalRotation),
        }
    }

    /// Extracts clockwise orthogonal rotation from ISO/IEC 14496-12 `tkhd` row-vector 2×2 matrix `(a, b, c, d)`.
    ///
    /// Uses `.unsigned_abs()` throughout so `i32::MIN` never overflows or panics.
    pub fn try_from_tkhd_matrix(a: i32, b: i32, c: i32, d: i32) -> Result<Self, SpatialError> {
        if b == 0 && c == 0 && a != 0 && a.unsigned_abs() == d.unsigned_abs() {
            if a > 0 && d > 0 {
                return Ok(Self::Deg0);
            }
            if a < 0 && d < 0 {
                return Ok(Self::Deg180);
            }
            return Err(SpatialError::NonOrthogonalRotation);
        }
        if a == 0 && d == 0 && b != 0 && b.unsigned_abs() == c.unsigned_abs() {
            if b > 0 && c < 0 {
                return Ok(Self::Deg90);
            }
            if b < 0 && c > 0 {
                return Ok(Self::Deg270);
            }
            return Err(SpatialError::NonOrthogonalRotation);
        }
        Err(SpatialError::NonOrthogonalRotation)
    }

    #[must_use]
    pub const fn degrees(self) -> u16 {
        match self {
            Self::Deg0 => 0,
            Self::Deg90 => 90,
            Self::Deg180 => 180,
            Self::Deg270 => 270,
        }
    }

    #[must_use]
    pub const fn swaps_axes(self) -> bool {
        matches!(self, Self::Deg90 | Self::Deg270)
    }
}

/// Rational Pixel Aspect Ratio (`num / den`, strictly positive).
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub struct PixelAspectRatio {
    num: NonZeroU32,
    den: NonZeroU32,
}

impl PixelAspectRatio {
    pub const SQUARE: Self = Self {
        num: NonZeroU32::MIN,
        den: NonZeroU32::MIN,
    };

    pub fn try_new(num: u32, den: u32) -> Result<Self, SpatialError> {
        let num = NonZeroU32::new(num).ok_or(SpatialError::InvalidPixelAspectRatio)?;
        let den = NonZeroU32::new(den).ok_or(SpatialError::InvalidPixelAspectRatio)?;
        Ok(Self { num, den })
    }

    #[must_use]
    pub const fn num(self) -> NonZeroU32 {
        self.num
    }

    #[must_use]
    pub const fn den(self) -> NonZeroU32 {
        self.den
    }
}

impl Default for PixelAspectRatio {
    fn default() -> Self {
        Self::SQUARE
    }
}

/// Logical master display dimensions (after `tkhd` rotation & PAR bake — distinct from decoded proxy dims).
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub struct MasterDimensions {
    width_px: NonZeroU32,
    height_px: NonZeroU32,
}

impl MasterDimensions {
    #[must_use]
    pub const fn new(width_px: NonZeroU32, height_px: NonZeroU32) -> Self {
        Self {
            width_px,
            height_px,
        }
    }

    #[must_use]
    pub const fn width_px(self) -> NonZeroU32 {
        self.width_px
    }

    #[must_use]
    pub const fn height_px(self) -> NonZeroU32 {
        self.height_px
    }
}

/// Output timeline canvas dimensions `(W, H)` in pixels.
#[derive(Copy, Clone, Debug, Eq, PartialEq, Hash)]
pub struct CanvasDimensions {
    width_px: NonZeroU32,
    height_px: NonZeroU32,
}

impl CanvasDimensions {
    #[must_use]
    pub const fn new(width_px: NonZeroU32, height_px: NonZeroU32) -> Self {
        Self {
            width_px,
            height_px,
        }
    }

    #[must_use]
    pub const fn width_px(self) -> NonZeroU32 {
        self.width_px
    }

    #[must_use]
    pub const fn height_px(self) -> NonZeroU32 {
        self.height_px
    }
}

/// Bakes Pixel Aspect Ratio (in coded sensor space) first, then swaps width/height for `90°`/`270°` `tkhd` rotation.
///
/// Uses exact `u128` half-away-from-zero rounding matching `T-012` `computeMasterDisplayDimensions`.
pub fn bake_master_dimensions(
    coded_width_px: NonZeroU32,
    coded_height_px: NonZeroU32,
    rotation: OrthogonalRotation,
    par: PixelAspectRatio,
) -> Result<MasterDimensions, SpatialError> {
    let prod = u128::from(coded_width_px.get()) * u128::from(par.num().get());
    let den = u128::from(par.den().get());
    let quotient = prod / den;
    let remainder = prod % den;
    let rounded = if remainder * 2 >= den {
        quotient
            .checked_add(1)
            .ok_or(SpatialError::InvalidBakedDimension)?
    } else {
        quotient
    };
    let par_width_u32 = u32::try_from(rounded).map_err(|_| SpatialError::InvalidBakedDimension)?;
    let par_width_px = NonZeroU32::new(par_width_u32).ok_or(SpatialError::InvalidBakedDimension)?;

    if rotation.swaps_axes() {
        Ok(MasterDimensions::new(coded_height_px, par_width_px))
    } else {
        Ok(MasterDimensions::new(par_width_px, coded_height_px))
    }
}

/// Computes `Eq. (2)` `k_fit` bound strictly to logical `MasterDimensions` (`0.0 px` proxy-swap drift).
#[must_use]
pub fn compute_fit_scale(
    canvas: CanvasDimensions,
    master: MasterDimensions,
    fit_mode: FitMode,
) -> f64 {
    let cw = f64::from(canvas.width_px().get());
    let ch = f64::from(canvas.height_px().get());
    let mw = f64::from(master.width_px().get());
    let mh = f64::from(master.height_px().get());
    match fit_mode {
        FitMode::Contain => (cw / mw).min(ch / mh),
        FitMode::Cover => (cw / mw).max(ch / mh),
        FitMode::Native => 1.0,
    }
}
