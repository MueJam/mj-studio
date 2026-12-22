mod outline;
mod raster;

use swash::FontRef as SwashFontRef;

use crate::types::{ATLAS_GLYPH_PAD_PX, MAX_GLYPH_DIM_PX, TextError};

/// Padded canonical-EM `RGBA8` MTSDF bitmap ready for shelf-atlas insertion.
pub struct MtsdfGlyphBitmap {
    pub cell_w: u32,
    pub cell_h: u32,
    pub padded_origin_x_px: f32,
    pub padded_origin_y_px: f32,
    pub rgba: Vec<u8>,
}

/// Rasterizes one glyph at `CANONICAL_EM_PX` into a padded Y-down `RGBA8` MTSDF bitmap.
///
/// Encoding convention: `clamp(signed_dist_px / CANONICAL_PX_RANGE + 0.5, 0.0, 1.0)` where
/// `> 0.5` (`> 128`) is interior and `< 0.5` (`< 128`) is exterior.
/// Returns `Ok(None)` for whitespace / zero-outline glyphs.
pub fn rasterize_glyph_mtsdf(
    font_ref: SwashFontRef<'_>,
    glyph_id: u16,
) -> Result<Option<MtsdfGlyphBitmap>, TextError> {
    let Some(shape) = outline::extract_canonical_shape(font_ref, glyph_id)? else {
        return Ok(None);
    };
    let pad = f64::from(ATLAS_GLYPH_PAD_PX);
    let origin_x = shape.min_x.floor() - pad;
    let origin_y = shape.min_y.floor() - pad;
    let right_x = shape.max_x.ceil() + pad;
    let bottom_y = shape.max_y.ceil() + pad;

    let raw_w = (right_x - origin_x).max(1.0);
    let raw_h = (bottom_y - origin_y).max(1.0);
    if !raw_w.is_finite()
        || !raw_h.is_finite()
        || raw_w > f64::from(MAX_GLYPH_DIM_PX)
        || raw_h > f64::from(MAX_GLYPH_DIM_PX)
    {
        return Err(TextError::GlyphOutlineTooComplex);
    }

    let cell_w = raw_w as u32;
    let cell_h = raw_h as u32;
    let rgba = raster::rasterize_shape_rgba(&shape, origin_x, origin_y, cell_w, cell_h);

    Ok(Some(MtsdfGlyphBitmap {
        cell_w,
        cell_h,
        padded_origin_x_px: origin_x as f32,
        padded_origin_y_px: origin_y as f32,
        rgba,
    }))
}
