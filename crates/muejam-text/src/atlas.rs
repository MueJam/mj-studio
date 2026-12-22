use std::collections::HashMap;

use crate::types::{
    ATLAS_GUTTER_PX, EmojiEntry, MAX_ATLAS_DIM_PX, MAX_EMOJI_ENTRIES, MAX_EXACT_F32_INT, TextError,
};

/// Cached canonical-EM MTSDF entry storing padded origin & dimensions for exact quad placement.
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct GlyphAtlasEntry {
    pub is_empty: bool,
    pub u0: f32,
    pub v0: f32,
    pub u1: f32,
    pub v1: f32,
    /// Padded canonical top-left offset relative to baseline origin (Y-down, at `CANONICAL_EM_PX`).
    pub padded_origin_x_px: f32,
    pub padded_origin_y_px: f32,
    pub padded_width_px: f32,
    pub padded_height_px: f32,
}

/// Power-of-2 shelf-packing `RGBA8` MTSDF glyph atlas keyed strictly by `(font_id, glyph_id)`.
pub struct GlyphAtlas {
    width_px: u32,
    height_px: u32,
    rgba: Vec<u8>,
    entries: HashMap<(u32, u16), GlyphAtlasEntry>,
    cursor_x: u32,
    cursor_y: u32,
    shelf_height: u32,
    dirty_rev: u32,
}

fn is_valid_atlas_dim(dim: u32) -> bool {
    (64..=MAX_ATLAS_DIM_PX).contains(&dim) && dim.is_power_of_two()
}

impl GlyphAtlas {
    pub fn new(width_px: u32, height_px: u32) -> Result<Self, TextError> {
        if !is_valid_atlas_dim(width_px) || !is_valid_atlas_dim(height_px) {
            return Err(TextError::InvalidAtlasDimensions);
        }
        let byte_len = usize::try_from(width_px)
            .ok()
            .and_then(|w| {
                usize::try_from(height_px)
                    .ok()
                    .and_then(|h| w.checked_mul(h))
            })
            .and_then(|px| px.checked_mul(4))
            .ok_or(TextError::InvalidAtlasDimensions)?;

        Ok(Self {
            width_px,
            height_px,
            rgba: vec![0_u8; byte_len],
            entries: HashMap::new(),
            cursor_x: ATLAS_GUTTER_PX,
            cursor_y: ATLAS_GUTTER_PX,
            shelf_height: 0,
            dirty_rev: 0,
        })
    }

    #[must_use]
    pub const fn width_px(&self) -> u32 {
        self.width_px
    }

    #[must_use]
    pub const fn height_px(&self) -> u32 {
        self.height_px
    }

    #[must_use]
    pub fn rgba_bytes(&self) -> &[u8] {
        &self.rgba
    }

    #[must_use]
    pub const fn dirty_rev(&self) -> u32 {
        self.dirty_rev
    }

    #[must_use]
    pub fn cached_glyph_count(&self) -> usize {
        self.entries.len()
    }

    #[must_use]
    pub fn get(&self, font_id: u32, glyph_id: u16) -> Option<GlyphAtlasEntry> {
        self.entries.get(&(font_id, glyph_id)).copied()
    }

    /// Caches a zero-area whitespace glyph (`' '`, NBSP) occupying zero atlas pixels.
    pub fn insert_empty(&mut self, font_id: u32, glyph_id: u16) -> GlyphAtlasEntry {
        let entry = GlyphAtlasEntry {
            is_empty: true,
            u0: 0.0,
            v0: 0.0,
            u1: 0.0,
            v1: 0.0,
            padded_origin_x_px: 0.0,
            padded_origin_y_px: 0.0,
            padded_width_px: 0.0,
            padded_height_px: 0.0,
        };
        self.entries.insert((font_id, glyph_id), entry);
        entry
    }

    /// Packs a canonical-EM RGBA8 MTSDF cell with a `1 px` transparent gutter around it.
    #[allow(clippy::too_many_arguments)]
    pub fn insert_bitmap(
        &mut self,
        font_id: u32,
        glyph_id: u16,
        cell_w: u32,
        cell_h: u32,
        padded_origin_x_px: f32,
        padded_origin_y_px: f32,
        pixels_rgba: &[u8],
    ) -> Result<GlyphAtlasEntry, TextError> {
        if cell_w == 0 || cell_h == 0 {
            return Err(TextError::InvalidAtlasDimensions);
        }
        let expected_bytes = (cell_w as usize)
            .checked_mul(cell_h as usize)
            .and_then(|p| p.checked_mul(4))
            .ok_or(TextError::AtlasFull)?;
        if pixels_rgba.len() != expected_bytes {
            return Err(TextError::AtlasFull);
        }

        let (slot_x, slot_y) = self.allocate_shelf_slot(cell_w, cell_h)?;
        self.blit_cell(slot_x, slot_y, cell_w, cell_h, pixels_rgba);

        let inv_w = 1.0 / self.width_px as f32;
        let inv_h = 1.0 / self.height_px as f32;
        let entry = GlyphAtlasEntry {
            is_empty: false,
            u0: slot_x as f32 * inv_w,
            v0: slot_y as f32 * inv_h,
            u1: (slot_x + cell_w) as f32 * inv_w,
            v1: (slot_y + cell_h) as f32 * inv_h,
            padded_origin_x_px,
            padded_origin_y_px,
            padded_width_px: cell_w as f32,
            padded_height_px: cell_h as f32,
        };
        self.entries.insert((font_id, glyph_id), entry);
        self.dirty_rev = (self.dirty_rev + 1) % MAX_EXACT_F32_INT;
        Ok(entry)
    }

