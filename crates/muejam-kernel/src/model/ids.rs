use std::fmt;
use std::sync::Arc;

use super::error::StoreError;

/// Maximum UTF-8 byte length for opaque timeline identifiers (`TrackId`, `ClipId`, `intent_id`).
pub const MAX_ID_LEN_BYTES: usize = 128;

/// Maximum UTF-8 byte length for human-readable labels and font family names.
pub const MAX_NAME_LEN_BYTES: usize = 128;

/// Maximum UTF-8 byte length for a single caption clip's text payload.
pub const MAX_CAPTION_TEXT_BYTES: usize = 4_096;

/// Minimum allowed constant clip speed multiplier (`1/16x`).
pub const MIN_SPEED_MULTIPLIER: f64 = 0.0625;

/// Maximum allowed constant clip speed multiplier (`64x`).
pub const MAX_SPEED_MULTIPLIER: f64 = 64.0;

/// Maximum allowed linear audio gain (`~+24.08 dB` headroom).
pub const MAX_GAIN_LINEAR: f64 = 16.0;

pub(crate) fn canonicalize_finite_f64(value: f64, field: &'static str) -> Result<f64, StoreError> {
    if !value.is_finite() {
        return Err(StoreError::InvalidFloat { field });
    }
    Ok(if value == 0.0 { 0.0 } else { value })
}

pub(crate) fn canonicalize_finite_f32(value: f32, field: &'static str) -> Result<f32, StoreError> {
    if !value.is_finite() {
        return Err(StoreError::InvalidFloat { field });
    }
    Ok(if value == 0.0 { 0.0 } else { value })
}

fn validate_id_str(value: &str, field: &'static str) -> Result<Arc<str>, StoreError> {
    if value.is_empty()
        || value.len() > MAX_ID_LEN_BYTES
        || value.trim().is_empty()
        || value.bytes().any(|b| b < 0x20 || b == 0x7f)
    {
        return Err(StoreError::InvalidId { field });
    }
    Ok(Arc::from(value))
}

pub(crate) fn validate_bounded_name(value: &str) -> Result<Arc<str>, StoreError> {
    if value.is_empty()
        || value.len() > MAX_NAME_LEN_BYTES
        || value.trim().is_empty()
        || value.bytes().any(|b| b < 0x20 || b == 0x7f)
    {
        return Err(StoreError::InvalidName);
    }
    Ok(Arc::from(value))
}

pub(crate) fn validate_optional_id(
    value: Option<&str>,
    field: &'static str,
) -> Result<Option<Arc<str>>, StoreError> {
    match value {
        Some(raw) => Ok(Some(validate_id_str(raw, field)?)),
        None => Ok(None),
    }
}

pub(crate) fn validate_caption_text(value: &str) -> Result<Arc<str>, StoreError> {
    if value.is_empty() || value.len() > MAX_CAPTION_TEXT_BYTES || value.trim().is_empty() {
        return Err(StoreError::InvalidCaptionText);
    }
    Ok(Arc::from(value))
}

/// Validated opaque track identifier (`O(1)` clone via `Arc<str>`).
#[derive(Clone, Debug, Eq, PartialEq, Ord, PartialOrd, Hash)]
pub struct TrackId(Arc<str>);

impl TrackId {
    pub fn try_new(value: &str) -> Result<Self, StoreError> {
        Ok(Self(validate_id_str(value, "track_id")?))
    }

    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for TrackId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Validated opaque clip or gap identifier (`O(1)` clone via `Arc<str>`).
#[derive(Clone, Debug, Eq, PartialEq, Ord, PartialOrd, Hash)]
pub struct ClipId(Arc<str>);

impl ClipId {
    pub fn try_new(value: &str) -> Result<Self, StoreError> {
        Ok(Self(validate_id_str(value, "clip_id")?))
    }

    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for ClipId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Validated lowercase 64-character hex SHA-256 asset digest.
#[derive(Clone, Debug, Eq, PartialEq, Ord, PartialOrd, Hash)]
pub struct AssetSha256(Arc<str>);

impl AssetSha256 {
    pub fn try_new(value: &str) -> Result<Self, StoreError> {
        let valid_hex = value.len() == 64
            && value
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
        if !valid_hex {
            return Err(StoreError::InvalidAssetSha256);
        }
        Ok(Self(Arc::from(value)))
    }

    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for AssetSha256 {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Validated strictly positive constant clip speed multiplier (`[0.0625, 64.0]`).
#[derive(Copy, Clone, Debug, PartialEq, PartialOrd)]
pub struct SpeedMultiplier(f64);

impl SpeedMultiplier {
    pub const ONE: Self = Self(1.0);

    pub fn try_new(value: f64) -> Result<Self, StoreError> {
        let canonical = canonicalize_finite_f64(value, "speed_multiplier")?;
        if !(MIN_SPEED_MULTIPLIER..=MAX_SPEED_MULTIPLIER).contains(&canonical) {
            return Err(StoreError::OutOfRange {
                field: "speed_multiplier",
            });
        }
        Ok(Self(canonical))
    }

    #[must_use]
    pub const fn as_f64(self) -> f64 {
        self.0
    }
}

impl Default for SpeedMultiplier {
    fn default() -> Self {
        Self::ONE
    }
}

/// Validated finite non-negative linear audio gain (`[0.0, 16.0]`).
#[derive(Copy, Clone, Debug, PartialEq, PartialOrd)]
pub struct GainLinear(f64);

impl GainLinear {
    pub const SILENT: Self = Self(0.0);
    pub const UNITY: Self = Self(1.0);

    pub fn try_new(value: f64) -> Result<Self, StoreError> {
        let canonical = canonicalize_finite_f64(value, "gain_linear")?;
        if !(0.0..=MAX_GAIN_LINEAR).contains(&canonical) {
            return Err(StoreError::OutOfRange {
                field: "gain_linear",
            });
        }
        Ok(Self(canonical))
    }

    #[must_use]
    pub const fn as_f64(self) -> f64 {
        self.0
    }
}

impl Default for GainLinear {
    fn default() -> Self {
        Self::UNITY
    }
}
