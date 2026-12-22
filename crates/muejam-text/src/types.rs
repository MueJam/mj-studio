use std::error::Error;
use std::fmt;

use crate::atlas::GlyphAtlas;

/// Canonical EM size (px) for resolution-independent MTSDF glyph atlas caching.
pub const CANONICAL_EM_PX: f32 = 48.0;

/// Canonical signed-distance range (px) encoded across `[0.0, 1.0]` (`> 0.5` = interior).
pub const CANONICAL_PX_RANGE: f32 = 4.0;

/// Border padding (px) around each glyph's ink bbox in the canonical MTSDF cell.
pub const ATLAS_GLYPH_PAD_PX: u32 = 4;

/// Transparent gutter (px) between shelf-packed atlas cells preventing linear filter bleed.
pub const ATLAS_GUTTER_PX: u32 = 1;

/// Maximum exact integer representable in IEEE-754 `f32` (`2^24`).
pub const MAX_EXACT_F32_INT: u32 = 16_777_216;

/// Maximum exact JS `int53` Flicks wire magnitude (`2^53 - 1`, `ADR-0001`).
pub const MAX_JS_INT53_F64: f64 = 9_007_199_254_740_991.0;

/// Hard bounds enforcing calibrated NASA JPL Power of 10 Rule 2.
pub const MAX_TEXT_BYTES: usize = 4_096;
pub const MAX_GLYPHS: usize = 2_048;
pub const MAX_WORD_TIMINGS: usize = MAX_GLYPHS;
pub const MAX_CONTOURS_PER_GLYPH: usize = 256;
pub const MAX_EDGES_PER_GLYPH: usize = 2_048;
pub const MAX_GLYPH_DIM_PX: u32 = 256;
pub const MAX_ATLAS_DIM_PX: u32 = 2_048;
pub const MAX_FONTS: usize = 64;
pub const MAX_EMOJI_ENTRIES: usize = 4_096;

/// Locked flat `Float32Array` ABI sizes for `T-014` WebGPU upload (zero hot-frame JSON).
pub const HEADER_FLOATS: usize = 9;
pub const QUAD_FLOATS: usize = 12;

/// Explicit domain errors returned across all `muejam-text` operations (zero panics).
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum TextError {
    InvalidFontData,
    UnknownFontId { font_id: u32 },
    FontRegistryFull,
    InvalidAtlasDimensions,
    AtlasFull,
    InvalidEmojiAtlas,
    InvalidSafeZone,
    InvalidStyle,
    TextTooLong { bytes: usize, max_bytes: usize },
    GlyphLimitExceeded { count: usize, max_glyphs: usize },
    ShapingFailed,
    GlyphOutlineTooComplex,
}

impl fmt::Display for TextError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match *self {
            Self::InvalidFontData => f.write_str("invalid or unsupported TrueType/OpenType font"),
            Self::UnknownFontId { font_id } => write!(f, "unknown registered font id {font_id}"),
            Self::FontRegistryFull => f.write_str("font registry capacity exceeded"),
            Self::InvalidAtlasDimensions => {
                f.write_str("atlas dimensions must be power-of-two in [64, 2048]")
            }
            Self::AtlasFull => f.write_str("glyph atlas capacity exhausted"),
            Self::InvalidEmojiAtlas => f.write_str("invalid static RGBA8 emoji atlas descriptor"),
            Self::InvalidSafeZone => f.write_str("safe zone rect must have finite positive extent"),
            Self::InvalidStyle => {
                f.write_str("caption style contains invalid or non-finite values")
            }
            Self::TextTooLong { bytes, max_bytes } => {
                write!(f, "caption text length {bytes} exceeds cap {max_bytes}")
            }
            Self::GlyphLimitExceeded { count, max_glyphs } => {
                write!(f, "glyph count {count} exceeds cap {max_glyphs}")
            }
            Self::ShapingFailed => f.write_str("harfrust text shaping failed"),
            Self::GlyphOutlineTooComplex => f.write_str("glyph contour/edge count exceeds cap"),
        }
    }
}

