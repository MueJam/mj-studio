use wasm_bindgen::prelude::{JsValue, wasm_bindgen};

use crate::TextEngine;
use crate::types::{
    CaptionStyle, SafeZoneRect, TextAlign, TextError, decode_emoji_entries_flat,
    decode_word_timings_flat, encode_layout_flat, validate_js_int53_flicks,
};

fn err_to_js(err: TextError) -> JsValue {
    JsValue::from_str(&err.to_string())
}

fn decode_align(align_code: u8) -> TextAlign {
    match align_code {
        1 => TextAlign::Center,
        2 => TextAlign::Right,
        _ => TextAlign::Left,
    }
}

/// Thin `wasm-bindgen` wrapper exposing zero-JSON flat `Float32Array` caption layout for `T-014`.
#[wasm_bindgen]
pub struct WasmTextEngine {
    inner: TextEngine,
}

#[wasm_bindgen]
impl WasmTextEngine {
    #[wasm_bindgen(constructor)]
    pub fn new(atlas_width_px: u32, atlas_height_px: u32) -> Result<Self, JsValue> {
        let inner = TextEngine::new(atlas_width_px, atlas_height_px).map_err(err_to_js)?;
        Ok(Self { inner })
    }

    pub fn register_font(&mut self, font_bytes: &[u8]) -> Result<u32, JsValue> {
        self.inner.register_font(font_bytes).map_err(err_to_js)
    }

    pub fn register_emoji_atlas(
        &mut self,
        width_px: u32,
        height_px: u32,
        rgba: &[u8],
        entries_flat_u32: &[u32],
    ) -> Result<(), JsValue> {
        let entries = decode_emoji_entries_flat(entries_flat_u32).map_err(err_to_js)?;
        self.inner
            .register_emoji_atlas(width_px, height_px, rgba, &entries)
            .map_err(err_to_js)
    }

    /// Returns locked flat `9 + 12 * N` `Float32Array` buffer (`T-014` WebGPU ABI).
    #[allow(clippy::too_many_arguments)]
    pub fn layout_caption_flat(
        &mut self,
        text: &str,
        font_id: u32,
        font_size_px: f32,
        line_height_mult: f32,
        max_line_width_px: f32,
        max_chars_per_line: u32,
        align_code: u8,
        anchor_x_px: f32,
        anchor_y_px: f32,
        safe_left_px: f32,
        safe_top_px: f32,
        safe_width_px: f32,
        safe_height_px: f32,
        word_timings_flat_f64: &[f64],
        playhead_flicks: f64,
    ) -> Result<Vec<f32>, JsValue> {
        let playhead_i64 = validate_js_int53_flicks(playhead_flicks).map_err(err_to_js)?;
        let safe_zone = SafeZoneRect::new(safe_left_px, safe_top_px, safe_width_px, safe_height_px)
            .map_err(err_to_js)?;
        let style = CaptionStyle {
            font_id,
            font_size_px,
            line_height_mult,
            max_line_width_px,
            max_chars_per_line: if max_chars_per_line > 0 {
                Some(max_chars_per_line)
            } else {
                None
            },
            align: decode_align(align_code),
            anchor_x_px,
            anchor_y_px,
        };
        let timings = decode_word_timings_flat(word_timings_flat_f64).map_err(err_to_js)?;
        let result = self
            .inner
            .layout_caption(text, &style, safe_zone, &timings, playhead_i64)
            .map_err(err_to_js)?;
        Ok(encode_layout_flat(&result, self.inner.atlas()))
    }

    #[must_use]
    pub fn atlas_dirty_rev(&self) -> u32 {
        self.inner.atlas().dirty_rev()
    }

    #[must_use]
    pub fn atlas_rgba_bytes(&self) -> Vec<u8> {
        self.inner.atlas().rgba_bytes().to_vec()
    }
}
