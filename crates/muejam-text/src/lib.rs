#![forbid(unsafe_code)]
#![cfg_attr(not(test), deny(clippy::panic))]

pub mod atlas;
pub mod layout;
pub mod msdf;
pub mod runs;
pub mod shaper;
pub mod types;
mod wrap;

#[cfg(target_arch = "wasm32")]
pub mod wasm;

pub use atlas::{EmojiAtlas, EmojiUv, GlyphAtlas, GlyphAtlasEntry};
pub use types::{
    ATLAS_GLYPH_PAD_PX, ATLAS_GUTTER_PX, AtlasSource, CANONICAL_EM_PX, CANONICAL_PX_RANGE,
    CaptionQuad, CaptionStyle, EmojiEntry, HEADER_FLOATS, HighlightState, LayoutResult,
    MAX_ATLAS_DIM_PX, MAX_CONTOURS_PER_GLYPH, MAX_EDGES_PER_GLYPH, MAX_EMOJI_ENTRIES,
    MAX_EXACT_F32_INT, MAX_FONTS, MAX_GLYPH_DIM_PX, MAX_GLYPHS, MAX_JS_INT53_F64, MAX_TEXT_BYTES,
    MAX_WORD_TIMINGS, QUAD_FLOATS, SafeZoneRect, TextAlign, TextError, WordTiming,
    decode_emoji_entries_flat, decode_word_timings_flat, encode_layout_flat, fnv1a_64,
    validate_js_int53_flicks, validate_js_u32,
};

use layout::{LayoutRequest, layout_caption_block};
use shaper::FontEntry;

/// Deterministic lazy-WASM caption engine combining `harfrust`, `swash`, canonical-EM `RGBA8`
/// MTSDF shelf atlas, static RGBA8 emoji atlas, and `SafeZoneRect` clamping (`REQ-MED-05`).
pub struct TextEngine {
    fonts: Vec<FontEntry>,
    atlas: GlyphAtlas,
    emoji_atlas: Option<EmojiAtlas>,
}

impl TextEngine {
    pub fn new(atlas_width_px: u32, atlas_height_px: u32) -> Result<Self, TextError> {
        Ok(Self {
            fonts: Vec::new(),
            atlas: GlyphAtlas::new(atlas_width_px, atlas_height_px)?,
            emoji_atlas: None,
        })
    }

    /// Registers bundled TrueType/OpenType bytes, returning a stable `font_id`.
    pub fn register_font(&mut self, raw_bytes: &[u8]) -> Result<u32, TextError> {
        if self.fonts.len() >= MAX_FONTS {
            return Err(TextError::FontRegistryFull);
        }
        let entry = FontEntry::from_bytes(raw_bytes)?;
        let font_id = self.fonts.len() as u32;
        self.fonts.push(entry);
        Ok(font_id)
    }

    /// Registers a validated static `P0` RGBA8 bitmap emoji atlas.
    pub fn register_emoji_atlas(
        &mut self,
        width_px: u32,
        height_px: u32,
        rgba: &[u8],
        entries: &[EmojiEntry],
    ) -> Result<(), TextError> {
        self.emoji_atlas = Some(EmojiAtlas::new(width_px, height_px, rgba, entries)?);
        Ok(())
    }

    #[must_use]
    pub fn atlas(&self) -> &GlyphAtlas {
        &self.atlas
    }

    #[must_use]
    pub fn emoji_atlas(&self) -> Option<&EmojiAtlas> {
        self.emoji_atlas.as_ref()
    }

    /// Shapes, wraps, rasterizes missing canonical-EM MTSDF glyphs, and clamps strictly inside
    /// `safe_zone` with byte-cluster kinetic `WordTiming` highlights.
    pub fn layout_caption(
        &mut self,
        text: &str,
        style: &CaptionStyle,
        safe_zone: SafeZoneRect,
        timings: &[WordTiming],
        playhead_flicks: i64,
    ) -> Result<LayoutResult, TextError> {
        let font = self
            .fonts
            .get(style.font_id as usize)
            .ok_or(TextError::UnknownFontId {
                font_id: style.font_id,
            })?;
        let req = LayoutRequest {
            text,
            style,
            safe_zone,
            timings,
            playhead_flicks,
        };
        layout_caption_block(&req, font, &mut self.atlas, self.emoji_atlas.as_ref())
    }
}
