use wasm_bindgen::prelude::*;

use super::super::{WasmTimelineKernel, err_to_js};

#[wasm_bindgen]
impl WasmTimelineKernel {
    pub fn set_clip_fades(
        &mut self,
        clip_id: &str,
        fade_in_flicks: f64,
        fade_out_flicks: f64,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .set_clip_fades(clip_id, fade_in_flicks, fade_out_flicks)
            .map_err(err_to_js)
    }

    pub fn set_clip_transition(
        &mut self,
        clip_id: &str,
        edge_code: u32,
        kind_code: Option<u32>,
        duration_flicks: f64,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .set_clip_transition(clip_id, edge_code, kind_code, duration_flicks)
            .map_err(err_to_js)
    }

    pub fn set_clip_effects(
        &mut self,
        clip_id: &str,
        effect_ids: Vec<String>,
        intensities_f64: &[f64],
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .set_clip_effects(clip_id, &effect_ids, intensities_f64)
            .map_err(err_to_js)
    }

    pub fn set_clip_keyframes(
        &mut self,
        clip_id: &str,
        offsets_f64: &[f64],
        property_codes_u32: &[u32],
        values_f64: &[f64],
        easing_codes_u32: &[u32],
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .set_clip_keyframes(
                clip_id,
                offsets_f64,
                property_codes_u32,
                values_f64,
                easing_codes_u32,
            )
            .map_err(err_to_js)
    }

    pub fn set_clip_component(
        &mut self,
        clip_id: &str,
        component_id: Option<String>,
    ) -> Result<Vec<u8>, JsValue> {
        self.inner
            .set_clip_component(clip_id, component_id.as_deref())
            .map_err(err_to_js)
    }
}
