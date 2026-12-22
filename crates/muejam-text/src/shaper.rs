use std::sync::Arc;

use harfrust::{Buffer, Direction, Font, ShapeOptions, ShaperFont};
use swash::{CacheKey, FontRef as SwashFontRef};

use crate::types::TextError;

/// Positioned glyph returned by `harfrust` scaled into pixel coordinates (Y-up offsets preserved).
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct ShapedGlyph {
    pub glyph_id: u16,
    pub cluster: u32,
    pub x_advance_px: f32,
    pub y_advance_px: f32,
    pub x_offset_px: f32,
    pub y_offset_px: f32,
}

/// Validated, cached font holding owned bytes and warmed `harfrust::Font` layout cache.
pub struct FontEntry {
    bytes: Arc<Vec<u8>>,
    swash_offset: u32,
    swash_key: CacheKey,
    harfrust_font: Font,
    units_per_em: f32,
    ascent_em: f32,
    descent_em: f32,
}

impl FontEntry {
    /// Parses and validates raw TTF/OTF bytes once, warming `harfrust`'s layout cache.
    pub fn from_bytes(raw_bytes: &[u8]) -> Result<Self, TextError> {
        if raw_bytes.len() < 12 {
            return Err(TextError::InvalidFontData);
        }
        let swash_ref = SwashFontRef::from_index(raw_bytes, 0).ok_or(TextError::InvalidFontData)?;
        let swash_offset = swash_ref.offset;
        let swash_key = swash_ref.key;
        let swash_metrics = swash_ref.metrics(&[]);
        if swash_metrics.units_per_em == 0 {
            return Err(TextError::InvalidFontData);
        }

        let bytes: Arc<Vec<u8>> = Arc::new(raw_bytes.to_vec());
        let shared_blob: Arc<dyn AsRef<[u8]> + Send + Sync> = Arc::clone(&bytes) as _;
        let harfrust_font = Font::new(shared_blob, 0).ok_or(TextError::InvalidFontData)?;
        // Warm internal OpenType/AAT layout cache inside `harfrust_font` once at registration.
        let _warm = ShaperFont::new(&harfrust_font);

        let upem = f32::from(swash_metrics.units_per_em);
        let ascent_em = if swash_metrics.ascent > 0.0 {
            swash_metrics.ascent / upem
        } else {
            0.8
        };
        let descent_em = if swash_metrics.descent > 0.0 {
            swash_metrics.descent / upem
        } else {
            0.2
        };

        Ok(Self {
            bytes,
            swash_offset,
            swash_key,
            harfrust_font,
            units_per_em: upem,
            ascent_em,
            descent_em,
        })
    }

    #[must_use]
    pub fn swash_ref(&self) -> SwashFontRef<'_> {
        SwashFontRef {
            data: self.bytes.as_slice(),
            offset: self.swash_offset,
            key: self.swash_key,
        }
    }

    #[must_use]
    pub fn ascent_px(&self, font_size_px: f32) -> f32 {
        self.ascent_em * font_size_px
    }

    #[must_use]
    pub fn descent_px(&self, font_size_px: f32) -> f32 {
        self.descent_em * font_size_px
    }
}

/// Shapes one LTR text slice via `harfrust`, scaling `UnitsPerEm` advances/offsets to pixels.
pub fn shape_text_run(
    entry: &FontEntry,
    text: &str,
    byte_start: u32,
    font_size_px: f32,
    out: &mut Vec<ShapedGlyph>,
) -> Result<(), TextError> {
    if text.is_empty() {
        return Ok(());
    }
    let shaper_font = ShaperFont::new(&entry.harfrust_font);
    let mut buffer = Buffer::new();
    buffer.set_direction(Direction::LeftToRight);
    buffer.push_str(text);
    buffer.guess_segment_properties();
    harfrust::shape(&shaper_font, &mut buffer, ShapeOptions::default())
        .map_err(|_| TextError::ShapingFailed)?;

    let scale = font_size_px / entry.units_per_em;
    let infos = buffer.glyph_infos();
    let positions = buffer.glyph_positions();
    for (info, pos) in infos.iter().zip(positions.iter()) {
        let glyph_id = u16::try_from(info.glyph_id).map_err(|_| TextError::ShapingFailed)?;
        out.push(ShapedGlyph {
            glyph_id,
            cluster: byte_start.saturating_add(info.cluster),
            x_advance_px: pos.x_advance as f32 * scale,
            y_advance_px: pos.y_advance as f32 * scale,
            x_offset_px: pos.x_offset as f32 * scale,
            y_offset_px: pos.y_offset as f32 * scale,
        });
    }
    Ok(())
}