    fn allocate_shelf_slot(&mut self, cell_w: u32, cell_h: u32) -> Result<(u32, u32), TextError> {
        let need_w = cell_w.saturating_add(ATLAS_GUTTER_PX);
        let need_h = cell_h.saturating_add(ATLAS_GUTTER_PX);
        let mut cx = self.cursor_x;
        let mut cy = self.cursor_y;
        let mut sh = self.shelf_height;
        if cx.saturating_add(need_w) > self.width_px {
            cx = ATLAS_GUTTER_PX;
            cy = cy.saturating_add(sh).saturating_add(ATLAS_GUTTER_PX);
            sh = 0;
        }
        if cx.saturating_add(need_w) > self.width_px || cy.saturating_add(need_h) > self.height_px {
            return Err(TextError::AtlasFull);
        }
        let slot = (cx, cy);
        self.cursor_x = cx.saturating_add(need_w);
        self.cursor_y = cy;
        self.shelf_height = sh.max(cell_h);
        Ok(slot)
    }

    fn blit_cell(&mut self, slot_x: u32, slot_y: u32, cell_w: u32, cell_h: u32, src: &[u8]) {
        let row_bytes = (cell_w as usize) * 4;
        let atlas_stride = (self.width_px as usize) * 4;
        for row in 0..cell_h {
            let src_off = (row as usize) * row_bytes;
            let dst_off = ((slot_y + row) as usize) * atlas_stride + (slot_x as usize) * 4;
            if let (Some(src_row), Some(dst_row)) = (
                src.get(src_off..src_off + row_bytes),
                self.rgba.get_mut(dst_off..dst_off + row_bytes),
            ) {
                dst_row.copy_from_slice(src_row);
            }
        }
    }
}

/// Validated UV quad inside the static `P0` RGBA8 emoji atlas.
#[derive(Copy, Clone, Debug, PartialEq)]
pub struct EmojiUv {
    pub u0: f32,
    pub v0: f32,
    pub u1: f32,
    pub v1: f32,
    pub aspect: f32,
}

/// Static `P0` RGBA8 bitmap emoji atlas with O(1) codepoint lookup.
pub struct EmojiAtlas {
    width_px: u32,
    height_px: u32,
    rgba: Vec<u8>,
    entries: HashMap<u32, EmojiUv>,
}

impl EmojiAtlas {
    pub fn new(
        width_px: u32,
        height_px: u32,
        rgba: &[u8],
        entries: &[EmojiEntry],
    ) -> Result<Self, TextError> {
        if width_px == 0
            || height_px == 0
            || width_px > MAX_ATLAS_DIM_PX
            || height_px > MAX_ATLAS_DIM_PX
            || entries.len() > MAX_EMOJI_ENTRIES
        {
            return Err(TextError::InvalidEmojiAtlas);
        }
        let expected_bytes = (width_px as usize)
            .checked_mul(height_px as usize)
            .and_then(|p| p.checked_mul(4))
            .ok_or(TextError::InvalidEmojiAtlas)?;
        if rgba.len() != expected_bytes {
            return Err(TextError::InvalidEmojiAtlas);
        }
        let inv_w = 1.0 / width_px as f32;
        let inv_h = 1.0 / height_px as f32;
        let mut map = HashMap::with_capacity(entries.len());
        for &e in entries {
            if e.width_px == 0
                || e.height_px == 0
                || e.x_px.saturating_add(e.width_px) > width_px
                || e.y_px.saturating_add(e.height_px) > height_px
            {
                return Err(TextError::InvalidEmojiAtlas);
            }
            map.insert(
                e.codepoint,
                EmojiUv {
                    u0: e.x_px as f32 * inv_w,
                    v0: e.y_px as f32 * inv_h,
                    u1: (e.x_px + e.width_px) as f32 * inv_w,
                    v1: (e.y_px + e.height_px) as f32 * inv_h,
                    aspect: e.width_px as f32 / e.height_px as f32,
                },
            );
        }
        Ok(Self {
            width_px,
            height_px,
            rgba: rgba.to_vec(),
            entries: map,
        })
    }

    #[must_use]
    pub const fn width_px(&self) -> u32 {
        self.width_px
    }

    #[must_use]
    pub const fn height_px(&self) -> u32 {
        self.height_px
    }

    #[must_use]
    pub fn rgba_bytes(&self) -> &[u8] {
        &self.rgba
    }

    #[must_use]
    pub fn contains(&self, codepoint: u32) -> bool {
        self.entries.contains_key(&codepoint)
    }

    #[must_use]
    pub fn get(&self, codepoint: u32) -> Option<EmojiUv> {
        self.entries.get(&codepoint).copied()
    }
}