impl Error for TextError {}

/// Screen-space safe zone rectangle in Y-down pixels (`Eq. 2`: `+x` right, `+y` down).
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct SafeZoneRect {
    pub left_px: f32,
    pub top_px: f32,
    pub width_px: f32,
    pub height_px: f32,
}

impl SafeZoneRect {
    pub fn new(
        left_px: f32,
        top_px: f32,
        width_px: f32,
        height_px: f32,
    ) -> Result<Self, TextError> {
        let valid = left_px.is_finite()
            && top_px.is_finite()
            && width_px.is_finite()
            && height_px.is_finite()
            && width_px > 0.0
            && height_px > 0.0
            && (left_px + width_px).is_finite()
            && (top_px + height_px).is_finite();
        if !valid {
            return Err(TextError::InvalidSafeZone);
        }
        Ok(Self {
            left_px,
            top_px,
            width_px,
            height_px,
        })
    }

    #[must_use]
    pub fn right_px(self) -> f32 {
        self.left_px + self.width_px
    }

    #[must_use]
    pub fn bottom_px(self) -> f32 {
        self.top_px + self.height_px
    }
}

/// Horizontal text alignment within the wrapped caption block.
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum TextAlign {
    Left,
    Center,
    Right,
}

/// Layout and typographic styling for one caption render call.
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct CaptionStyle {
    pub font_id: u32,
    pub font_size_px: f32,
    pub line_height_mult: f32,
    pub max_line_width_px: f32,
    pub max_chars_per_line: Option<u32>,
    pub align: TextAlign,
    pub anchor_x_px: f32,
    pub anchor_y_px: f32,
}

impl CaptionStyle {
    pub fn validate(&self) -> Result<(), TextError> {
        let ok = self.font_size_px.is_finite()
            && self.font_size_px > 0.0
            && self.line_height_mult.is_finite()
            && self.line_height_mult > 0.0
            && self.max_line_width_px.is_finite()
            && self.max_line_width_px > 0.0
            && self.anchor_x_px.is_finite()
            && self.anchor_y_px.is_finite()
            && self.max_chars_per_line.is_none_or(|c| c > 0);
        if ok {
            Ok(())
        } else {
            Err(TextError::InvalidStyle)
        }
    }
}

/// Word-level ASR timing interval matched against UTF-8 byte clusters (`[byte_start, byte_end)`).
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub struct WordTiming {
    pub byte_start: u32,
    pub byte_end: u32,
    pub start_flicks: i64,
    pub end_flicks: i64,
}

/// Static RGBA8 emoji atlas entry descriptor in texel coordinates.
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub struct EmojiEntry {
    pub codepoint: u32,
    pub x_px: u32,
    pub y_px: u32,
    pub width_px: u32,
    pub height_px: u32,
}

/// Kinetic highlight state derived from `playhead_flicks` vs `[start_flicks, end_flicks)`.
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u8)]
pub enum HighlightState {
    Inactive = 0,
    Active = 1,
    Spoken = 2,
}

/// Backing GPU texture source for a laid-out quad.
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u8)]
pub enum AtlasSource {
    MsdfGlyph = 0,
    EmojiRgba = 1,
}

/// Single positioned screen quad emitted for WebGPU rendering (`T-014`).
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct CaptionQuad {
    pub x_px: f32,
    pub y_px: f32,
    pub width_px: f32,
    pub height_px: f32,
    pub u0: f32,
    pub v0: f32,
    pub u1: f32,
    pub v1: f32,
    pub atlas_source: AtlasSource,
    pub highlight_state: HighlightState,
    pub screen_px_range: f32,
    pub cluster: u32,
}

/// Complete deterministic layout output clamped inside `SafeZoneRect`.
#[derive(Clone, Debug, PartialEq)]
pub struct LayoutResult {
    pub quads: Vec<CaptionQuad>,
    pub bbox_x_px: f32,
    pub bbox_y_px: f32,
    pub bbox_width_px: f32,
    pub bbox_height_px: f32,
    pub fit_scale: f32,
}

/// Encodes `LayoutResult` + atlas metadata into the locked `9 + 12 * N` flat `f32` buffer ABI.
#[must_use]
pub fn encode_layout_flat(result: &LayoutResult, atlas: &GlyphAtlas) -> Vec<f32> {
    let mut out = Vec::with_capacity(HEADER_FLOATS + result.quads.len() * QUAD_FLOATS);
    out.extend_from_slice(&[
        result.quads.len() as f32,
        result.bbox_x_px,
        result.bbox_y_px,
        result.bbox_width_px,
        result.bbox_height_px,
        result.fit_scale,
        atlas.dirty_rev() as f32,
        atlas.width_px() as f32,
        atlas.height_px() as f32,
    ]);
    for q in &result.quads {
        out.extend_from_slice(&[
            q.x_px,
            q.y_px,
            q.width_px,
            q.height_px,
            q.u0,
            q.v0,
            q.u1,
            q.v1,
            (q.atlas_source as u8) as f32,
            (q.highlight_state as u8) as f32,
            q.screen_px_range,
            0.0,
        ]);
    }
    out
}

/// Validates an IEEE-754 `f64` from JS as an exact `int53` Flicks integer (`ADR-0001`).
pub fn validate_js_int53_flicks(value: f64) -> Result<i64, TextError> {
    if !value.is_finite() || value.fract() != 0.0 || value.abs() > MAX_JS_INT53_F64 {
        return Err(TextError::InvalidStyle);
    }
    Ok(if value == 0.0 { 0 } else { value as i64 })
}

/// Validates an IEEE-754 `f64` from JS as an exact non-negative `u32` byte offset.
pub fn validate_js_u32(value: f64) -> Result<u32, TextError> {
    if !value.is_finite() || value.fract() != 0.0 || value < 0.0 || value > f64::from(u32::MAX) {
        return Err(TextError::InvalidStyle);
    }
    Ok(value as u32)
}

/// Decodes flat `u32` emoji descriptors (`5` ints/entry) enforcing `MAX_EMOJI_ENTRIES` pre-alloc.
pub fn decode_emoji_entries_flat(flat: &[u32]) -> Result<Vec<EmojiEntry>, TextError> {
    if !flat.len().is_multiple_of(5) || flat.len() / 5 > MAX_EMOJI_ENTRIES {
        return Err(TextError::InvalidEmojiAtlas);
    }
    let mut out = Vec::with_capacity(flat.len() / 5);
    for chunk in flat.chunks_exact(5) {
        out.push(EmojiEntry {
            codepoint: chunk[0],
            x_px: chunk[1],
            y_px: chunk[2],
            width_px: chunk[3],
            height_px: chunk[4],
        });
    }
    Ok(out)
}

/// Decodes flat `f64` word timings (`4` floats/entry) enforcing `MAX_WORD_TIMINGS` and `int53`.
pub fn decode_word_timings_flat(flat: &[f64]) -> Result<Vec<WordTiming>, TextError> {
    if !flat.len().is_multiple_of(4) || flat.len() / 4 > MAX_WORD_TIMINGS {
        return Err(TextError::InvalidStyle);
    }
    let mut out = Vec::with_capacity(flat.len() / 4);
    for chunk in flat.chunks_exact(4) {
        out.push(WordTiming {
            byte_start: validate_js_u32(chunk[0])?,
            byte_end: validate_js_u32(chunk[1])?,
            start_flicks: validate_js_int53_flicks(chunk[2])?,
            end_flicks: validate_js_int53_flicks(chunk[3])?,
        });
    }
    Ok(out)
}

/// Deterministic 64-bit FNV-1a checksum for cross-OS/cross-run bit-exact verification.
#[must_use]
pub fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    for &b in bytes {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}
